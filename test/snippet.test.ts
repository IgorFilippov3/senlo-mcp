import { describe, expect, it } from "vitest";
import { SNIPPET_LANGUAGES, sendSnippet } from "../src/tools/snippet.js";
import { data, fakeSenlo } from "./fake-senlo.js";
import { connect } from "./harness.js";

const trigger = {
  id: 7,
  name: "Password reset",
  variablesSchema: { userName: "O'Brien", vip: true, note: null, items: [1, "a"] },
};

describe("sendSnippet", () => {
  it.each(SNIPPET_LANGUAGES)("%s calls /api/triggered on the public URL with the trigger id", (language) => {
    const code = sendSnippet(language, "https://senlo.example", trigger);
    expect(code).toContain("https://senlo.example/api/triggered");
    expect(code).toContain("7");
    expect(code).toContain("SENLO_API_KEY");
    expect(code).toContain('"send" permission');
  });

  it("javascript passes the variables as JSON", () => {
    const code = sendSnippet("javascript", "https://s.test", trigger);
    expect(code).toContain("id: 7,");
    expect(code).toContain('"userName": "O\'Brien"');
    expect(code).toContain('"vip": true');
  });

  it("python writes True, None and lists", () => {
    const code = sendSnippet("python", "https://s.test", trigger);
    expect(code).toContain('"data": {"userName": "O\'Brien", "vip": True, "note": None, "items": [1, "a"]}');
  });

  it("php escapes single quotes and writes arrays", () => {
    const code = sendSnippet("php", "https://s.test", trigger);
    expect(code).toContain("'data' => ['userName' => 'O\\'Brien', 'vip' => true, 'note' => null, 'items' => [1, 'a']]");
  });

  it("curl closes and reopens the single-quoted body around a quote", () => {
    const code = sendSnippet("curl", "https://s.test", trigger);
    expect(code).toContain(`"userName":"O'\\''Brien"`);
    expect(code).toContain('"to":"recipient@example.com"');
  });

  it("a trigger without variables sends empty data", () => {
    const code = sendSnippet("javascript", "https://s.test", { id: 1, name: "T", variablesSchema: null });
    expect(code).toContain("data: {},");
  });
});

describe("get_send_snippet", () => {
  it("reads the trigger and writes the code for the public URL, not the API URL", async () => {
    const senlo = fakeSenlo({ "GET /api/v1/triggers/7": data(trigger) });
    const mcp = await connect(senlo.fetch);
    const { data: result } = await mcp.call("get_send_snippet", { trigger_id: 7, language: "python" });

    expect(result?.language).toBe("python");
    expect(result?.variables).toEqual(["userName", "vip", "note", "items"]);
    expect(result?.code).toContain("https://senlo.example/api/triggered");
    expect(result?.code).not.toContain("senlo.test");
    await mcp.close();
  });

  it("refuses a language it does not write", async () => {
    const senlo = fakeSenlo();
    const mcp = await connect(senlo.fetch);
    const failed = await mcp.client
      .callTool({ name: "get_send_snippet", arguments: { trigger_id: 7, language: "ruby" } })
      .then((r) => !!r.isError, () => true);
    expect(failed).toBe(true);
    expect(senlo.calls).toHaveLength(0);
    await mcp.close();
  });
});
