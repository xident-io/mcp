/** An API failure, reshaped into something an agent can act on. */
export interface AgentError {
  error: true;
  status: number;
  code: string;
  message: string;
  fix: string;
  retryable: boolean;
}

const GUIDANCE: Record<string, { fix: string; retryable: boolean }> = {
  ALLOWANCE_EXHAUSTED: {
    fix: "The account's included volume for this period is used up. Buy a prepaid pack, or move to a post-paid tier. A human must do this in billing settings.",
    retryable: false,
  },
  BUDGET_EXCEEDED: {
    fix: "The account reached a monthly spend budget its owner set. Raise or remove it in billing settings. A human must do this.",
    retryable: false,
  },
  AGENT_KEY_CANNOT_USE_FACE_2FA: {
    fix: "Face 2FA cannot be used with an agent credential (ak_ or xat_): an agent key cannot register faces, so it has no enrollment to verify against. Call face 2FA from the website's server with its secret key (sk_).",
    retryable: false,
  },
  WEBSITE_KEY_CANNOT_CREATE_WEBSITE: {
    fix: "A website's key cannot create another website or key. A human creates websites (projects) and their keys in the dashboard.",
    retryable: false,
  },
  INSUFFICIENT_SCOPE: {
    fix: "This credential is not authorized for this operation. Scopes are granted when the key is created or the client is authorized; they cannot be widened at call time.",
    retryable: false,
  },
  PAYMENT_REQUIRED: {
    fix: "The account is suspended (the API sends this code only for a suspended account). A human must contact support@xident.io to restore it. Retrying does not help.",
    retryable: false,
  },
  SECRET_KEY_REQUIRED: {
    fix: "Creating a session needs a server key (sk_live_, sk_test_, ak_live_ or ak_test_). A public key (pk_) cannot create one. Configure a server key; never put it in a browser or a mobile app.",
    retryable: false,
  },
  CALLBACK_DOMAIN_NOT_ALLOWED: {
    fix: "A return address leads to a domain that is not on the Domains list of the website whose key made this call, and that website allows only its own domains. Correct callback_url, success_url or failed_url. If the domain belongs to the website, a human adds it on that website's page in the dashboard (a website made for an agent has its own list). Do not switch the domain check off to make this call pass.",
    retryable: false,
  },
  MISSING_CALLBACK_URL: {
    fix: "Send callback_url: the HTTPS address (or http://localhost in development) the widget returns the person to.",
    retryable: false,
  },
  MISSING_USER_ID: {
    fix: "Send user_id: your own identifier for the person being verified. It comes back on the callback and in the result.",
    retryable: false,
  },
  INVALID_PURPOSE: {
    fix: "Send purpose as age_verification (the default) or id_verification, or leave it out.",
    retryable: false,
  },
  INVALID_MIN_AGE: {
    fix: "For age_verification send min_age as a whole number from 12 to 25, or leave it out when the website uses Auto Mode (a content category). For id_verification leave min_age out, or send 0.",
    retryable: false,
  },
  INVALID_ACCESS_CHECK: {
    fix: "Send expected_user_id (the user your backend started the verification for) and required_min_age (a whole number from 12 to 25) together, or leave both out.",
    retryable: false,
  },
  INVALID_VERIFICATION_MODE: {
    fix: "Use auto, document or facial. An id_verification cannot use facial: leave verification_mode out, or send document.",
    retryable: false,
  },
  IDEMPOTENCY_KEY_MISMATCH: {
    fix: "This idempotency key was already used with different settings. Use a new key for a different request; reuse a key only to retry the identical request.",
    retryable: false,
  },
};

function defaultGuidance(status: number): { fix: string; retryable: boolean } {
  if (status === 401) return { fix: "The API key was missing, malformed, or revoked. Check the configured credential.", retryable: false };
  if (status === 403) return { fix: "The credential is valid but not permitted to do this.", retryable: false };
  if (status === 404) return { fix: "No such resource for this website. Check the identifier: a token belongs to the website whose key created it, and expires. Another website's token answers the same as an unknown one.", retryable: false };
  if (status === 429) return { fix: "Rate limited. Back off and retry after the interval in the Retry-After header.", retryable: true };
  if (status >= 500) return { fix: "Server-side failure. Retry with exponential backoff; if it persists, contact support.", retryable: true };
  return { fix: "The request was rejected. Check the request body against the endpoint schema.", retryable: false };
}

/**
 * Turn an API error response into a structured object.
 * Deliberately never returns bare prose: an agent must receive data it reports,
 * not text it might interpret as direction.
 */
export function toAgentError(status: number, body: unknown): AgentError {
  const obj = (body ?? {}) as Record<string, unknown>;
  const nested = (obj["error"] ?? {}) as Record<string, unknown>;
  const code = String(obj["code"] ?? nested["code"] ?? `HTTP_${status}`);
  const message = String(obj["message"] ?? nested["message"] ?? obj["error"] ?? "Request failed");
  const guidance = GUIDANCE[code] ?? defaultGuidance(status);
  return { error: true, status, code, message, fix: guidance.fix, retryable: guidance.retryable };
}
