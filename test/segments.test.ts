import { describe, expect, it } from "vitest";
import { data, fakeSenlo } from "./fake-senlo.js";
import { connect } from "./harness.js";

const segment = { name: "On trial", rules: { op: "and", rules: [{ source: "contact", path: "billing_status", operator: "eq", value: "trialing" }] } };

describe("segments", () => {
  it("lists them and reads one", async () => {
    const stored = { id: 5, ...segment, status: "ready", contacts: 12 };
    const senlo = fakeSenlo({ "GET /api/v1/segments": data({ items: [stored] }), "GET /api/v1/segments/5": data(stored) });
    const mcp = await connect(senlo.fetch);
    expect((await mcp.call("list_segments", {})).data).toEqual({ items: [stored] });
    expect((await mcp.call("get_segment", { id: 5 })).data).toEqual(stored);
    await mcp.close();
  });

  it("creates one with a key, and only counts who matches on a dry run", async () => {
    const senlo = fakeSenlo({ "POST /api/v1/segments": data({ id: 5, ...segment, status: "building", contacts: null, warnings: [] }, 201) });
    const mcp = await connect(senlo.fetch);
    await mcp.call("create_segment", { ...segment, dry_run: true });
    expect((await mcp.call("create_segment", segment)).data).toMatchObject({ id: 5, status: "building" });

    expect(senlo.calls.map((c) => c.body)).toEqual([segment, segment]);
    expect(senlo.calls[0]!.query).toEqual({ dryRun: "true" });
    expect(senlo.calls[0]!.headers["idempotency-key"]).toBeUndefined();
    expect(senlo.calls[1]!.headers["idempotency-key"]).toMatch(/^mcp-create_segment-/);

    const { tools } = await mcp.client.listTools();
    expect(tools.find((t) => t.name === "create_segment")?.description).toContain("tell the user how many contacts match");
    await mcp.close();
  });
});
