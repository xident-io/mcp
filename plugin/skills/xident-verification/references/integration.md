# Xident integration reference

## Base URLs

| Environment | Base URL |
|---|---|
| Production | `https://api.xident.io` |
| Widget | `https://verify.xident.io` |

Sandbox is not a separate host — it is selected by using a `_test_` key.

## POST /verify/v1/init

Creates a verification session.

**Auth:** `Authorization: Bearer sk_...` (a server key: `sk_live_`, `sk_test_`,
`ak_live_` or `ak_test_`). A public key (`pk_`) gets 403 `SECRET_KEY_REQUIRED`.

| Field | Type | Notes |
|---|---|---|
| `callback_url` | string | **Required.** Where the widget returns the user |
| `user_id` | string | **Required.** Your own identifier for the person being verified. It comes back on the callback and in the result |
| `min_age` | int | **Required for `age_verification` unless the website uses Auto Mode (a content category).** A whole number from 12 to 25, stored exactly: an ID document is checked at that age, and the camera check starts from the next of 12, 15, 18, 21 or 25 at or above it (19 is checked at 19 on a document and from 21 on the camera); the strictness setting and country rules can make the camera check use an older model age. In Auto Mode you may leave it out: the session uses the highest of three ages, the visitor's country rule, the website's own saved minimum age and a value you send, so a value you send can only raise it. Xident recommends Auto Mode without `min_age`. `id_verification` takes none: leave it out or send 0 |
| `purpose` | string | `age_verification` (default) or `id_verification` (a document and a face match, no age threshold) |
| `verification_mode` | string | `auto` (default), `document` (forces ID + face match), `facial` (on-device only, never a document). `facial` cannot be combined with `id_verification` |
| `success_url` / `failed_url` | string | Outcome-specific returns |
| `locale` | string | Language of the verification page: `en`, `es`, `fr`, `de`, `pt`, `pt-BR` or `ar`. Leave it out, or send `auto`, and the visitor's browser decides; an unsupported code does the same. Do not send one fixed language for everybody unless your site has only that one |
| `theme` | string | `light`, `dark` or `system` (default: the page follows the visitor's device) |
| `orientation` | string | `auto` (default), `portrait` or `landscape`. A phone that is held the other way shows one line that asks to turn it; it never blocks the check |
| `metadata` | string | Opaque string echoed back |
| `liveness_difficulty` | string | `easy` (default), `medium` or `hard` |

`verification_mode` composes with `min_age` rather than replacing it.

Every setting of the session comes from this call. The widget cannot change
them, so they must be decided on your server. `locale`, `theme` and
`orientation` are the exception: they change only how the page looks, and the
visitor can pick another language there.

**Refusals:** 400 `MISSING_USER_ID`, 400 `INVALID_MIN_AGE`, 400
`INVALID_VERIFICATION_MODE`, 400 `INVALID_LIVENESS_DIFFICULTY`, 403
`SECRET_KEY_REQUIRED`, 403 `CALLBACK_DOMAIN_NOT_ALLOWED` when the website
allows only its own domains and a return address leads elsewhere, and 422
`IDEMPOTENCY_KEY_MISMATCH` when an `Idempotency-Key` is reused with a
different body.

**Response 201:** `{ "success": true, "data": { "token", "verify_url" }, "meta": {} }`

Always send `Idempotency-Key`.

## GET /verify/v1/result/{token}

**Auth:** secret key required. A public key is rejected — this endpoint returns
tenant-only detail.

Returns the frozen v1 result inside `data`. The shape is additive-only: new
optional fields may appear, existing fields never change meaning. Write your
parser to ignore unknown fields.

Grant access only after the checks in SKILL.md (Step 3, "Deciding access"):
`verified`, `external_user_id` equal to your own user, `checks.age.gate`
present and at least your own required age (an `id_verification` result has
no gate), `test` not `true`, and `website_public_key` equal to your own
public key (`pk_live_...`/`pk_test_...`, or `akp_...` for an agent OAuth
session). Do not require `checks.age.passed`: it is
false on a Xident ID reuse and an EU wallet pass (the widget does not offer
the wallet path yet, but the result is possible).

## GET /verify/v1/status/{token}

The **subject-facing** view — less detail, masked failure reason. This is what
the widget uses. Do not use it for your own authorization decisions; use
`/result/{token}`.

## Polling

Prefer webhooks. Poll only as a fallback.

Poll `/result/{token}` with backoff. Terminal statuses: `success`, `failed`,
`expired`, `canceled`. Everything else may still change.

## The callback while a review is open

A person who goes back to the site while staff check the document comes with
`status=canceled` and `xident_review=pending`. The `token` can be missing then,
so look at `xident_review` before you treat a missing `token` as canceled. Go by
it only when your own records say that this person started a check: anyone can
write it into an address. With a token, read `/result/{token}` on every callback
value. On `pending_tenant_review`: show "under review", start no new
verification for that user (it is billed again), do not delete the session's
files, and wait for `review.approved`, `review.rejected` or `session.expired`.
Ignore callback parameters you do not know.

`review.rejected` with `data.status` `awaiting_retake` asks for new photos. It
is not a refusal: start a new verification for that user (billed). The new
session has a new token.

## Mobile

Open `verify_url` in a webview or browser and catch the callback. The secret key
stays on your backend; the app never holds it and never calls init or result.

## Errors

Errors use the same envelope:

```json
{ "success": false, "error": { "code": "ALLOWANCE_EXHAUSTED", "message": "..." }, "meta": {} }
```

Read `error.code`, not the message text.
