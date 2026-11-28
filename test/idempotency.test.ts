import { describe, expect, it } from "vitest";
import { idempotencyKey } from "../src/tools/shared.js";

describe("idempotencyKey", () => {
  it("is the tool's name and a 40-character hash", async () => {
    expect(await idempotencyKey("create_template", { a: 1 })).toMatch(/^mcp-create_template-[0-9a-f]{40}$/);
  });

  it("does not depend on key order, at any depth", async () => {
    const a = await idempotencyKey("t", { x: 1, y: { b: [{ q: 1, p: 2 }], a: 2 } });
    const b = await idempotencyKey("t", { y: { a: 2, b: [{ p: 2, q: 1 }] }, x: 1 });
    expect(a).toBe(b);
  });

  it("changes with the arguments, array order and the tool", async () => {
    const base = await idempotencyKey("t", { list: [1, 2] });
    expect(await idempotencyKey("t", { list: [2, 1] })).not.toBe(base);
    expect(await idempotencyKey("t", { list: [1, 2, 3] })).not.toBe(base);
    expect(await idempotencyKey("u", { list: [1, 2] })).not.toBe(base);
  });

  it("stays within the length Senlo accepts", async () => {
    const key = await idempotencyKey("create_automation", { huge: "x".repeat(100_000) });
    expect(key.length).toBeLessThanOrEqual(255);
  });
});
