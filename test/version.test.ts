import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { VERSION } from "../src/version.js";

describe("VERSION", () => {
  it("equals package.json's version", () => {
    const pkg = JSON.parse(readFileSync(new URL("../package.json", import.meta.url), "utf8")) as { version: string };
    expect(VERSION).toBe(pkg.version);
  });

  it("equals server.json's version, which the MCP Registry publishes", () => {
    const server = JSON.parse(readFileSync(new URL("../server.json", import.meta.url), "utf8")) as {
      version: string;
      description: string;
    };
    expect(server.version).toBe(VERSION);
    // The registry refuses longer descriptions.
    expect(server.description.length).toBeLessThanOrEqual(100);
  });
});
