import { z } from "zod";

/** Arguments every list tool takes. */
export const pageArgs = {
  limit: z.number().int().min(1).max(100).optional().describe("How many to return (1-100, default 50)."),
  cursor: z.string().optional().describe("nextCursor from the previous page; leave out for the first page."),
};

export const dryRunArg = z
  .boolean()
  .optional()
  .describe("true: check everything and store nothing. Use it before the real call to fix errors cheaply.");

export const idArg = (what: string) => z.number().int().positive().describe(`The ${what}'s id.`);

/** `?dryRun=true` when asked for. */
export const dryRunQuery = (dryRun: boolean | undefined) => (dryRun ? { dryRun: true } : undefined);

/** JSON with object keys sorted, so the same arguments in another order hash the same. */
function canonical(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.keys(value as Record<string, unknown>)
        .sort()
        .map((k) => [k, canonical((value as Record<string, unknown>)[k])]),
    );
  }
  return value;
}

/**
 * The `Idempotency-Key` of a creating call: a hash of the tool and its
 * arguments. A retry after a timeout then answers with what the first call
 * made, instead of creating it twice. Not used for a dry run, which stores
 * nothing, nor for test sends and test runs, which an agent repeats on
 * purpose after fixing something.
 */
export async function idempotencyKey(tool: string, args: unknown): Promise<string> {
  const bytes = new TextEncoder().encode(JSON.stringify([tool, canonical(args)]));
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  const hex = Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
  return `mcp-${tool}-${hex.slice(0, 40)}`;
}
