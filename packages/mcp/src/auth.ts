import type { RuntimeConfig } from "./config.js";
import { SUPPORTED_SCOPES } from "./prm.js";
import { RUNTIME_TOOLS } from "./tools.js";

/** What a presented bearer token turned out to be. */
export type AuthResult =
  | { ok: true; scopes: string[]; unrestricted: boolean }
  | { ok: false; status: 401 | 403; error: string; description: string };

/**
 * Resolve a bearer token's capabilities by asking the API.
 *
 * The resource server deliberately does NOT validate tokens itself. It holds no
 * signing key and no database; the API is the single authority on whether a
 * credential is live and what it may do. Duplicating that logic here would
 * create a second place for revocation to be missed.
 */
export async function resolveToken(
  cfg: RuntimeConfig,
  bearer: string,
  fetchImpl: typeof fetch = fetch,
): Promise<AuthResult> {
  let res: Response;
  try {
    res = await fetchImpl(`${cfg.apiBaseUrl}/verify/v1/token-info`, {
      headers: { Authorization: `Bearer ${bearer}`, Accept: "application/json" },
    });
  } catch {
    return { ok: false, status: 401, error: "server_error", description: "could not reach the authorization API" };
  }

  if (res.status === 401) {
    return { ok: false, status: 401, error: "invalid_token", description: "the access token is invalid, expired, or revoked" };
  }
  if (!res.ok) {
    return { ok: false, status: 403, error: "insufficient_scope", description: "this credential cannot be used here" };
  }

  const body = (await res.json()) as { data?: { scopes?: string[]; unrestricted?: boolean } };
  const scopes = body.data?.scopes ?? [];
  const unrestricted = body.data?.unrestricted ?? false;
  return { ok: true, scopes, unrestricted };
}

/** Extract a bearer token from an Authorization header. */
export function bearerFrom(header: string | null | undefined): string | null {
  if (!header) return null;
  const [scheme, ...rest] = header.split(" ");
  if (!scheme || scheme.toLowerCase() !== "bearer") return null;
  const token = rest.join(" ").trim();
  return token.length > 0 ? token : null;
}

/**
 * The scopes to build a tool list from.
 *
 * An unrestricted credential (a plain sk_) gets the scope of every runtime
 * tool, matching what the API would actually permit, face 2FA and the
 * blacklist list included. Returning an empty list for it would hide tools
 * the caller is entitled to use.
 *
 * A scoped credential (ak_, xat_) gets only the scopes it holds that this
 * server still offers (SUPPORTED_SCOPES). An older agent key that holds
 * `2fa:verify` or `blacklist:read` therefore no longer sees the face 2FA tool
 * or the blacklist tool, which the API would refuse for it (api #186: verify
 * answers 403 AGENT_KEY_CANNOT_USE_FACE_2FA, the blacklist list 403
 * AGENT_KEY_FORBIDDEN).
 */
export function effectiveScopes(result: Extract<AuthResult, { ok: true }>): string[] {
  if (result.unrestricted) return [...new Set(RUNTIME_TOOLS.map((t) => t.scope))];
  const offered: readonly string[] = SUPPORTED_SCOPES;
  return result.scopes.filter((s) => offered.includes(s));
}
