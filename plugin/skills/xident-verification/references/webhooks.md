# Xident webhooks

## Envelope

```json
{
  "id": "evt_a1b2c3d4e5f6a7b8c9d0e1f2",
  "type": "session.success",
  "api_version": "2026-08",
  "created": 1785751350,
  "data": { /* identical to the result payload */ }
}
```

`data` is byte-identical to what `GET /verify/v1/result/{token}` returns, so one
parser handles both. The one exception is `website_public_key`: a delivery
first queued before the API added it, and that delivery's retries and resends,
do not carry it. `created` is Unix **seconds**, not an ISO string.

## Event types

| Type | When |
|---|---|
| `session.success` | Verification passed |
| `session.failed` | Verification explicitly failed |
| `session.canceled` | Client requested cancellation (one `l`) |
| `session.expired` | Nobody decided a review in time (`review_not_decided`), or a requested retake was not started (`retake_not_started`). **Not sent** when a person just stops: detect that by polling or by your own timeout. |
| `review.created` | A document waits for the decision of a reviewer (your staff, or Xident's) |
| `review.approved` | The reviewer passed the person. **No `session.success` follows** |
| `review.rejected` | `data.status` is `failed`: the reviewer failed the person, and no `session.failed` follows. `awaiting_retake`: the reviewer asked for new photos, this is not a refusal |

`session.completed` is a deprecated alias for `session.success`, still delivered
to endpoints that subscribed under the pre-2026-07 name. Do not use it for new
subscriptions.

Subscriptions are explicit per type: subscribing to `session.success` does not
enrol you in `session.failed`.

## Acting on an event

`session.success` says the session passed. Before you grant anything from it,
apply the access checks of SKILL.md (Step 3, "Deciding access") to `data`:
`external_user_id` is the user you started the verification for, `verified`
is `true`, `checks.age.gate` is present and at least your own required age
(not `checks.age.passed`, which is false on a Xident ID reuse and an EU wallet
pass; the widget does not offer the wallet path yet, but the result is possible),
`test` is not `true`, and `website_public_key`, when present, is your own
public key (absent never means another website).

## Signature

Header: `X-Xident-Signature: t=<unix-seconds>,v1=<hex>`

Signed string: `<t>.<raw-body>` — HMAC-SHA256 with your webhook secret, hex.

## The rule that breaks most integrations

**Verify against the raw bytes.** Frameworks that hand you a parsed object have
already discarded the original byte order and whitespace. Re-serializing gives
different bytes and a different HMAC.

- Express: `express.raw({ type: "application/json" })` on the webhook route
- FastAPI: `await request.body()`
- Laravel: `$request->getContent()`
- Go: read `r.Body` before decoding
- Rails: `request.raw_post`

## Node

```js
import crypto from "node:crypto";

export function verifyXidentWebhook(rawBody, header, secret, toleranceSeconds = 300) {
  const parts = Object.fromEntries(header.split(",").map((p) => p.split("=")));
  if (!parts.t || !parts.v1) return false;

  const age = Math.floor(Date.now() / 1000) - Number(parts.t);
  if (Math.abs(age) > toleranceSeconds) return false;

  const expected = crypto.createHmac("sha256", secret)
    .update(`${parts.t}.${rawBody}`).digest("hex");

  const a = Buffer.from(expected);
  const b = Buffer.from(parts.v1.toLowerCase());
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

## Python

```python
import hashlib, hmac, time

def verify_xident_webhook(raw_body: bytes, header: str, secret: str, tolerance: int = 300) -> bool:
    parts = dict(p.split("=", 1) for p in header.split(",") if "=" in p)
    t, v1 = parts.get("t"), parts.get("v1")
    if not t or not v1:
        return False
    if abs(int(time.time()) - int(t)) > tolerance:
        return False
    expected = hmac.new(secret.encode(), f"{t}.".encode() + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, v1.lower())
```

## PHP

```php
function verify_xident_webhook(string $rawBody, string $header, string $secret, int $tolerance = 300): bool {
    $parts = [];
    foreach (explode(',', $header) as $p) {
        [$k, $v] = array_pad(explode('=', $p, 2), 2, null);
        $parts[trim($k)] = trim((string) $v);
    }
    if (empty($parts['t']) || empty($parts['v1'])) return false;
    if (abs(time() - (int) $parts['t']) > $tolerance) return false;
    $expected = hash_hmac('sha256', $parts['t'] . '.' . $rawBody, $secret);
    return hash_equals($expected, strtolower($parts['v1']));
}
```

## Responding

Return `2xx` quickly. Do the work asynchronously. A non-2xx is retried with
backoff, so handlers must be idempotent — key on the event `id` (also in the
`X-Xident-Delivery` header). Do not key on `data.token`: `review.created` and
the later `review.approved` carry the same token, and you would skip the
decision as a repeat.

A person can have more than one session, for example after opening the same link
in two tabs. A yes for any session counts. An expired or canceled session, or a
request for new photos, never takes access away. A fail takes access away only
when it is about the newest session (`created_at`) and came after the yes
(`completed_at`).

A yes is `session.success` or `review.approved`. A fail is `session.failed`, or
`review.rejected` with the status `failed`. Events can arrive in another order,
because a failed delivery is sent again for about a day. So keep both times of
each session and compare them, not the order in which the events arrive.

## Replay protection

Reject signatures outside the tolerance window (300s is typical) and record the
event `id`s you have already processed.
