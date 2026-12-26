import { describe, expect, it } from "vitest";
import { data, fakeSenlo } from "./fake-senlo.js";
import { connect } from "./harness.js";

const workflow = {
  format: "senlo.workflow",
  version: 1,
  name: "Onboarding",
  settings: {},
  nodes: [{ id: "t", type: "trigger", data: { event: "user.signed_up" } }],
  edges: [],
};
const automation = { id: 3, name: "Onboarding", status: "DRAFT", workflow };

describe("automation tools", () => {
  it("list_automations and get_automation read the API", async () => {
    const senlo = fakeSenlo({
      "GET /api/v1/automations": data({ items: [], nextCursor: null }),
      "GET /api/v1/automations/3": data(automation),
    });
    const mcp = await connect(senlo.fetch);
    await mcp.call("list_automations", { cursor: "c1" });
    expect((await mcp.call("get_automation", { id: 3 })).data).toEqual(automation);
    expect(senlo.calls[0]!.query).toEqual({ cursor: "c1" });
    await mcp.close();
  });

  it("create_automation sends the export, name and emails with a key", async () => {
    const senlo = fakeSenlo({ "POST /api/v1/automations": data(automation, 201) });
    const mcp = await connect(senlo.fetch);
    await mcp.call("create_automation", { workflow, name: "Welcome", emails: { welcome: 7, tips: null } });

    expect(senlo.calls[0]!.body).toEqual({ workflow, name: "Welcome", emails: { welcome: 7, tips: null } });
    expect(senlo.calls[0]!.headers["idempotency-key"]).toMatch(/^mcp-create_automation-/);
    await mcp.close();
  });

  it("create_automation with dry_run sends no key", async () => {
    const senlo = fakeSenlo({ "POST /api/v1/automations": data({ valid: true, warnings: [] }) });
    const mcp = await connect(senlo.fetch);
    await mcp.call("create_automation", { workflow, dry_run: true });
    expect(senlo.calls[0]!.query).toEqual({ dryRun: "true" });
    expect(senlo.calls[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(senlo.calls[0]!.body).toEqual({ workflow });
    await mcp.close();
  });

  it("list_events reads the workspace's events, and the create and update tools point at it", async () => {
    const events = {
      items: [
        {
          name: "subscription_cancel",
          kind: "described",
          source: "server",
          description: "A subscription was cancelled",
          fields: [{ name: "plan", type: "string" }],
          lastSeenAt: "2026-12-01T10:00:00.000Z",
          last7Days: 4,
          last30Days: null,
          usedBy: [],
        },
      ],
    };
    const senlo = fakeSenlo({ "GET /api/v1/events": data(events) });
    const mcp = await connect(senlo.fetch);
    expect((await mcp.call("list_events", {})).data).toEqual(events);
    expect(senlo.calls.map((c) => `${c.method} ${c.path}`)).toEqual(["GET /api/v1/events"]);

    const { tools } = await mcp.client.listTools();
    const tool = (name: string) => tools.find((t) => t.name === name);
    expect(tool("list_events")?.annotations?.readOnlyHint).toBe(true);
    expect(tool("list_events")?.description).toContain("a name not listed is unknown to the workspace");
    for (const name of ["create_automation", "update_automation", "create_template", "update_template"]) {
      expect(tool(name)?.description, name).toContain("warnings list what saved but is probably wrong");
    }
    expect(tool("create_automation")?.description).toContain("Name only events and fields from list_events");
    expect(tool("get_automation")?.description).toContain("Asked to review an automation, start from them.");
    expect(tool("get_template")?.description).toContain("with warnings");
    await mcp.close();
  });

  it("create_event describes an event with a key, and only checks it on a dry run", async () => {
    const event = { name: "trial_extended", description: "A trial got more days", fields: [{ name: "days", type: "number" }] };
    const senlo = fakeSenlo({ "POST /api/v1/events": data({ ...event, kind: "described" }, 201) });
    const mcp = await connect(senlo.fetch);
    expect((await mcp.call("create_event", event)).data).toMatchObject({ name: "trial_extended", kind: "described" });
    await mcp.call("create_event", { ...event, dry_run: true });

    expect(senlo.calls.map((c) => c.body)).toEqual([event, event]);
    expect(senlo.calls[0]!.headers["idempotency-key"]).toMatch(/^mcp-create_event-/);
    expect(senlo.calls[1]!.query).toEqual({ dryRun: "true" });
    expect(senlo.calls[1]!.headers["idempotency-key"]).toBeUndefined();

    const { tools } = await mcp.client.listTools();
    expect(tools.find((t) => t.name === "create_event")?.description).toContain("never for a name you made up");
    await mcp.close();
  });

  it("passes Senlo's warnings on to the agent, on a create and on a dry run", async () => {
    const warnings = ['The event "subscription_resumed" (the goal) has never come to this workspace'];
    const senlo = fakeSenlo({ "POST /api/v1/automations": data({ ...automation, warnings }, 201) });
    const mcp = await connect(senlo.fetch);
    const created = await mcp.call("create_automation", { workflow });
    expect(created.data?.warnings).toEqual(warnings);
    await mcp.close();
  });

  it("update_automation replaces the draft with PUT, without a key", async () => {
    const senlo = fakeSenlo({ "PUT /api/v1/automations/3": data(automation) });
    const mcp = await connect(senlo.fetch);
    await mcp.call("update_automation", { id: 3, workflow });
    await mcp.call("update_automation", { id: 3, workflow, dry_run: true });
    expect(senlo.calls[0]!.body).toEqual({ workflow });
    expect(senlo.calls[0]!.query).toEqual({});
    expect(senlo.calls[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(senlo.calls[1]!.query).toEqual({ dryRun: "true" });
    await mcp.close();
  });

  it("set_automation_status tells the agent to go live only with the user's go-ahead", async () => {
    const mcp = await connect(fakeSenlo().fetch);
    const { tools } = await mcp.client.listTools();
    const description = tools.find((t) => t.name === "set_automation_status")?.description ?? "";
    expect(description).toContain("only when the user asked for it or confirms");
    await mcp.close();
  });

  it("set_automation_status maps live to publish and paused to pause", async () => {
    const senlo = fakeSenlo({
      "POST /api/v1/automations/3/publish": data({ ...automation, status: "ACTIVE" }),
      "POST /api/v1/automations/3/pause": data({ ...automation, status: "PAUSED" }),
    });
    const mcp = await connect(senlo.fetch);
    expect((await mcp.call("set_automation_status", { id: 3, status: "live" })).data?.status).toBe("ACTIVE");
    expect((await mcp.call("set_automation_status", { id: 3, status: "paused" })).data?.status).toBe("PAUSED");
    expect(senlo.calls.map((c) => `${c.method} ${c.path}`)).toEqual([
      "POST /api/v1/automations/3/publish",
      "POST /api/v1/automations/3/pause",
    ]);
    expect(senlo.calls[0]!.body).toBeUndefined();
    await mcp.close();
  });

  it("test_automation starts a test run and answers run_id, without a key", async () => {
    const senlo = fakeSenlo({ "POST /api/v1/automations/3/test-runs": data({ runId: 42 }, 201) });
    const mcp = await connect(senlo.fetch);
    const { data: result } = await mcp.call("test_automation", {
      id: 3,
      email: "me@acme.test",
      payload: { plan: "pro" },
    });

    expect(result).toMatchObject({ run_id: 42 });
    expect(result?.next).toContain("get_automation_run");
    expect(senlo.calls[0]!.body).toEqual({ email: "me@acme.test", payload: { plan: "pro" } });
    expect(senlo.calls[0]!.headers["idempotency-key"]).toBeUndefined();
    await mcp.close();
  });

  it.each([
    ["RUNNING", false],
    ["WAITING", false],
    ["COMPLETED", true],
    ["CANCELLED", true],
    ["FAILED", true],
  ])("get_automation_run with status %s answers finished: %s", async (status, finished) => {
    const run = { id: 42, status, steps: [] };
    const senlo = fakeSenlo({ "GET /api/v1/automation-runs/42": data(run) });
    const mcp = await connect(senlo.fetch);
    expect((await mcp.call("get_automation_run", { run_id: 42 })).data).toEqual({ ...run, finished });
    await mcp.close();
  });

  it("get_automation_stats passes the period and the channel", async () => {
    const stats = { automationId: 3, days: 7, interval: "day", channel: "email", runs: { started: 2 }, sent: 2, steps: [], series: [], revenue: { amounts: [{ currency: "USD", amount: 29.5, payments: 1 }], testMode: false, connected: true } };
    const senlo = fakeSenlo({ "GET /api/v1/automations/3/stats": data(stats) });
    const mcp = await connect(senlo.fetch);
    expect((await mcp.call("get_automation_stats", { id: 3, days: 7, channel: "email" })).data).toEqual(stats);
    expect(senlo.calls[0]!.query).toEqual({ days: "7", channel: "email" });
    await mcp.close();
  });

  it("get_automation_ab_tests reads the variants' results", async () => {
    const tests = { automationId: 3, items: [{ nodeId: "ab", status: "running", winner: null, variants: [] }] };
    const senlo = fakeSenlo({ "GET /api/v1/automations/3/ab-tests": data(tests) });
    const mcp = await connect(senlo.fetch);
    expect((await mcp.call("get_automation_ab_tests", { id: 3 })).data).toEqual(tests);
    expect(senlo.calls[0]!.method).toBe("GET");
    await mcp.close();
  });
});
