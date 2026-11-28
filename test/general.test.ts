import { describe, expect, it } from "vitest";
import { data, fakeSenlo } from "./fake-senlo.js";
import { connect } from "./harness.js";

const guide = { order: ["get_guide", "create_template"], rules: "Blocks, never HTML.", schemas: { design: {} }, examples: { emails: [] } };

describe("general tools", () => {
  it("get_guide leaves the schemas and examples out unless asked", async () => {
    const senlo = fakeSenlo({ "GET /api/v1/guide": data(guide) });
    const mcp = await connect(senlo.fetch);
    expect((await mcp.call("get_guide")).data).toEqual({ order: guide.order, rules: guide.rules });
    expect((await mcp.call("get_guide", { include: ["schemas"] })).data).toEqual({
      order: guide.order,
      rules: guide.rules,
      schemas: guide.schemas,
    });
    expect((await mcp.call("get_guide", { include: ["schemas", "examples"] })).data).toEqual(guide);
    await mcp.close();
  });
});
