import { McpServer, createMcpHandler, originValidationResponse } from "@modelcontextprotocol/server";
import type { SenloMcpConfig } from "./config.js";
import { SenloClient } from "./senlo-client.js";
import { fail, ok } from "./tool-result.js";
import { TOOLS, type ToolContext } from "./tools/index.js";
import { VERSION } from "./version.js";

/** What clients show the model about this server before any tool is called. */
export const INSTRUCTIONS = `Senlo sends the user's transactional email (password resets, receipts, onboarding) through their own email provider. With these tools you create the email templates, the triggers that send them from code, and automations, in the user's Senlo workspace.

Start with get_guide: templates are design documents of rows, columns and blocks, never HTML. The usual order: create_template (dry_run first), preview_template, create_trigger with the template's variables, get_send_snippet for the user's code, send_test to check it in an inbox. Automations: create_automation, test_automation, get_automation_run, then set_automation_status live once the user agrees; get_send_snippet with event gives the code that starts it.

When a call fails, the error lists every invalid field with its path and a hint: fix exactly those and call again. Nothing can be deleted through these tools; tell the user to remove what is not needed in Senlo.`;

/** One MCP server instance for one request, acting as the caller's token. */
export function createSenloMcpServer(ctx: ToolContext): McpServer {
  const server = new McpServer({ name: "senlo", version: VERSION }, { instructions: INSTRUCTIONS });
  for (const tool of TOOLS) {
    server.registerTool(
      tool.name,
      {
        title: tool.title,
        description: tool.description,
        inputSchema: tool.inputSchema,
        annotations: tool.annotations,
      },
      async (args: unknown) => {
        try {
          return ok(await tool.run(args as never, ctx));
        } catch (error) {
          return fail(error);
        }
      },
    );
  }
  return server;
}

export interface SenloMcpHandlerOptions {
  /** How the server calls Senlo; for tests. Default: the global `fetch`. */
  fetch?: typeof fetch;
  onerror?: (error: Error) => void;
}

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

/** The bearer token of a request, or null. */
function bearer(request: Request): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("Authorization") ?? "");
  return match?.[1] ?? null;
}

/**
 * The whole server as a web-standard handler: `GET /health`, and the MCP
 * endpoint at `config.path`. Every MCP request needs a bearer token (a
 * Senlo API key with the manage permission); the server does not check it,
 * it calls Senlo with it, and Senlo decides. Requests from a browser origin
 * not in `config.allowedOrigins` are refused.
 */
export function createSenloMcpHandler(config: SenloMcpConfig, options: SenloMcpHandlerOptions = {}) {
  const mcp = createMcpHandler(
    ({ authInfo }) =>
      createSenloMcpServer({
        api: new SenloClient({ baseUrl: config.apiUrl, token: authInfo?.token ?? "", fetch: options.fetch }),
        publicUrl: config.publicUrl,
      }),
    { onerror: options.onerror },
  );

  const fetchHandler = async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);

    if (pathname === "/health") return json(200, { ok: true, version: VERSION });
    if (pathname !== config.path) return json(404, { error: `Not found. The MCP endpoint is ${config.path}.` });

    if (request.headers.has("Origin")) {
      const refused = originValidationResponse(request, config.allowedOrigins);
      if (refused) return refused;
    }

    const token = bearer(request);
    if (!token) {
      return json(
        401,
        {
          error:
            "Missing Authorization header. Send a Senlo API key with the manage permission: Authorization: Bearer snl_...",
        },
        { "WWW-Authenticate": 'Bearer realm="senlo"' },
      );
    }

    return mcp.fetch(request, { authInfo: { token, clientId: "senlo-api-key", scopes: [] } });
  };

  return { fetch: fetchHandler, close: () => mcp.close() };
}

export type SenloMcpHandler = ReturnType<typeof createSenloMcpHandler>;
