import { describe, expect, it } from "vitest";
import { ConfigError, loadConfig } from "../src/config.js";

describe("loadConfig", () => {
  it("needs only SENLO_API_URL and fills in the rest", () => {
    expect(loadConfig({ SENLO_API_URL: "https://senlo.io" })).toEqual({
      apiUrl: "https://senlo.io",
      publicUrl: "https://senlo.io",
      port: 3000,
      host: "0.0.0.0",
      path: "/mcp",
      allowedOrigins: [],
      oauth: null,
    });
  });

  it("reads every variable", () => {
    expect(
      loadConfig({
        SENLO_API_URL: "http://app:3000/",
        SENLO_PUBLIC_URL: "https://self.senlo.io/",
        PORT: "8080",
        HOST: "127.0.0.1",
        MCP_PATH: "/senlo/mcp",
        MCP_ALLOWED_ORIGINS: " app.example.com, ,claude.ai ",
      }),
    ).toEqual({
      apiUrl: "http://app:3000",
      publicUrl: "https://self.senlo.io",
      port: 8080,
      host: "127.0.0.1",
      path: "/senlo/mcp",
      allowedOrigins: ["app.example.com", "claude.ai"],
      oauth: null,
    });
  });

  it("keeps a base path and drops trailing slashes", () => {
    expect(loadConfig({ SENLO_API_URL: "https://example.com/senlo//" }).apiUrl).toBe("https://example.com/senlo");
  });

  it.each([
    [{}, /SENLO_API_URL is required/],
    [{ SENLO_API_URL: "" }, /SENLO_API_URL is required/],
    [{ SENLO_API_URL: "senlo.io" }, /SENLO_API_URL is not a URL/],
    [{ SENLO_API_URL: "ftp://senlo.io" }, /http:\/\/ or https:\/\//],
    [{ SENLO_API_URL: "https://senlo.io", SENLO_PUBLIC_URL: "nope" }, /SENLO_PUBLIC_URL is not a URL/],
    [{ SENLO_API_URL: "https://senlo.io", PORT: "abc" }, /PORT is not a port/],
    [{ SENLO_API_URL: "https://senlo.io", PORT: "70000" }, /PORT is not a port/],
    [{ SENLO_API_URL: "https://senlo.io", PORT: "0" }, /PORT is not a port/],
    [{ SENLO_API_URL: "https://senlo.io", MCP_PATH: "mcp" }, /MCP_PATH must start with \//],
  ])("refuses %j", (env, message) => {
    expect(() => loadConfig(env)).toThrow(ConfigError);
    expect(() => loadConfig(env)).toThrow(message);
  });

  describe("OAuth", () => {
    const base = { SENLO_API_URL: "https://senlo.io" };
    const secret = "s".repeat(32);

    it("turns on with the issuer, the resource URL and the secret", () => {
      expect(
        loadConfig({
          ...base,
          SENLO_OAUTH_ISSUER: "https://auth.example.authkit.app/",
          MCP_RESOURCE_URL: "https://mcp.senlo.io/mcp",
          SENLO_MCP_SECRET: ` ${secret} `,
        }).oauth,
      ).toEqual({ issuer: "https://auth.example.authkit.app", resource: "https://mcp.senlo.io/mcp", mcpSecret: secret });
    });

    it("allows plain http on localhost", () => {
      const config = loadConfig({
        ...base,
        SENLO_OAUTH_ISSUER: "http://localhost:4000",
        MCP_RESOURCE_URL: "http://127.0.0.1:3100/mcp",
        SENLO_MCP_SECRET: secret,
      });
      expect(config.oauth?.resource).toBe("http://127.0.0.1:3100/mcp");
    });

    it("stays off without both", () => {
      expect(loadConfig({ ...base, SENLO_MCP_SECRET: secret }).oauth).toBeNull();
    });

    it.each([
      [{ SENLO_OAUTH_ISSUER: "https://a.authkit.app" }, /go together/],
      [{ MCP_RESOURCE_URL: "https://mcp.senlo.io/mcp" }, /go together/],
      [{ SENLO_OAUTH_ISSUER: "http://a.authkit.app", MCP_RESOURCE_URL: "https://mcp.senlo.io/mcp", SENLO_MCP_SECRET: secret }, /SENLO_OAUTH_ISSUER must use https/],
      [{ SENLO_OAUTH_ISSUER: "https://a.authkit.app", MCP_RESOURCE_URL: "http://mcp.senlo.io/mcp", SENLO_MCP_SECRET: secret }, /MCP_RESOURCE_URL must use https/],
      [{ SENLO_OAUTH_ISSUER: "https://a.authkit.app", MCP_RESOURCE_URL: "https://mcp.senlo.io/other", SENLO_MCP_SECRET: secret }, /must end in the MCP path \/mcp/],
      [{ SENLO_OAUTH_ISSUER: "https://a.authkit.app", MCP_RESOURCE_URL: "https://mcp.senlo.io/mcp#x", SENLO_MCP_SECRET: secret }, /#fragment/],
      [{ SENLO_OAUTH_ISSUER: "https://a.authkit.app", MCP_RESOURCE_URL: "https://mcp.senlo.io/mcp" }, /SENLO_MCP_SECRET is required/],
      [{ SENLO_OAUTH_ISSUER: "https://a.authkit.app", MCP_RESOURCE_URL: "https://mcp.senlo.io/mcp", SENLO_MCP_SECRET: "short" }, /SENLO_MCP_SECRET is required/],
    ])("refuses %j", (env, message) => {
      expect(() => loadConfig({ ...base, ...env })).toThrow(message);
    });
  });
});
