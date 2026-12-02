import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import type { SenloMcpConfig } from "../src/config.js";
import { createSenloMcpHandler } from "../src/server.js";

export const config: SenloMcpConfig = {
  apiUrl: "https://senlo.test",
  publicUrl: "https://senlo.example",
  port: 3000,
  host: "127.0.0.1",
  path: "/mcp",
  allowedOrigins: ["app.senlo.test"],
  oauth: null,
};

export interface ConnectOptions {
  /** The bearer token the client sends; null sends no Authorization header. */
  token?: string | null;
  /**
   * The protocol era: "legacy" is the 2025 initialize handshake most clients
   * still use, "auto" probes for the 2026 revision first.
   */
  negotiation?: "legacy" | "auto";
  /** A handler built by the test (another config); default: one over `config` and the given fetch. */
  handler?: ReturnType<typeof createSenloMcpHandler>;
  /** Extra headers on every request, as a proxy in front would add them (X-Real-IP). */
  headers?: Record<string, string>;
}

/** An MCP client talking to the server in process, with the given Senlo stand-in. */
export async function connect(fetch: typeof globalThis.fetch, options: ConnectOptions = {}) {
  const token = options.token === undefined ? "snl_agent" : options.token;
  const handler = options.handler ?? createSenloMcpHandler(config, { fetch });
  const transport = new StreamableHTTPClientTransport(new URL("http://mcp.test/mcp"), {
    fetch: (url, init) => handler.fetch(new Request(url, init)),
    requestInit: { headers: { ...options.headers, ...(token ? { Authorization: `Bearer ${token}` } : {}) } },
  });
  const client = new Client(
    { name: "test", version: "1.0.0" },
    { versionNegotiation: { mode: options.negotiation ?? "legacy" } },
  );
  await client.connect(transport);
  return {
    client,
    handler,
    /** Calls a tool and returns the result's parts the tests look at. */
    async call(name: string, args: Record<string, unknown> = {}) {
      const result = await client.callTool({ name, arguments: args });
      const text = (result.content as Array<{ type: string; text?: string }>).map((c) => c.text ?? "").join("\n");
      return { result, text, data: result.structuredContent as Record<string, any> | undefined, isError: !!result.isError };
    },
    async close() {
      await client.close();
      await handler.close();
    },
  };
}

/** A JSON-RPC initialize request, for tests that talk HTTP to the handler directly. */
export function initializeRequest(headers: Record<string, string> = {}, path = "/mcp") {
  return new Request(`http://mcp.test${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Accept: "application/json, text/event-stream", ...headers },
    body: JSON.stringify({
      jsonrpc: "2.0",
      id: 1,
      method: "initialize",
      params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "test", version: "1.0.0" } },
    }),
  });
}
