import { afterEach, describe, expect, it } from "vitest";
import { INSTRUCTIONS, createSenloMcpHandler } from "../src/server.js";
import { VERSION } from "../src/version.js";
import { data, fakeSenlo } from "./fake-senlo.js";
import { config, connect, initializeRequest } from "./harness.js";

/** 27 tools (segments since 0.6.0), none of them deletes anything. */
const TOOL_NAMES = [
  "whoami",
  "get_guide",
  "list_templates",
  "get_template",
  "create_template",
  "update_template",
  "preview_template",
  "send_test",
  "list_triggers",
  "get_trigger",
  "create_trigger",
  "update_trigger",
  "list_automations",
  "get_automation",
  "list_events",
  "create_event",
  "create_automation",
  "update_automation",
  "set_automation_status",
  "test_automation",
  "get_automation_stats",
  "get_automation_ab_tests",
  "get_automation_run",
  "list_segments",
  "get_segment",
  "create_segment",
  "get_send_snippet",
];

const handlers: Array<{ close(): Promise<void> }> = [];
function handler() {
  const h = createSenloMcpHandler(config, { fetch: fakeSenlo().fetch });
  handlers.push(h);
  return h;
}

afterEach(async () => {
  await Promise.all(handlers.splice(0).map((h) => h.close()));
});

describe("HTTP", () => {
  it("answers /health without a token", async () => {
    const response = await handler().fetch(new Request("http://mcp.test/health"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ ok: true, version: VERSION });
  });

  it("answers 404 off the MCP path", async () => {
    const response = await handler().fetch(initializeRequest({ Authorization: "Bearer snl_x" }, "/other"));
    expect(response.status).toBe(404);
    expect((await response.json()).error).toContain("/mcp");
  });

  it("answers 401 with WWW-Authenticate without a bearer token", async () => {
    const cases: Array<Record<string, string>> = [{}, { Authorization: "Basic abc" }, { Authorization: "Bearer " }];
    for (const headers of cases) {
      const response = await handler().fetch(initializeRequest(headers));
      expect(response.status).toBe(401);
      expect(response.headers.get("WWW-Authenticate")).toBe('Bearer realm="senlo"');
      expect((await response.json()).error).toContain("Authorization: Bearer snl_");
    }
  });

  it("refuses a browser origin that is not allowed, before checking the token", async () => {
    const response = await handler().fetch(initializeRequest({ Origin: "https://evil.example" }));
    expect(response.status).toBe(403);
  });

  it("lets an allowed origin and no origin through", async () => {
    const h = handler();
    const allowed = await h.fetch(initializeRequest({ Origin: "https://app.senlo.test", Authorization: "Bearer snl_x" }));
    expect(allowed.status).toBe(200);
    const none = await h.fetch(initializeRequest({ Authorization: "Bearer snl_x" }));
    expect(none.status).toBe(200);
  });
});

describe.each(["legacy", "auto"] as const)("MCP (%s negotiation)", (negotiation) => {
  it("lists the 21 tools, each titled for clients and for directories", async () => {
    const mcp = await connect(fakeSenlo().fetch, { negotiation });
    const { tools } = await mcp.client.listTools();
    expect(tools.map((t) => t.name)).toEqual(TOOL_NAMES);
    for (const tool of tools) {
      expect(tool.annotations?.title, tool.name).toBe(tool.title);
      expect(tool.title, tool.name).toBeTruthy();
    }
    for (const tool of tools) {
      expect(tool.description, tool.name).toBeTruthy();
      expect(tool.inputSchema.type, tool.name).toBe("object");
      expect(tool.annotations?.destructiveHint ?? false, tool.name).toBe(false);
    }
    await mcp.close();
  });

  it("calls Senlo with the client's token and the Senlo-Client header", async () => {
    const senlo = fakeSenlo({ "GET /api/v1/me": data({ project: { id: 1, name: "Acme" } }) });
    const mcp = await connect(senlo.fetch, { negotiation, token: "snl_one" });
    const { data: me, isError } = await mcp.call("whoami");
    expect(isError).toBe(false);
    expect(me).toEqual({ project: { id: 1, name: "Acme" } });
    expect(senlo.calls[0]?.headers.authorization).toBe("Bearer snl_one");
    expect(senlo.calls[0]?.headers["senlo-client"]).toBe(`mcp/${VERSION}`);
    await mcp.close();
  });
});

describe("MCP", () => {
  it("gives clients the instructions and the version", async () => {
    const mcp = await connect(fakeSenlo().fetch);
    expect(mcp.client.getInstructions()).toBe(INSTRUCTIONS);
    expect(INSTRUCTIONS).toContain("take event names and fields from list_events");
    expect(INSTRUCTIONS).toContain("describe a new event the user agreed to with create_event");
    expect(INSTRUCTIONS).toContain("end your answer with every assumption you made");
    expect(mcp.client.getServerVersion()).toMatchObject({ name: "senlo", version: VERSION });
    await mcp.close();
  });

  it("keeps each connection on its own token", async () => {
    const senlo = fakeSenlo({ "GET /api/v1/me": data({}) });
    const a = await connect(senlo.fetch, { token: "snl_a" });
    const b = await connect(senlo.fetch, { token: "snl_b" });
    await a.call("whoami");
    await b.call("whoami");
    await a.call("whoami");
    expect(senlo.calls.map((c) => c.headers.authorization)).toEqual(["Bearer snl_a", "Bearer snl_b", "Bearer snl_a"]);
    await Promise.all([a.close(), b.close()]);
  });

  it("rejects arguments that do not fit a tool's schema without calling Senlo", async () => {
    const senlo = fakeSenlo();
    const mcp = await connect(senlo.fetch);
    const failed = await mcp.client
      .callTool({ name: "get_template", arguments: { id: "seven" } })
      .then((r) => !!r.isError, () => true);
    expect(failed).toBe(true);
    expect(senlo.calls).toHaveLength(0);
    await mcp.close();
  });
});
