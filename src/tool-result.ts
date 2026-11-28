import type { CallToolResult } from "@modelcontextprotocol/server";
import { SenloApiError } from "./senlo-client.js";

/** A successful tool answer: the data as JSON text, and as structured content when it is an object. */
export function ok(data: unknown): CallToolResult {
  const structured =
    data !== null && typeof data === "object" && !Array.isArray(data) ? (data as Record<string, unknown>) : undefined;
  return {
    content: [{ type: "text", text: JSON.stringify(data, null, 2) }],
    ...(structured ? { structuredContent: structured } : {}),
  };
}

/**
 * A failure the model reads and recovers from: Senlo's code, message and
 * hint, then each invalid field with its path, so the next call can fix
 * exactly those.
 */
export function fail(error: unknown): CallToolResult {
  if (!(error instanceof SenloApiError)) {
    const message = error instanceof Error ? error.message : String(error);
    return { isError: true, content: [{ type: "text", text: `Error: ${message}` }] };
  }
  const lines = [`${error.code}: ${error.message}`];
  if (error.hint) lines.push(`Hint: ${error.hint}`);
  if (error.issues?.length) {
    lines.push("Issues:");
    for (const issue of error.issues) lines.push(`- ${issue.path || "(body)"}: ${issue.message}`);
  }
  const reasons = error.details?.reasons;
  if (Array.isArray(reasons) && reasons.length) {
    lines.push("Reasons:");
    for (const reason of reasons) lines.push(`- ${String(reason)}`);
  }
  const allowed = error.details?.allowed;
  if (Array.isArray(allowed)) lines.push(`Allowed addresses: ${allowed.join(", ") || "none"}`);
  if (error.requestId) lines.push(`Request id: ${error.requestId}`);
  return {
    isError: true,
    content: [{ type: "text", text: lines.join("\n") }],
    structuredContent: {
      error: {
        code: error.code,
        message: error.message,
        ...(error.hint ? { hint: error.hint } : {}),
        ...(error.issues ? { issues: error.issues } : {}),
        ...(error.details ? { details: error.details } : {}),
        ...(error.requestId ? { requestId: error.requestId } : {}),
      },
    },
  };
}
