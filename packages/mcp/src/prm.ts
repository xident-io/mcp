import type { RuntimeConfig } from "./config.js";

/**
 * OAuth 2.0 Protected Resource Metadata (RFC 9728).
 *
 * MCP 2025-11-25 requires a remote server to publish this: it is how a client
 * that knows only the server URL discovers WHICH authorization server to talk
 * to. Without it there is no way for Claude or ChatGPT to start a consent flow
 * against us at all.
 */
export interface ProtectedResourceMetadata {
  resource: string;
  authorization_servers: string[];
  scopes_supported: string[];
  bearer_methods_supported: string[];
  resource_documentation: string;
}

/**
 * The scopes this server offers to agents. `2fa:verify` and `blacklist:read`
 * are not offered (api #186): the API refuses both tools' calls to an agent
 * credential (ak_, xat_), with or without the scope.
 *
 * Face 2FA, for an agent credential: POST /2fa/verify and
 * GET /2fa/users/{user_id} answer 403 AGENT_KEY_CANNOT_USE_FACE_2FA (an agent
 * key cannot register faces, so its zone never holds an enrollment);
 * POST /2fa/register and DELETE /2fa/users/{user_id} answer 403
 * AGENT_KEY_FORBIDDEN; GET /2fa/status/{id} has no agent check, and answers
 * 404 because an agent can no longer create a challenge (one it created before
 * this rule stays readable until the API deletes it after 30 days).
 *
 * Blacklist, for an agent credential: GET /blacklist answers 403
 * AGENT_KEY_FORBIDDEN, like the add and remove calls.
 *
 * Both tools stay for unrestricted credentials (a plain secret key), see
 * effectiveScopes.
 */
export const SUPPORTED_SCOPES = [
  "verification:read",
  "verification:write",
] as const;

export function protectedResourceMetadata(cfg: RuntimeConfig): ProtectedResourceMetadata {
  return {
    resource: cfg.resourceUrl,
    authorization_servers: [cfg.issuer],
    scopes_supported: [...SUPPORTED_SCOPES],
    bearer_methods_supported: ["header"],
    resource_documentation: "https://docs.xident.io/agents",
  };
}

/**
 * The WWW-Authenticate challenge returned with a 401.
 *
 * The `resource_metadata` parameter is the discovery pointer — a client that
 * gets a bare 401 has nowhere to go, whereas this tells it exactly where to
 * look. Including the required scope in an insufficient-scope response lets the
 * client ask for the right thing on the next attempt instead of guessing.
 */
export function challengeHeader(cfg: RuntimeConfig, opts: { error?: string; description?: string; scope?: string } = {}): string {
  const parts = [`Bearer resource_metadata="${cfg.resourceUrl}/.well-known/oauth-protected-resource"`];
  if (opts.error) parts.push(`error="${opts.error}"`);
  if (opts.description) parts.push(`error_description="${opts.description}"`);
  if (opts.scope) parts.push(`scope="${opts.scope}"`);
  return parts.join(", ");
}
