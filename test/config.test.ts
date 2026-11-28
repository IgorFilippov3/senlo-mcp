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
});
