# @xident/mcp — Xident runtime MCP server

For **production AI agents** that verify real people. For building an
integration, use [`@xident/mcp-dev`](../mcp-dev) instead.

## What it is

An OAuth 2.1 **resource server**. A tenant authorises an MCP client through
Xident's consent screen; the client then calls this server with the resulting
bearer token.

This process holds **no tenant credential of its own** — it forwards the
caller's token. Compromising it yields nothing that outlives the tokens
currently in flight.

## Tools

| Tool | Scope |
|---|---|
| `xident_get_verification_result` | `verification:read` |
| `xident_start_verification` | `verification:write` |
| `xident_verify_face_2fa` | a website's secret key (`sk_`) only: an agent credential gets `403 AGENT_KEY_CANNOT_USE_FACE_2FA` |
| `xident_list_blacklist` | a website's secret key (`sk_`) only: an agent credential gets `403 AGENT_KEY_FORBIDDEN` |

Tools a token's scopes do not cover are **not advertised**, so an agent never
sees a tool it cannot use.

### Reading a result and deciding access

`xident_get_verification_result` returns Xident's verdict verbatim. `verified`
alone is not a grant: pass `expected_user_id` (the user your backend started
the verification for) and `required_min_age` (your own setting, 12 to 25) and
the tool adds `access` with `proves_age` (verified, not a test-key verdict,
`checks.age.gate` present and at least `required_min_age`; `checks.age.passed`
is not read, because it is false on a Xident ID reuse and an EU wallet pass;
the widget does not offer the wallet path yet, but the result is possible),
`same_user` (`external_user_id` matches), `test` and `granted`. This server has
no opt-in for test-key verdicts: they never grant.

`checks.age.gate` is the session's `min_age` as stored, whatever completed the
session. A session started at 19 reports 19, also when the camera checked it
with the 21 model, so a backend that requires 21 refuses it.

### Starting a verification

`xident_start_verification` needs `callback_url`, `user_id` (your own
identifier for the person being verified) and `idempotency_key`. For
`age_verification` (the default) it also needs `min_age`, a whole number from
12 to 25, unless the website uses Auto Mode (a content category). Xident stores
`min_age` exactly: an ID document is checked at that age, and the camera check
starts from the next of 12, 15, 18, 21 or 25 at or above it; the strictness setting and
country rules can make it use an older model age. So 19 is checked
at 19 on a document and from 21 on the camera. In Auto Mode you may leave
`min_age` out: the session then uses the highest of three ages: the visitor's country rule,
the website's own saved minimum age, and a `min_age` you send, so a `min_age`
you send can only raise it. Xident recommends Auto Mode without
`min_age`. An `id_verification` takes no `min_age` (leave it out or send 0) and
cannot use `verification_mode: facial`. The tool refuses these mistakes before
calling the API, with the same error code the API would send
(`MISSING_CALLBACK_URL`, `MISSING_USER_ID`, `INVALID_PURPOSE`,
`INVALID_MIN_AGE` for a `min_age` outside 12 to 25,
`INVALID_VERIFICATION_MODE`). A missing `min_age` is left to the API, because
only the API knows whether the website is in Auto Mode: without Auto Mode it
answers `INVALID_MIN_AGE`. The input schema gives these
fields their types only, so the tool, not the MCP schema check, answers a
mistake, and the agent gets the API's code.

## What it cannot do, by design

No tool deletes a 2FA enrollment, writes to the fraud blacklist, or changes
billing. Those operations have no scope in the vocabulary, and the API refuses
them for agent credentials regardless of what this server offers. Both halves
are enforced by tests.

## Endpoints

| Path | Purpose |
|---|---|
| `/.well-known/oauth-protected-resource` | RFC 9728 discovery |
| `/mcp` | The MCP endpoint (bearer required) |
| `/healthz` | Liveness |

## Self-hosting

```bash
docker run -p 8080:8080 \
  -e XIDENT_MCP_RESOURCE_URL=https://mcp.yourdomain.com \
  -e XIDENT_API_BASE_URL=https://api.xident.io \
  -e XIDENT_ISSUER=https://api.xident.io/agent \
  ghcr.io/xident-io/mcp
```

`XIDENT_MCP_RESOURCE_URL` must be the URL clients actually reach, because access
tokens are bound to it (RFC 8707) and a mismatch rejects every request.

## Stability

Tool names, scopes, and input schemas are **additive-only**, pinned by a golden
test. A rename or a scope change fails the build.

One planned exception: from the API release that makes every session setting
server-only (xident-io/api#44), `xident_start_verification` follows the API's
init rules: `user_id` is required and `min_age` is 12 to 25 (or left out in Auto Mode). The API refuses the
old inputs from that release, so keeping them would only move the error to the
API call. The settings fields of the schema carry their types only (no required
list, bounds or enums): the tool checks the rules itself and answers with the
API's error codes.

## Licence

MIT
