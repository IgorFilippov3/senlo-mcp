import { describe, expect, it } from "vitest";
import { SenloApiError } from "../src/senlo-client.js";
import { fail, ok } from "../src/tool-result.js";
import { fakeSenlo } from "./fake-senlo.js";
import { connect } from "./harness.js";

const apiError = (status: number, error: Record<string, unknown>) => ({ status, body: { error } });

describe("errors the agent reads", () => {
  it("a validation error lists code, hint, every issue with its path, and the request id", async () => {
    const senlo = fakeSenlo({
      "POST /api/v1/templates": apiError(400, {
        code: "VALIDATION_ERROR",
        message: "The email design is invalid.",
        hint: "Fix the fields listed in issues and send the request again.",
        issues: [
          { path: "design.rows[2].columns[0].blocks[1].data.href", code: "invalid_string", message: "Enter a full URL" },
          { path: "", code: "unrecognized_keys", message: "Unknown field: colour" },
        ],
        requestId: "req_123",
      }),
    });
    const mcp = await connect(senlo.fetch);
    const { isError, text, data } = await mcp.call("create_template", { name: "A", subject: "S", design: {} });

    expect(isError).toBe(true);
    expect(text).toBe(
      [
        "VALIDATION_ERROR: The email design is invalid.",
        "Hint: Fix the fields listed in issues and send the request again.",
        "Issues:",
        "- design.rows[2].columns[0].blocks[1].data.href: Enter a full URL",
        "- (body): Unknown field: colour",
        "Request id: req_123",
      ].join("\n"),
    );
    expect(data?.error).toMatchObject({ code: "VALIDATION_ERROR", requestId: "req_123" });
    expect(data?.error.issues).toHaveLength(2);
    await mcp.close();
  });

  it("a refused test recipient names the allowed addresses", async () => {
    const senlo = fakeSenlo({
      "POST /api/v1/templates/5/test-send": apiError(403, {
        code: "RECIPIENT_NOT_ALLOWED",
        message: "Tests go to members of the organization only.",
        hint: "Send the test to one of the addresses in details.allowed.",
        details: { allowed: ["owner@acme.test", "dev@acme.test"] },
        requestId: "req_1",
      }),
    });
    const mcp = await connect(senlo.fetch);
    const { isError, text, data } = await mcp.call("send_test", { template_id: 5, to: "x@else.test" });
    expect(isError).toBe(true);
    expect(text).toContain("Allowed addresses: owner@acme.test, dev@acme.test");
    expect(data?.error.details).toEqual({ allowed: ["owner@acme.test", "dev@acme.test"] });
    await mcp.close();
  });

  it("an automation that cannot go live lists every reason", async () => {
    const senlo = fakeSenlo({
      "POST /api/v1/automations/3/publish": apiError(409, {
        code: "NOT_PUBLISHABLE",
        message: "This draft cannot go live yet.",
        hint: "Fix every problem in details.reasons, then try again.",
        details: { reasons: ["The email step has no trigger.", "Nothing follows the delay."] },
        requestId: "req_2",
      }),
    });
    const mcp = await connect(senlo.fetch);
    const { isError, text } = await mcp.call("set_automation_status", { id: 3, status: "live" });
    expect(isError).toBe(true);
    expect(text).toContain("Reasons:\n- The email step has no trigger.\n- Nothing follows the delay.");
    await mcp.close();
  });

  it("a key Senlo refuses comes back as a tool error, not a protocol failure", async () => {
    const senlo = fakeSenlo({
      "GET /api/v1/me": apiError(403, {
        code: "PERMISSION_REQUIRED",
        message: "This key cannot manage the project.",
        hint: "Create a key with the manage permission.",
        requestId: "req_3",
      }),
    });
    const mcp = await connect(senlo.fetch, { token: "snl_send_only" });
    const { isError, text } = await mcp.call("whoami");
    expect(isError).toBe(true);
    expect(text).toContain("PERMISSION_REQUIRED");
    expect(text).toContain("Hint: Create a key with the manage permission.");
    await mcp.close();
  });

  it("Senlo out of reach is a tool error with a hint", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const mcp = await connect(down);
    const { isError, text, data } = await mcp.call("list_templates");
    expect(isError).toBe(true);
    expect(text).toContain("UNREACHABLE");
    expect(text).toContain("fetch failed");
    expect(data?.error.code).toBe("UNREACHABLE");
    await mcp.close();
  });
});

describe("ok and fail", () => {
  it("ok gives text, and structured content only for an object", () => {
    expect(ok({ a: 1 })).toEqual({ content: [{ type: "text", text: '{\n  "a": 1\n}' }], structuredContent: { a: 1 } });
    expect(ok([1])).toEqual({ content: [{ type: "text", text: "[\n  1\n]" }] });
    expect(ok(null).structuredContent).toBeUndefined();
  });

  it("fail turns anything thrown into an error result", () => {
    expect(fail(new Error("boom"))).toEqual({ isError: true, content: [{ type: "text", text: "Error: boom" }] });
    expect(fail("plain")).toEqual({ isError: true, content: [{ type: "text", text: "Error: plain" }] });
  });

  it("fail keeps only the parts Senlo sent", () => {
    const result = fail(new SenloApiError(404, "NOT_FOUND", "Template 9 was not found."));
    expect(result.content).toEqual([{ type: "text", text: "NOT_FOUND: Template 9 was not found." }]);
    expect(result.structuredContent).toEqual({ error: { code: "NOT_FOUND", message: "Template 9 was not found." } });
  });
});
