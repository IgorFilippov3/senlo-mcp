import { createServer } from "node:http";
import { toNodeHandler } from "@modelcontextprotocol/node";
import { ConfigError, loadConfig } from "./config.js";
import { createSenloMcpHandler } from "./server.js";
import { VERSION } from "./version.js";

/** The Node entry: the web handler on `node:http`, with a clean shutdown. */
function main() {
  let config;
  try {
    config = loadConfig(process.env);
  } catch (error) {
    if (error instanceof ConfigError) {
      console.error(`senlo-mcp: ${error.message}`);
      process.exit(1);
    }
    throw error;
  }

  const log = (level: "info" | "error", message: string, extra: Record<string, unknown> = {}) =>
    console[level](JSON.stringify({ level, message, time: new Date().toISOString(), ...extra }));

  const handler = createSenloMcpHandler(config, {
    onerror: (error) => log("error", "MCP request failed", { error: error.message }),
    // SENLO_OAUTH_DEBUG=1: one line per OAuth request with the token's claims
    // (user, project, client, consent id, times), never the token. For checking
    // the WorkOS setup; leave it off in production.
    onTokenAccepted:
      process.env.SENLO_OAUTH_DEBUG === "1" ? (claims) => log("info", "OAuth token accepted", { claims }) : undefined,
  });
  const node = toNodeHandler(handler, {
    onerror: (error) => log("error", "Request could not be served", { error: error.message }),
  });

  const server = createServer((req, res) => {
    void node(req, res);
  });
  server.listen(config.port, config.host, () => {
    log("info", "senlo-mcp listening", {
      version: VERSION,
      address: `http://${config.host}:${config.port}${config.path}`,
      senlo: config.apiUrl,
      oauth: config.oauth ? { issuer: config.oauth.issuer, resource: config.oauth.resource } : "off",
    });
  });

  const shutdown = (signal: string) => {
    log("info", "Shutting down", { signal });
    server.close();
    void handler.close().finally(() => process.exit(0));
    // Requests that do not finish in time are dropped.
    setTimeout(() => process.exit(0), 10_000).unref();
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main();
