import { describe, expect, it } from "vitest";
import { SenloApiError, SenloClient } from "../src/senlo-client.js";
import { VERSION } from "../src/version.js";
import { data, fakeSenlo } from "./fake-senlo.js";

const client = (fetch: typeof globalThis.fetch, timeoutMs?: number) =>
  new SenloClient({ baseUrl: "https://senlo.test", token: "snl_k", fetch, timeoutMs });

const raw = (status: number, body: string) =>
  (async () => new Response(body, { status })) as unknown as typeof fetch;

async function thrown(promise: Promise<unknown>): Promise<SenloApiError> {
  const error = await promise.then(
    () => undefined,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(SenloApiError);
  return error as SenloApiError;
}

describe("SenloClient", () => {
  it("answers the data of a success", async () => {
    const senlo = fakeSenlo({ "GET /api/v1/me": data({ project: { id: 1 } }) });
    expect(await client(senlo.fetch).get("/api/v1/me")).toEqual({ project: { id: 1 } });
  });

  it("sends the token, Accept and Senlo-Client; Content-Type only with a body", async () => {
    const senlo = fakeSenlo({ "GET /x": data(1), "POST /x": data(2) });
    const api = client(senlo.fetch);
    await api.get("/x");
    await api.request("POST", "/x", { body: { a: 1 }, idempotencyKey: "k1" });

    const [get, post] = senlo.calls;
    expect(get!.headers).toEqual({
      authorization: "Bearer snl_k",
      accept: "application/json",
      "senlo-client": `mcp/${VERSION}`,
    });
    expect(post!.headers["content-type"]).toBe("application/json");
    expect(post!.headers["idempotency-key"]).toBe("k1");
    expect(post!.body).toEqual({ a: 1 });
  });

  it("sends Senlo-Client-Ip only together with the MCP secret", async () => {
    const senlo = fakeSenlo({ "GET /x": data(1) });
    const base = { baseUrl: "https://senlo.test", token: "snl_k", fetch: senlo.fetch, clientIp: "203.0.113.7" };
    await new SenloClient(base).get("/x");
    await new SenloClient({ ...base, mcpSecret: "s".repeat(40) }).get("/x");

    expect(senlo.calls[0]!.headers["senlo-client-ip"]).toBeUndefined();
    expect(senlo.calls[1]!.headers["senlo-client-ip"]).toBe("203.0.113.7");
    expect(senlo.calls[1]!.headers["senlo-mcp-secret"]).toBe("s".repeat(40));
  });

  it("puts defined query values on the URL and skips undefined ones", async () => {
    const senlo = fakeSenlo({ "GET /x": data(null) });
    await client(senlo.fetch).get("/x", { limit: 5, cursor: undefined, dryRun: true });
    expect(senlo.calls[0]!.query).toEqual({ limit: "5", dryRun: "true" });
  });

  it("turns an API error body into SenloApiError with every part", async () => {
    const senlo = fakeSenlo({
      "GET /x": {
        status: 404,
        body: {
          error: {
            code: "NOT_FOUND",
            message: "Template 9 was not found.",
            hint: "List the templates.",
            issues: [{ path: "id", code: "x", message: "m" }],
            details: { resource: "Template" },
            requestId: "req_9",
          },
        },
      },
    });
    const error = await thrown(client(senlo.fetch).get("/x"));
    expect(error).toMatchObject({
      status: 404,
      code: "NOT_FOUND",
      message: "Template 9 was not found.",
      hint: "List the templates.",
      issues: [{ path: "id", code: "x", message: "m" }],
      details: { resource: "Template" },
      requestId: "req_9",
    });
  });

  it("an error status without an API error body is UPSTREAM_ERROR", async () => {
    const error = await thrown(client(raw(502, "<html>Bad gateway</html>")).get("/x"));
    expect(error.code).toBe("UPSTREAM_ERROR");
    expect(error.status).toBe(502);
    expect(error.hint).toContain("SENLO_API_URL");
  });

  it("a success without a data body is UPSTREAM_ERROR", async () => {
    expect((await thrown(client(raw(200, "{}")).get("/x"))).code).toBe("UPSTREAM_ERROR");
    expect((await thrown(client(raw(200, "")).get("/x"))).code).toBe("UPSTREAM_ERROR");
    expect((await thrown(client(raw(200, "not json")).get("/x"))).code).toBe("UPSTREAM_ERROR");
  });

  it("a network failure is UNREACHABLE", async () => {
    const down = (async () => {
      throw new TypeError("fetch failed");
    }) as unknown as typeof fetch;
    const error = await thrown(client(down).get("/x"));
    expect(error.code).toBe("UNREACHABLE");
    expect(error.status).toBe(0);
    expect(error.message).toContain("https://senlo.test");
  });

  it("gives up after the timeout", async () => {
    const hangs = ((_url: unknown, init?: RequestInit) =>
      new Promise<Response>((_resolve, reject) => {
        const signal = init?.signal;
        signal?.addEventListener("abort", () => reject(signal.reason));
      })) as unknown as typeof fetch;
    const error = await thrown(client(hangs, 20).get("/x"));
    expect(error.code).toBe("UNREACHABLE");
  });
});
