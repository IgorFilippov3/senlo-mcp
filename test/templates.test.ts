import { describe, expect, it } from "vitest";
import { data, fakeSenlo } from "./fake-senlo.js";
import { connect } from "./harness.js";

const design = { version: 1, settings: {}, rows: [] };
const template = { id: 5, name: "Password reset", subject: "Reset", design };

describe("template tools", () => {
  it("list_templates passes limit and cursor, and nothing when they are left out", async () => {
    const senlo = fakeSenlo({ "GET /api/v1/templates": data({ items: [], nextCursor: null }) });
    const mcp = await connect(senlo.fetch);
    await mcp.call("list_templates", { limit: 10, cursor: "abc" });
    await mcp.call("list_templates");
    expect(senlo.calls.map((c) => c.query)).toEqual([{ limit: "10", cursor: "abc" }, {}]);
    await mcp.close();
  });

  it("get_template reads one template by id", async () => {
    const senlo = fakeSenlo({ "GET /api/v1/templates/5": data(template) });
    const mcp = await connect(senlo.fetch);
    const { data: result } = await mcp.call("get_template", { id: 5 });
    expect(result).toEqual(template);
    await mcp.close();
  });

  it("create_template sends the fields and an Idempotency-Key", async () => {
    const senlo = fakeSenlo({ "POST /api/v1/templates": data(template, 201) });
    const mcp = await connect(senlo.fetch);
    const args = { name: "Password reset", subject: "Reset", preheader: "Hi", locale: "en", design };
    const { data: result, isError } = await mcp.call("create_template", args);

    expect(isError).toBe(false);
    expect(result).toEqual(template);
    const call = senlo.calls[0]!;
    expect(call.body).toEqual(args);
    expect(call.query).toEqual({});
    expect(call.headers["idempotency-key"]).toMatch(/^mcp-create_template-[0-9a-f]{40}$/);
    expect(call.headers["content-type"]).toBe("application/json");
    await mcp.close();
  });

  it("create_template repeats the key for the same arguments and changes it for others", async () => {
    const senlo = fakeSenlo({ "POST /api/v1/templates": data(template, 201) });
    const mcp = await connect(senlo.fetch);
    await mcp.call("create_template", { name: "A", subject: "S", design });
    await mcp.call("create_template", { subject: "S", design, name: "A" });
    await mcp.call("create_template", { name: "B", subject: "S", design });
    const [first, again, other] = senlo.calls.map((c) => c.headers["idempotency-key"]);
    expect(again).toBe(first);
    expect(other).not.toBe(first);
    await mcp.close();
  });

  it("create_template with dry_run checks only: ?dryRun=true, no key, no dry_run in the body", async () => {
    const senlo = fakeSenlo({ "POST /api/v1/templates": data({ valid: true, warnings: [] }) });
    const mcp = await connect(senlo.fetch);
    const { data: result } = await mcp.call("create_template", { name: "A", subject: "S", design, dry_run: true });

    expect(result).toEqual({ valid: true, warnings: [] });
    const call = senlo.calls[0]!;
    expect(call.query).toEqual({ dryRun: "true" });
    expect(call.headers["idempotency-key"]).toBeUndefined();
    expect(call.body).toEqual({ name: "A", subject: "S", design });
    await mcp.close();
  });

  it("create_template with dry_run: false is a real create", async () => {
    const senlo = fakeSenlo({ "POST /api/v1/templates": data(template, 201) });
    const mcp = await connect(senlo.fetch);
    await mcp.call("create_template", { name: "A", subject: "S", design, dry_run: false });
    expect(senlo.calls[0]!.query).toEqual({});
    expect(senlo.calls[0]!.headers["idempotency-key"]).toBeDefined();
    await mcp.close();
  });

  it("update_template patches the fields sent, keeps null, never sends a key", async () => {
    const senlo = fakeSenlo({ "PATCH /api/v1/templates/5": data(template) });
    const mcp = await connect(senlo.fetch);
    await mcp.call("update_template", { id: 5, subject: "New", preheader: null });
    await mcp.call("update_template", { id: 5, design, dry_run: true });

    const [real, dry] = senlo.calls;
    expect(real!.body).toEqual({ subject: "New", preheader: null });
    expect(real!.query).toEqual({});
    expect(real!.headers["idempotency-key"]).toBeUndefined();
    expect(dry!.body).toEqual({ design });
    expect(dry!.query).toEqual({ dryRun: "true" });
    await mcp.close();
  });

  it("update_template sends an HTML template's new code as html", async () => {
    const senlo = fakeSenlo({ "PATCH /api/v1/templates/5": data({ ...template, format: "html", design: null, html: "<p>Hi</p>" }) });
    const mcp = await connect(senlo.fetch);
    const { data: result } = await mcp.call("update_template", { id: 5, html: "<p>Hi {{FNAME}}</p>" });
    expect(senlo.calls[0]!.body).toEqual({ html: "<p>Hi {{FNAME}}</p>" });
    expect(result).toMatchObject({ format: "html", design: null });
    await mcp.close();
  });

  it("preview_template sends templateId for a saved template, or the unsaved design", async () => {
    const preview = { subject: "Reset", html: "<html></html>", text: "Reset" };
    const senlo = fakeSenlo({ "POST /api/v1/templates/preview": data(preview) });
    const mcp = await connect(senlo.fetch);
    const { data: result } = await mcp.call("preview_template", { template_id: 5, data: { userName: "Ada" } });
    await mcp.call("preview_template", { design, subject: "Draft" });

    expect(result).toEqual(preview);
    expect(senlo.calls[0]!.body).toEqual({ templateId: 5, data: { userName: "Ada" } });
    expect(senlo.calls[1]!.body).toEqual({ design, subject: "Draft" });
    await mcp.close();
  });

  it("send_test does not promise a plan limit on a self-hosted instance", async () => {
    const mcp = await connect(fakeSenlo().fetch);
    const { tools } = await mcp.client.listTools();
    expect(tools.find((t) => t.name === "send_test")?.description).toContain("on Senlo Cloud it counts toward the plan");
    expect(tools.find((t) => t.name === "send_test")?.description).toContain("Senlo's sandbox");
    for (const name of ["send_test", "test_automation"]) {
      const description = tools.find((t) => t.name === name)?.description;
      expect(description).toContain("still in review");
      expect(description).not.toContain("provider");
    }
    await mcp.close();
  });

  it("send_test posts to the template's test-send without an Idempotency-Key", async () => {
    const senlo = fakeSenlo({
      "POST /api/v1/templates/5/test-send": data({ sent: true, to: "me@acme.test", messageId: "m1" }),
    });
    const mcp = await connect(senlo.fetch);
    const { data: result } = await mcp.call("send_test", { template_id: 5, to: "me@acme.test", data: { a: 1 } });

    expect(result).toEqual({ sent: true, to: "me@acme.test", messageId: "m1" });
    expect(senlo.calls[0]!.body).toEqual({ to: "me@acme.test", data: { a: 1 } });
    expect(senlo.calls[0]!.headers["idempotency-key"]).toBeUndefined();
    await mcp.close();
  });
});
