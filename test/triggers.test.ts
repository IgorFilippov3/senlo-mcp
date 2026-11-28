import { describe, expect, it } from "vitest";
import { data, fakeSenlo } from "./fake-senlo.js";
import { connect } from "./harness.js";

const trigger = { id: 7, name: "Password reset", templateId: 5, variablesSchema: { userName: "Ada" } };

describe("trigger tools", () => {
  it("list_triggers and get_trigger read the API", async () => {
    const senlo = fakeSenlo({
      "GET /api/v1/triggers": data({ items: [trigger], nextCursor: null }),
      "GET /api/v1/triggers/7": data(trigger),
    });
    const mcp = await connect(senlo.fetch);
    expect((await mcp.call("list_triggers", { limit: 5 })).data).toEqual({ items: [trigger], nextCursor: null });
    expect((await mcp.call("get_trigger", { id: 7 })).data).toEqual(trigger);
    expect(senlo.calls[0]!.query).toEqual({ limit: "5" });
    await mcp.close();
  });

  it("create_trigger maps the tool's names to the API's and sends a key", async () => {
    const senlo = fakeSenlo({ "POST /api/v1/triggers": data(trigger, 201) });
    const mcp = await connect(senlo.fetch);
    await mcp.call("create_trigger", {
      name: "Password reset",
      template_id: 5,
      description: "Sent from /forgot",
      from_name: "Acme",
      from_email: "hi@acme.test",
      variables: { userName: "Ada", resetLink: "https://acme.test/r" },
      locale_templates: { de: 6 },
    });

    const call = senlo.calls[0]!;
    expect(call.body).toEqual({
      name: "Password reset",
      templateId: 5,
      description: "Sent from /forgot",
      fromName: "Acme",
      fromEmail: "hi@acme.test",
      variablesSchema: { userName: "Ada", resetLink: "https://acme.test/r" },
      localeTemplates: { de: 6 },
    });
    expect(call.headers["idempotency-key"]).toMatch(/^mcp-create_trigger-/);
    await mcp.close();
  });

  it("create_trigger with dry_run sends ?dryRun=true and no key", async () => {
    const senlo = fakeSenlo({ "POST /api/v1/triggers": data({ valid: true, warnings: ["unused variable"] }) });
    const mcp = await connect(senlo.fetch);
    const { data: result } = await mcp.call("create_trigger", { name: "T", template_id: 5, dry_run: true });

    expect(result).toEqual({ valid: true, warnings: ["unused variable"] });
    expect(senlo.calls[0]!.query).toEqual({ dryRun: "true" });
    expect(senlo.calls[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(senlo.calls[0]!.body).toEqual({ name: "T", templateId: 5 });
    await mcp.close();
  });

  it("update_trigger patches mapped fields, null clears, no key", async () => {
    const senlo = fakeSenlo({ "PATCH /api/v1/triggers/7": data(trigger) });
    const mcp = await connect(senlo.fetch);
    await mcp.call("update_trigger", { id: 7, template_id: 9, from_name: null, variables: null });
    await mcp.call("update_trigger", { id: 7, name: "New", dry_run: true });

    expect(senlo.calls[0]!.body).toEqual({ templateId: 9, fromName: null, variablesSchema: null });
    expect(senlo.calls[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(senlo.calls[1]!.query).toEqual({ dryRun: "true" });
    expect(senlo.calls[1]!.body).toEqual({ name: "New" });
    await mcp.close();
  });
});
