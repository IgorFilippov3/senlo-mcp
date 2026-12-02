import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTPayload, type JWTVerifyGetKey } from "jose";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import type { OAuthConfig, SenloMcpConfig } from "../src/config.js";
import { createSenloMcpHandler } from "../src/server.js";
import { data, fakeSenlo } from "./fake-senlo.js";
import { config, connect, initializeRequest } from "./harness.js";

const ISSUER = "https://auth.senlo.test";
const RESOURCE = "https://mcp.senlo.test/mcp";
const SECRET = "mcp-secret-".padEnd(40, "x");
const oauth: OAuthConfig = { issuer: ISSUER, resource: RESOURCE, mcpSecret: SECRET };
const oauthConfig: SenloMcpConfig = { ...config, oauth };
const METADATA_URL = "https://mcp.senlo.test/.well-known/oauth-protected-resource/mcp";

let privateKey: CryptoKey;
let jwks: JWTVerifyGetKey;
let otherKey: CryptoKey;

beforeAll(async () => {
  const pair = await generateKeyPair("RS256", { extractable: true });
  privateKey = pair.privateKey;
  jwks = createLocalJWKSet({ keys: [{ ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256" }] });
  otherKey = (await generateKeyPair("RS256")).privateKey;
});

/** An access token as AuthKit issues it; `claims` overrides, `exp` in seconds from now. */
async function token(claims: JWTPayload = {}, { exp = 300, key = privateKey }: { exp?: number; key?: CryptoKey } = {}) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ iss: ISSUER, aud: RESOURCE, sub: "user_1", client_id: "client_claude", "urn:senlo:project_id": "42", ...claims })
    .setProtectedHeader({ alg: "RS256", kid: "k1" })
    .setIssuedAt(now - 10)
    .setExpirationTime(now + exp)
    .sign(key);
}

const handlers: Array<{ close(): Promise<void> }> = [];
function handler(options: { fetch?: typeof fetch; jwks?: JWTVerifyGetKey; onerror?: (e: Error) => void } = {}, cfg = oauthConfig) {
  const h = createSenloMcpHandler(cfg, { fetch: options.fetch ?? fakeSenlo().fetch, jwks: options.jwks ?? jwks, onerror: options.onerror });
  handlers.push(h);
  return h;
}

afterEach(async () => {
  await Promise.all(handlers.splice(0).map((h) => h.close()));
});

describe("protected resource metadata", () => {
  it.each(["/.well-known/oauth-protected-resource", "/.well-known/oauth-protected-resource/mcp"])("is served at %s", async (path) => {
    const response = await handler().fetch(new Request(`https://mcp.senlo.test${path}`));
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(await response.json()).toEqual({
      resource: RESOURCE,
      authorization_servers: [ISSUER],
      bearer_methods_supported: ["header"],
      resource_name: "Senlo",
    });
  });

  it("answers a CORS preflight and refuses other methods", async () => {
    const h = handler();
    const preflight = await h.fetch(new Request("https://mcp.senlo.test/.well-known/oauth-protected-resource", { method: "OPTIONS" }));
    expect(preflight.status).toBe(204);
    const post = await h.fetch(new Request("https://mcp.senlo.test/.well-known/oauth-protected-resource", { method: "POST" }));
    expect(post.status).toBe(405);
  });

  it("is not served with OAuth off", async () => {
    const response = await handler({}, config).fetch(new Request("https://mcp.senlo.test/.well-known/oauth-protected-resource"));
    expect(response.status).toBe(404);
  });
});

describe("401 challenge", () => {
  it("points a client without a token at the metadata", async () => {
    const response = await handler().fetch(initializeRequest());
    expect(response.status).toBe(401);
    const challenge = response.headers.get("WWW-Authenticate")!;
    expect(challenge).toMatch(/^Bearer /);
    expect(challenge).toContain(`resource_metadata="${METADATA_URL}"`);
  });

  it.each<[string, () => Promise<string>]>([
    ["expired", () => token({}, { exp: -60 })],
    ["another audience", () => token({ aud: "https://other.example/mcp" })],
    ["another issuer", () => token({ iss: "https://evil.authkit.app" })],
    ["another key", () => token({}, { key: otherKey })],
    ["an AI agent profile", () => token({ sub_profile: "ai_agent" })],
    ["not a JWT", async () => "garbage.token.here"],
  ])("refuses a token from %s with invalid_token", async (_name, make) => {
    const fake = fakeSenlo();
    const response = await handler({ fetch: fake.fetch }).fetch(initializeRequest({ Authorization: `Bearer ${await make()}` }));
    expect(response.status).toBe(401);
    const challenge = response.headers.get("WWW-Authenticate")!;
    expect(challenge).toContain('error="invalid_token"');
    expect(challenge).toContain(`resource_metadata="${METADATA_URL}"`);
    expect(fake.calls).toHaveLength(0);
  });

  it("says why an expired token is refused", async () => {
    const response = await handler().fetch(initializeRequest({ Authorization: `Bearer ${await token({}, { exp: -60 })}` }));
    expect((await response.json()).error_description).toBe("Token has expired");
  });

  it("answers 500, not 401, when the keys do not load", async () => {
    const onerror = vi.fn();
    const broken: JWTVerifyGetKey = async () => {
      throw new TypeError("fetch failed");
    };
    const response = await handler({ jwks: broken, onerror }).fetch(initializeRequest({ Authorization: `Bearer ${await token()}` }));
    expect(response.status).toBe(500);
    expect(response.headers.get("WWW-Authenticate")).toBeNull();
    expect(onerror).toHaveBeenCalledTimes(1);
  });
});

describe("calls to Senlo", () => {
  const me = { "GET /api/v1/me": data({ project: { id: 42 } }) };

  it("pass a valid token on with the MCP secret", async () => {
    const fake = fakeSenlo(me);
    const access = await token();
    const session = await connect(fake.fetch, { token: access, handler: handler({ fetch: fake.fetch }) });
    const { isError } = await session.call("whoami");
    await session.close();
    expect(isError).toBe(false);
    expect(fake.calls[0]!.headers.authorization).toBe(`Bearer ${access}`);
    expect(fake.calls[0]!.headers["senlo-mcp-secret"]).toBe(SECRET);
  });

  it("report the accepted token's claims, never the token", async () => {
    const onTokenAccepted = vi.fn();
    const h = createSenloMcpHandler(oauthConfig, { fetch: fakeSenlo().fetch, jwks, onTokenAccepted });
    handlers.push(h);
    const access = await token({ sid: "consent_1" });
    await h.fetch(initializeRequest({ Authorization: `Bearer ${access}` }));
    expect(onTokenAccepted).toHaveBeenCalledWith(
      expect.objectContaining({ sub: "user_1", project: "42", client_id: "client_claude", sid: "consent_1" }),
    );
    expect(JSON.stringify(onTokenAccepted.mock.calls)).not.toContain(access);
  });

  it("pass an API key on unchecked, with the secret so Senlo trusts the client address", async () => {
    const fake = fakeSenlo(me);
    const session = await connect(fake.fetch, {
      token: "snl_agent",
      handler: handler({ fetch: fake.fetch }),
      headers: { "X-Real-IP": "203.0.113.7" },
    });
    const { isError } = await session.call("whoami");
    await session.close();
    expect(isError).toBe(false);
    expect(fake.calls[0]!.headers.authorization).toBe("Bearer snl_agent");
    expect(fake.calls[0]!.headers["senlo-mcp-secret"]).toBe(SECRET);
    expect(fake.calls[0]!.headers["senlo-client-ip"]).toBe("203.0.113.7");
  });

  it("pass the client address from X-Real-IP with an OAuth token", async () => {
    const fake = fakeSenlo(me);
    const session = await connect(fake.fetch, {
      token: await token(),
      handler: handler({ fetch: fake.fetch }),
      headers: { "X-Real-IP": "2001:db8::7" },
    });
    await session.call("whoami");
    await session.close();
    expect(fake.calls[0]!.headers["senlo-client-ip"]).toBe("2001:db8::7");
  });

  it("send no client address when X-Real-IP is absent or not an address", async () => {
    const fake = fakeSenlo(me);
    const session = await connect(fake.fetch, {
      token: "snl_agent",
      handler: handler({ fetch: fake.fetch }),
      headers: { "X-Real-IP": "everyone" },
    });
    await session.call("whoami");
    await session.close();
    expect(fake.calls[0]!.headers["senlo-mcp-secret"]).toBe(SECRET);
    expect(fake.calls[0]!.headers["senlo-client-ip"]).toBeUndefined();
  });

  it("never send the secret or the address with OAuth off, whatever the token", async () => {
    const fake = fakeSenlo(me);
    const session = await connect(fake.fetch, {
      token: await token(),
      handler: handler({ fetch: fake.fetch }, config),
      headers: { "X-Real-IP": "203.0.113.7" },
    });
    await session.call("whoami");
    await session.close();
    expect(fake.calls[0]!.headers["senlo-mcp-secret"]).toBeUndefined();
    expect(fake.calls[0]!.headers["senlo-client-ip"]).toBeUndefined();
  });
});
