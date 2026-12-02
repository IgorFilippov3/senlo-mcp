import { VERSION } from "./version.js";

/** An issue Senlo reports for one field of a request. */
export interface SenloIssue {
  path: string;
  code: string;
  message: string;
}

/**
 * A failure from Senlo's API, with what its error body says: the code, the
 * message, the hint written for agents and the field issues. Also used for
 * an instance that cannot be reached (`UNREACHABLE`) or does not answer
 * with JSON (`UPSTREAM_ERROR`).
 */
export class SenloApiError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
    readonly hint?: string,
    readonly issues?: SenloIssue[],
    readonly details?: Record<string, unknown>,
    readonly requestId?: string,
  ) {
    super(message);
    this.name = "SenloApiError";
  }
}

export interface SenloClientOptions {
  /** The instance's base URL, without a trailing slash. */
  baseUrl: string;
  /** The caller's token (an API key `snl_...` or an OAuth access token), passed on as is. */
  token: string;
  /**
   * Sent as `Senlo-Mcp-Secret`: set whenever the server runs with OAuth (Senlo
   * Cloud), whatever the token. Senlo refuses OAuth tokens without it, so a
   * token cannot be used against the API directly, around the tools; and it
   * trusts `Senlo-Client-Ip` only next to it.
   */
  mcpSecret?: string;
  /**
   * The end client's address, sent as `Senlo-Client-Ip` (only together with
   * `mcpSecret`): the server calls Senlo on the internal network, so without
   * it Senlo cannot tell MCP users apart in its per-IP limits.
   */
  clientIp?: string;
  /** For tests and other runtimes. Default: the global `fetch`. */
  fetch?: typeof fetch;
  /** How long a call may take before it is given up. */
  timeoutMs?: number;
}

export interface RequestOptions {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined>;
  idempotencyKey?: string;
}

/** Long enough for a test send, which waits for the provider. */
const DEFAULT_TIMEOUT_MS = 60_000;

/**
 * Senlo's API v1 over HTTP, as the caller's token: Senlo decides what it
 * may do (an OAuth token is checked by the server first, but only to answer
 * 401 correctly). Answers `data`, or throws `SenloApiError`.
 */
export class SenloClient {
  private readonly fetchFn: typeof fetch;

  constructor(private readonly options: SenloClientOptions) {
    this.fetchFn = options.fetch ?? ((...args) => globalThis.fetch(...args));
  }

  async request<T = unknown>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const url = new URL(this.options.baseUrl + path);
    for (const [key, value] of Object.entries(options.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }
    const headers: Record<string, string> = {
      Authorization: `Bearer ${this.options.token}`,
      Accept: "application/json",
      "Senlo-Client": `mcp/${VERSION}`,
    };
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    if (options.idempotencyKey) headers["Idempotency-Key"] = options.idempotencyKey;
    if (this.options.mcpSecret) {
      headers["Senlo-Mcp-Secret"] = this.options.mcpSecret;
      if (this.options.clientIp) headers["Senlo-Client-Ip"] = this.options.clientIp;
    }

    let response: Response;
    try {
      response = await this.fetchFn(url, {
        method,
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: AbortSignal.timeout(this.options.timeoutMs ?? DEFAULT_TIMEOUT_MS),
      });
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new SenloApiError(
        0,
        "UNREACHABLE",
        `Senlo at ${this.options.baseUrl} did not answer (${reason}).`,
        "Retry in a moment. If it keeps failing, the Senlo instance may be down or SENLO_API_URL may be wrong.",
      );
    }

    const text = await response.text();
    let json: unknown;
    try {
      json = text ? JSON.parse(text) : undefined;
    } catch {
      json = undefined;
    }

    if (!response.ok) {
      const error = (json as { error?: Record<string, unknown> } | undefined)?.error;
      if (error && typeof error === "object" && typeof error.code === "string") {
        throw new SenloApiError(
          response.status,
          error.code,
          String(error.message ?? "Request failed."),
          typeof error.hint === "string" ? error.hint : undefined,
          Array.isArray(error.issues) ? (error.issues as SenloIssue[]) : undefined,
          error.details && typeof error.details === "object" ? (error.details as Record<string, unknown>) : undefined,
          typeof error.requestId === "string" ? error.requestId : undefined,
        );
      }
      throw new SenloApiError(
        response.status,
        "UPSTREAM_ERROR",
        `Senlo answered ${response.status} without an API error body.`,
        "Check that SENLO_API_URL points at a Senlo instance with API v1.",
      );
    }
    if (json === undefined || typeof json !== "object" || json === null || !("data" in json)) {
      throw new SenloApiError(
        response.status,
        "UPSTREAM_ERROR",
        "Senlo answered without a data body.",
        "Check that SENLO_API_URL points at a Senlo instance with API v1.",
      );
    }
    return (json as { data: T }).data;
  }

  get<T = unknown>(path: string, query?: RequestOptions["query"]): Promise<T> {
    return this.request<T>("GET", path, { query });
  }
}
