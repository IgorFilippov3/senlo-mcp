import { vi } from "vitest";

export interface Recorded {
  method: string;
  path: string;
  query: Record<string, string>;
  headers: Record<string, string>;
  body: unknown;
}

type Route = (call: Recorded) => { status?: number; body: unknown } | undefined;

/**
 * A stand-in Senlo: answers API v1 calls from `routes` (by "METHOD /path")
 * and records every call, so a test can check what the MCP server sent.
 */
export function fakeSenlo(routes: Record<string, Route | { status?: number; body: unknown }> = {}) {
  const calls: Recorded[] = [];
  const fetch = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = new URL(typeof input === "string" || input instanceof URL ? input : input.url);
    const headers = Object.fromEntries(new Headers(init?.headers).entries());
    const call: Recorded = {
      method: init?.method ?? "GET",
      path: url.pathname,
      query: Object.fromEntries(url.searchParams.entries()),
      headers,
      body: typeof init?.body === "string" ? JSON.parse(init.body) : undefined,
    };
    calls.push(call);
    const route = routes[`${call.method} ${call.path}`];
    const answer = typeof route === "function" ? route(call) : route;
    if (!answer) {
      return new Response(
        JSON.stringify({ error: { code: "NOT_FOUND", message: `No fake for ${call.method} ${call.path}`, requestId: "req_fake" } }),
        { status: 404 },
      );
    }
    return new Response(JSON.stringify(answer.body), { status: answer.status ?? 200 });
  });
  return { fetch: fetch as unknown as typeof globalThis.fetch, calls };
}

/** A Senlo success body. */
export const data = (value: unknown, status = 200) => ({ status, body: { data: value } });
