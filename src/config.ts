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
  };
}
