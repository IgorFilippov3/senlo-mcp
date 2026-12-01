import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import {
  OAuthError,
  OAuthErrorCode,
  getOAuthProtectedResourceMetadataUrl,
  type AuthInfo,
  type OAuthTokenVerifier,
} from "@modelcontextprotocol/server";
import type { OAuthConfig } from "./config.js";

/** Senlo API keys: never JWTs, passed to Senlo unchecked as before OAuth. */
export const isApiKey = (token: string) => token.startsWith("snl_");

/** Marks the `AuthInfo` of a checked OAuth token, so only those calls carry the MCP secret. */
export const OAUTH_TOKEN = "oauth";

/** AuthKit publishes its signing keys here. */
export const jwksUrl = (issuer: string) => `${issuer}/oauth2/jwks`;

/** The RFC 9728 document's two paths: the bare one and the one with the resource's path (`/mcp`). */
export function protectedResourcePaths(oauth: OAuthConfig): string[] {
  const withPath = new URL(getOAuthProtectedResourceMetadataUrl(new URL(oauth.resource))).pathname;
  const bare = "/.well-known/oauth-protected-resource";
  return withPath === bare ? [bare] : [bare, withPath];
}

/** What the 401 challenge points at: the path-aware document. */
export const resourceMetadataUrl = (oauth: OAuthConfig) => getOAuthProtectedResourceMetadataUrl(new URL(oauth.resource));

/**
 * Protected Resource Metadata (RFC 9728). No `scopes_supported`: the first
 * version has one right (`manage`), which follows from the token itself, and
 * custom scopes broke claude.ai with WorkOS (anthropics/claude-ai-mcp#271).
 */
export function protectedResourceMetadata(oauth: OAuthConfig) {
  return {
    resource: oauth.resource,
    authorization_servers: [oauth.issuer],
    bearer_methods_supported: ["header"],
    resource_name: "Senlo",
  };
}

/** jose failures that mean "this token is no good", as opposed to "the keys could not be fetched". */
const TOKEN_PROBLEMS = new Set([
  "ERR_JWT_EXPIRED",
  "ERR_JWT_CLAIM_VALIDATION_FAILED",
  "ERR_JWT_INVALID",
  "ERR_JWS_INVALID",
  "ERR_JWS_SIGNATURE_VERIFICATION_FAILED",
  "ERR_JWKS_NO_MATCHING_KEY",
  "ERR_JWKS_MULTIPLE_MATCHING_KEYS",
  "ERR_JOSE_ALG_NOT_ALLOWED",
  "ERR_JOSE_NOT_SUPPORTED",
]);

function invalid(error: unknown): string {
  if (error instanceof errors.JWTExpired) return "Token has expired";
  if (error instanceof errors.JWTClaimValidationFailed) return `Token claim "${error.claim}" is not valid here`;
  return "Token is not valid";
}

/**
 * Checks an access token from the authorization server: signature by its
 * JWKS, `iss`, `aud` (this server's URL), `exp`, a `sub`, and that it was
 * issued to a person, not to an AI agent profile (same issuer, different
 * `sub_profile`). Membership, role and the chosen project are Senlo's to
 * check; this check exists so the client gets a 401 it can act on.
 * `keys` replaces the remote JWKS in tests.
 */
export function createJwtVerifier(oauth: OAuthConfig, keys?: JWTVerifyGetKey): OAuthTokenVerifier {
  const getKey = keys ?? createRemoteJWKSet(new URL(jwksUrl(oauth.issuer)));
  return {
    async verifyAccessToken(token: string): Promise<AuthInfo> {
      let payload;
      try {
        ({ payload } = await jwtVerify(token, getKey, {
          issuer: oauth.issuer,
          audience: oauth.resource,
          requiredClaims: ["sub", "exp"],
          clockTolerance: 5,
        }));
      } catch (error) {
        const code = error instanceof errors.JOSEError ? error.code : undefined;
        if (code && TOKEN_PROBLEMS.has(code)) throw new OAuthError(OAuthErrorCode.InvalidToken, invalid(error));
        // The keys did not load (network, timeout, a broken JWKS): not the
        // token's fault, so no 401 that would send the client to refresh.
        throw new OAuthError(OAuthErrorCode.ServerError, "Could not check the token: the authorization server's keys did not load");
      }
      if (payload.sub_profile === "ai_agent") {
        throw new OAuthError(OAuthErrorCode.InvalidToken, "Tokens issued to AI agent profiles are not accepted; connect as a user");
      }
      return {
        token,
        clientId: typeof payload.client_id === "string" ? payload.client_id : "oauth",
        scopes: typeof payload.scope === "string" ? payload.scope.split(" ").filter(Boolean) : [],
        expiresAt: payload.exp,
        // jose has already matched `aud` against this value.
        resource: new URL(oauth.resource),
        extra: {
          kind: OAUTH_TOKEN,
          // Never the token itself: what `onTokenAccepted` may log.
          claims: {
            sub: payload.sub,
            project: payload["urn:senlo:project_id"] ?? null,
            client_id: payload.client_id ?? null,
            sid: payload.sid ?? null,
            iat: payload.iat ?? null,
            exp: payload.exp,
          },
        },
      };
    },
  };
}
