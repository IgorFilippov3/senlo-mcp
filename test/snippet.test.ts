import { describe, expect, it } from "vitest";
import { SNIPPET_LANGUAGES, eventSnippet, sendSnippet } from "../src/tools/snippet.js";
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

describe("eventSnippet", () => {
  const payload = { plan: "pro", note: "it's" };

  it.each(SNIPPET_LANGUAGES)("%s posts the event to /api/events on the public URL", (language) => {
    const code = eventSnippet(language, "https://senlo.example", "user.signed_up", payload);
    expect(code).toContain("https://senlo.example/api/events");
    expect(code).toContain("user.signed_up");
    expect(code).toContain("SENLO_API_KEY");
    expect(code).toContain('"send" permission');
    expect(code).not.toContain("/api/triggered");
  });

  it("javascript sends email, name and the payload", () => {
    const code = eventSnippet("javascript", "https://s.test", "user.signed_up", payload);
    expect(code).toContain('event: "user.signed_up",');
    expect(code).toContain("email: user.email,");
    expect(code).toContain('"plan": "pro"');
  });

  it("python, php and curl write the payload in their own syntax", () => {
    expect(eventSnippet("python", "https://s.test", "e", { vip: true, x: null })).toContain('"payload": {"vip": True, "x": None}');
    expect(eventSnippet("php", "https://s.test", "e", payload)).toContain("'payload' => ['plan' => 'pro', 'note' => 'it\\'s']");
    const curl = eventSnippet("curl", "https://s.test", "e", payload);
    expect(curl).toContain(`"note":"it'\\''s"`);
    expect(curl).toContain('"email":"user@example.com"');
  });
});

describe("get_send_snippet", () => {
  it("writes the event code without calling Senlo", async () => {
    const senlo = fakeSenlo();
    const mcp = await connect(senlo.fetch);
    const { data: result, isError } = await mcp.call("get_send_snippet", {
      event: "user.signed_up",
      payload: { plan: "pro" },
      language: "javascript",
    });
    expect(isError).toBe(false);
    expect(result).toMatchObject({ kind: "event", event: "user.signed_up", language: "javascript" });
    expect(result?.code).toContain("https://senlo.example/api/events");
    expect(senlo.calls).toHaveLength(0);
    await mcp.close();
  });

  it("needs exactly one of trigger_id and event", async () => {
    const senlo = fakeSenlo();
    const mcp = await connect(senlo.fetch);
    const both = await mcp.call("get_send_snippet", { trigger_id: 7, event: "x", language: "curl" });
    const neither = await mcp.call("get_send_snippet", { language: "curl" });
    expect(both.isError).toBe(true);
    expect(neither.isError).toBe(true);
    expect(neither.text).toContain("either trigger_id");
    expect(senlo.calls).toHaveLength(0);
    await mcp.close();
  });

  it("refuses an event name Senlo would refuse", async () => {
    const mcp = await connect(fakeSenlo().fetch);
    const failed = await mcp.client
      .callTool({ name: "get_send_snippet", arguments: { event: "User Signed Up", language: "curl" } })
      .then((r) => !!r.isError, () => true);
    expect(failed).toBe(true);
    await mcp.close();
  });

  it("reads the trigger and writes the code for the public URL, not the API URL", async () => {
    const senlo = fakeSenlo({ "GET /api/v1/triggers/7": data(trigger) });
    const mcp = await connect(senlo.fetch);
    const { data: result } = await mcp.call("get_send_snippet", { trigger_id: 7, language: "python" });

    expect(result?.language).toBe("python");
    expect(result?.kind).toBe("trigger");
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
