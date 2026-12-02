/**
 * The server's settings, read from environment variables. Takes the
 * environment as an argument (not `process.env`), so the same code runs on
 * Node and on a web-standard runtime that hands its env to the handler.
 */
export interface SenloMcpConfig {
  /** Where the server calls Senlo's API v1; may be an internal address. */
  apiUrl: string;
  /** The Senlo address shown in send snippets: the one the user's code reaches. */
  publicUrl: string;
  port: number;
  host: string;
  /** The MCP endpoint's path. */
  path: string;
  /** Browser origin hostnames allowed to call the server; requests without an Origin are always allowed. */
  allowedOrigins: string[];
  /** OAuth sign-in (Senlo Cloud); null keeps the server on API keys only, as a self-hosted install runs it. */
  oauth: OAuthConfig | null;
}

/**
 * OAuth as a resource server: the server checks the access token itself, so
 * that a missing or expired one gets the 401 a client refreshes on, and then
 * passes it to Senlo with the shared secret; Senlo checks it again in full.
 */
export interface OAuthConfig {
  /** `SENLO_OAUTH_ISSUER`: the authorization server, the tokens' `iss` (the AuthKit domain). */
  issuer: string;
  /** `MCP_RESOURCE_URL`: this server's public URL as users enter it, the tokens' `aud`. */
  resource: string;
  /**
   * `SENLO_MCP_SECRET`: sent to Senlo as `Senlo-Mcp-Secret` with every call
   * (OAuth tokens and API keys), with the client's address from `X-Real-IP`
   * next to it. The server must then sit behind a proxy that overwrites
   * `X-Real-IP` (Caddy's `header_up X-Real-IP {remote_host}`).
   */
  mcpSecret: string;
}

export type Env = Record<string, string | undefined>;

export class ConfigError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ConfigError";
  }
}

function url(name: string, value: string | undefined): string {
  if (!value) throw new ConfigError(`${name} is required: the address of the Senlo instance, such as https://senlo.io`);
  let parsed: URL;
  try {
    parsed = new URL(value);
  } catch {
    throw new ConfigError(`${name} is not a URL: ${value}`);
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new ConfigError(`${name} must start with http:// or https://`);
  }
  return parsed.toString().replace(/\/+$/, "");
}

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** HTTPS, or plain HTTP on this machine only: tokens and their keys never travel in the clear. */
function secureUrl(name: string, value: string | undefined): string {
  const checked = url(name, value);
  const parsed = new URL(checked);
  if (parsed.protocol !== "https:" && !LOCAL_HOSTS.has(parsed.hostname)) {
    throw new ConfigError(`${name} must use https:// (plain http:// only on localhost)`);
  }
  if (parsed.hash) throw new ConfigError(`${name} must not have a #fragment`);
  return checked;
}

const MIN_SECRET_LENGTH = 32;

function loadOAuth(env: Env, path: string): OAuthConfig | null {
  const rawIssuer = env.SENLO_OAUTH_ISSUER?.trim();
  const rawResource = env.MCP_RESOURCE_URL?.trim();
  if (!rawIssuer && !rawResource) return null;
  if (!rawIssuer || !rawResource) {
    throw new ConfigError(
      "SENLO_OAUTH_ISSUER and MCP_RESOURCE_URL go together: set both to turn OAuth on, or neither to accept API keys only",
    );
  }
  const issuer = secureUrl("SENLO_OAUTH_ISSUER", rawIssuer);
  const resource = secureUrl("MCP_RESOURCE_URL", rawResource);
  if (new URL(resource).pathname !== path) {
    throw new ConfigError(`MCP_RESOURCE_URL must end in the MCP path ${path}, the address clients connect to: ${resource}`);
  }
  const mcpSecret = env.SENLO_MCP_SECRET?.trim() ?? "";
  if (mcpSecret.length < MIN_SECRET_LENGTH) {
    throw new ConfigError(
      `SENLO_MCP_SECRET is required with OAuth, at least ${MIN_SECRET_LENGTH} characters, the same value as in Senlo: Senlo accepts OAuth tokens only together with it`,
    );
  }
  return { issuer, resource, mcpSecret };
}

export function loadConfig(env: Env): SenloMcpConfig {
  const apiUrl = url("SENLO_API_URL", env.SENLO_API_URL);
  const port = Number(env.PORT ?? 3000);
  if (!Number.isInteger(port) || port <= 0 || port > 65535) throw new ConfigError(`PORT is not a port: ${env.PORT}`);
  const path = env.MCP_PATH ?? "/mcp";
  if (!path.startsWith("/")) throw new ConfigError("MCP_PATH must start with /");

  return {
    apiUrl,
    publicUrl: env.SENLO_PUBLIC_URL ? url("SENLO_PUBLIC_URL", env.SENLO_PUBLIC_URL) : apiUrl,
    port,
    host: env.HOST ?? "0.0.0.0",
    path,
    allowedOrigins: (env.MCP_ALLOWED_ORIGINS ?? "")
      .split(",")
      .map((h) => h.trim())
      .filter(Boolean),
    oauth: loadOAuth(env, path),
  };
}
