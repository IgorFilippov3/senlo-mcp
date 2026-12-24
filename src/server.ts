import {
  McpServer,
  OAuthError,
  OAuthErrorCode,
  bearerAuthChallengeResponse,
  createMcpHandler,
  originValidationResponse,
  verifyBearerToken,
} from "@modelcontextprotocol/server";
import type { JWTVerifyGetKey } from "jose";
import type { SenloMcpConfig } from "./config.js";
import {
  createJwtVerifier,
  isApiKey,
  protectedResourceMetadata,
  protectedResourcePaths,
  resourceMetadataUrl,
} from "./oauth.js";
import { SenloClient } from "./senlo-client.js";
import { fail, ok } from "./tool-result.js";
import { TOOLS, type ToolContext } from "./tools/index.js";
import { VERSION } from "./version.js";

/** What clients show the model about this server before any tool is called. */
export const INSTRUCTIONS = `Senlo sends the user's transactional email (password resets, receipts, onboarding): on Senlo Cloud from their own verified domain, self-hosted through their own email provider. With these tools you create the email templates, the triggers that send them from code, and automations, in the user's Senlo workspace.

Start with get_guide: templates are design documents of rows, columns and blocks, never HTML (except templates imported as HTML, format "html", whose code update_template changes with html). The usual order: create_template (dry_run first), preview_template, create_trigger with the template's variables, get_send_snippet for the user's code, send_test to check it in an inbox (on Senlo Cloud this works before a domain is verified). Automations: create_automation, test_automation, get_automation_run, then set_automation_status live once the user agrees; get_send_snippet with event gives the code that starts it. How a live automation does: get_automation_stats; an A/B test step's results: get_automation_ab_tests. Groups of contacts: list_segments, create_segment (dry_run first, and tell the user how many match); an automation can start when someone enters or leaves one, or stops doing something.

Before you build, ask what the build depends on and the request does not say (event names, payload fields and values, links) and wait for the answers; take event names and fields from list_events, and describe a new event the user agreed to with create_event. If the user says to go ahead without them, end your answer with every assumption you made. Creates and changes answer warnings: fix them, or tell the user.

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
        // The title twice: clients read the tool's, directories (Anthropic's among them) read the annotation's.
        annotations: { title: tool.title, ...tool.annotations },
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
  /** The authorization server's signing keys; for tests. Default: its JWKS over HTTP. */
  jwks?: JWTVerifyGetKey;
  onerror?: (error: Error) => void;
  /** Called with the non-secret claims of every accepted OAuth token (debug logging). */
  onTokenAccepted?: (claims: Record<string, unknown>) => void;
}

/** Public discovery documents: any origin may read them (browser-based clients such as the MCP Inspector). */
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, OPTIONS",
  "Access-Control-Allow-Headers": "*",
};

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json", ...headers } });

/** An IPv4 or IPv6 address as text. */
const IP_SHAPE = /^[0-9A-Fa-f:.]{2,45}$/;

/**
 * The client's address as the proxy in front set it (`X-Real-IP`), passed on
 * to Senlo for its per-IP limits; undefined when absent or not an address.
 * Read only with OAuth on: that is Senlo Cloud, behind Caddy, which
 * overwrites the header, so a client cannot choose its own.
 */
function proxiedClientIp(request: Request): string | undefined {
  const ip = request.headers.get("X-Real-IP")?.trim();
  return ip && IP_SHAPE.test(ip) ? ip : undefined;
}

/** The bearer token of a request, or null. */
function bearer(request: Request): string | null {
  const match = /^Bearer\s+(\S+)\s*$/i.exec(request.headers.get("Authorization") ?? "");
  return match?.[1] ?? null;
}

/**
 * The whole server as a web-standard handler: `GET /health`, and the MCP
 * endpoint at `config.path`. Every MCP request needs a bearer token.
 *
 * - A Senlo API key (`snl_...`, with the manage permission) goes to Senlo
 *   unchecked; Senlo decides.
 * - With `config.oauth`, any other token must be a valid access token from
 *   the authorization server; a missing or bad one gets 401 with
 *   `WWW-Authenticate: Bearer ... resource_metadata="..."`, which is how a
 *   client finds where to sign in and when to refresh. The discovery
 *   document is served at `/.well-known/oauth-protected-resource` (bare and
 *   with the MCP path). Every call to Senlo (OAuth token or API key) then
 *   carries `Senlo-Mcp-Secret` and the client's address from `X-Real-IP`
 *   (`Senlo-Client-Ip`), so Senlo's per-IP limits see each user.
 *
 * Requests from a browser origin not in `config.allowedOrigins` are refused.
 */
export function createSenloMcpHandler(config: SenloMcpConfig, options: SenloMcpHandlerOptions = {}) {
  const mcp = createMcpHandler(
    ({ authInfo }) =>
      createSenloMcpServer({
        api: new SenloClient({
          baseUrl: config.apiUrl,
          token: authInfo?.token ?? "",
          mcpSecret: config.oauth?.mcpSecret,
          clientIp: typeof authInfo?.extra?.clientIp === "string" ? authInfo.extra.clientIp : undefined,
          fetch: options.fetch,
        }),
        publicUrl: config.publicUrl,
      }),
    { onerror: options.onerror },
  );

  const oauth = config.oauth;
  const verifier = oauth ? createJwtVerifier(oauth, options.jwks) : null;
  const metadataPaths = oauth ? protectedResourcePaths(oauth) : [];
  const challengeUrl = oauth ? resourceMetadataUrl(oauth) : undefined;

  const fetchHandler = async (request: Request): Promise<Response> => {
    const { pathname } = new URL(request.url);

    if (pathname === "/health") return json(200, { ok: true, version: VERSION });
    if (oauth && metadataPaths.includes(pathname)) {
      if (request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });
      if (request.method !== "GET") {
        return json(405, { error: "Use GET." }, { ...CORS, Allow: "GET, OPTIONS" });
      }
      return json(200, protectedResourceMetadata(oauth), { ...CORS, "Cache-Control": "public, max-age=3600" });
    }
    if (pathname !== config.path) return json(404, { error: `Not found. The MCP endpoint is ${config.path}.` });

    if (request.headers.has("Origin")) {
      const refused = originValidationResponse(request, config.allowedOrigins);
      if (refused) return refused;
    }

    const token = bearer(request);
    const clientIp = oauth ? proxiedClientIp(request) : undefined;
    if (oauth && verifier && !(token && isApiKey(token))) {
      let authInfo;
      try {
        authInfo = await verifyBearerToken(request.headers.get("Authorization"), {
          verifier,
          expectedResource: new URL(oauth.resource),
          resourceMetadataUrl: challengeUrl,
        });
      } catch (error) {
        if (!(error instanceof OAuthError) || error.code === OAuthErrorCode.ServerError) {
          options.onerror?.(error instanceof Error ? error : new Error(String(error)));
        }
        return bearerAuthChallengeResponse(error, { resourceMetadataUrl: challengeUrl });
      }
      options.onTokenAccepted?.((authInfo.extra?.claims as Record<string, unknown> | undefined) ?? {});
      return mcp.fetch(request, { authInfo: { ...authInfo, extra: { ...authInfo.extra, clientIp } } });
    }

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

    return mcp.fetch(request, { authInfo: { token, clientId: "senlo-api-key", scopes: [], extra: { clientIp } } });
  };

  return { fetch: fetchHandler, close: () => mcp.close() };
}

export type SenloMcpHandler = ReturnType<typeof createSenloMcpHandler>;
