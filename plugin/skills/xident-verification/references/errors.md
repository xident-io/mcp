# Xident failure reasons and errors

## Verification reasons

Present as `reason` in the result and in the webhook. The `status` is `failed`,
or `retaken` when a new try replaced the failed one, unless the row names another
status: some reasons explain a success. A session can also have no reason, for
example a `success`.

| Reason | Meaning | Who acts | Retry? |
|---|---|---|---|
| `age_below_threshold` | Verified age is under the configured gate, or a law refuses the person because of the date of birth: tobacco in the UK, for everybody born on or after 1 January 2009. That person can be 18 or older, so do not write "you are under 18" | nobody | **No** — a correct refusal |
| `blacklist_match` | Face matched your website's fraud blacklist | nobody | **No** — a deliberate refusal |
| `liveness_failed` | The liveness challenge did not pass. It is billed, and another try can be billed too. | end user | Yes: only when the person asks, in even lighting, following the arrows |
| `face_mismatch` | Selfie did not match the document. It is billed, and another try can be billed too. | end user | Yes: only when the person asks, retake both; persistent failure warrants manual review |
| `docverify_reject` | The document check did not accept the document. The result does not say which part of the check refused it. It is billed, and another try can be billed too. | end user | Yes: once, and only when the person asks, with the original document, valid, complete in the frame, sharp and with no glare. Refused again is a refusal. Do not tell the person that the document is false |
| `face_not_detected` | No face was found in the selfie or in the photo on the document, so the two could not be compared | end user | Yes: retake both, with the whole face in the selfie, in even lighting, and the document photo sharp |
| `selfie_required` | The document arrived without a selfie, and this verification needs one to compare the two faces | integrator | Yes: start a new verification. The widget always takes the selfie. If you upload the files yourself, send the selfie too |
| `dob_unreadable` | Document read, date of birth not extractable | end user | Yes — retake at higher resolution, data page flat, or use a document that shows the full date of birth |
| `blacklist_scope_error` | A check on Xident's side could not run safely, so the verification was stopped instead of passing. It is not billed. | Xident | Yes — start a new verification; contact support@xident.io if it repeats |
| `processing_failed` | The document check ended without a decision, so the session failed. It is not billed. The cause is either an error or a crash on Xident's side, or an uploaded photo the check could not use (not a decodable JPEG or PNG, a broken file, or one the document reader refused) or could no longer find in storage | integrator | Yes: start a retake with a fresh capture through the widget, or a new verification. If you upload the files yourself, send a real JPEG or PNG. Contact support@xident.io if it repeats with good images |
| `tenant_approved_review` | Status `success`: a reviewer passed the person. Not a failure | nobody | **No**. Read `verified`, then apply the usual access checks |
| `tenant_rejected_final` | A reviewer failed the person. Other open tries from the same link end with this reason too, as `failed` or `canceled` | nobody | **No**. This is the decision of a person, not an error. Do not retry automatically |
| `review_not_decided` | Status `expired`: nobody decided the review before the photos were deleted | integrator | Yes — start a new verification |
| `retake_not_started` | Status `expired`: a reviewer asked for new photos and nobody took them in time | end user | Yes — start a new verification |
| `files_erased` | The photos of the session were deleted by a call of your own server before the document check was decided | integrator | Yes — start a new verification, and do not delete files while a review is open |
| `manual_review_enqueue_failed` | A reviewer had to decide, but the check could not be handed to one because of a fault on Xident's side. It is not billed. | integrator | Yes: start a new verification. Contact support@xident.io if it repeats |
| `data_match_unavailable` | You asked for a comparison with your own data (`expected`), but that data was not available when the document was read | integrator | Yes: start a new verification and send `expected` again. Contact support@xident.io if it repeats |
| `min_age_invalid` | The age verification had no usable minimum age, so it failed instead of passing without one | integrator | Yes: start a new verification with `min_age` from 12 to 25, or use Auto Mode and leave it out |
| `document_required` | The rule of the visitor's country asks everybody for an ID document, and this verification cannot check one: it was started with `verification_mode` `facial`, or the plan has no document check. Nothing was checked, and it is not billed. | integrator | **No**. Do not retry the same verification: it ends the same way. To accept visitors from that country, use `verification_mode` `auto` or `document`, on a plan with a document check |
| `client_unspecified` | The session ended without an exact reason. With the status `failed` it can be a camera check that did not pass, the age check or the head turn. The result does not say so. With the status `canceled`, the page or your server ended it before a decision | end user | **No**. Treat `failed` as a refusal and start no new verification by yourself: only the person can ask for one. Do not write that the person is too young, because that is not known |
| `superseded` | Status `canceled`: another session of the same person counts now. No webhook is sent for this one, and it is not billed. | nobody | **No**: go by the other session. If that one waits for a reviewer, wait for the decision |
| `all_methods_verified` | Status `success`: every check that the session asked for passed, without an ID document. Not a failure | nobody | **No**. Read `verified`, then apply the usual access checks |
| `xident_id_reused` | Status `success`: the person signed in with a Xident ID that already holds a checked document. Not a failure | nobody | **No**. Read `verified`, then apply the usual access checks |
| `test_mode` | A session of a test key. Nobody was checked: the status is `success`, or `failed` when the `user_id` ends in `+fail`. | integrator | **No**: nothing to retry. Never give access in production because of a test result. Use a live key for a real check |
| `verification_failed` | The general reason that the person's page gets. `GET /verify/v1/status/{token}` sends it in place of some exact reasons | integrator | **No**. Read the exact reason on your server: `GET /verify/v1/result/{token}` with your secret key, or the webhook. Do not show that one to the person |

**Yes means that another try of the person can help.** It is never a reason to
start new verifications by yourself, one after the other.

**Never loop on `age_below_threshold` or `blacklist_match`.** They are the
product working. Retrying wastes money and, on the blacklist path, looks like an
attempt to evade a fraud control.

Is the reason not in this table? Then its meaning is not known here, so do not
guess it. Go by `status` and `verified`, do not retry automatically, and check the
changelog.

## HTTP errors

| Status | Code | Meaning | Remedy |
|---|---|---|---|
| 400 | `MISSING_USER_ID` | init sent no `user_id` | Send your own identifier for the person |
| 400 | `INVALID_MIN_AGE` | `min_age` outside 12 to 25, a non-zero value on an `id_verification`, or no `min_age` on a website that is not in Auto Mode | Send 12 to 25 for `age_verification`, or use Auto Mode and leave it out; leave it out (or send 0) for `id_verification` |
| 400 | `INVALID_VERIFICATION_MODE` | Unknown mode, or `facial` with `id_verification` | Use `auto` or `document` for an ID verification |
| 400 | `NO_RULE` | Not from init: from the same session call as `MIN_AGE_REQUIRED`. The website has neither a content category nor a rule. It is sent before the token is read, so every token gets it, with or without `min_age`. No session is created, and the widget shows the code with no retry | Set a content category (Auto Mode) or a rule for the website again in the dashboard. Retrying does not help until then |
| 401 | — | Missing, malformed, or revoked key | Check the credential |
| 403 | `CALLBACK_DOMAIN_NOT_ALLOWED` | `callback_url`, `success_url` or `failed_url` leads to a domain that is not on the Domains list of the website whose key made the call, and that website allows only its own domains | Correct the address. If the domain is the website's own, a human adds it on that website's page in the dashboard. Do not switch the domain check off to make the call pass |
| 403 | `SECRET_KEY_REQUIRED` | init called with a public key (`pk_`) | Call init from your server with a server key (`sk_` or `ak_`) |
| 403 | `INSUFFICIENT_SCOPE` | Credential not authorized for this call | Scopes are fixed at issue time; use a key that has it |
| 403 | `AGENT_KEY_CANNOT_USE_FACE_2FA` | `POST /verify/v1/2fa/verify` or `GET /verify/v1/2fa/users/{user_id}` called with an agent credential (`ak_`, `xat_`). An agent key cannot register faces, so it has no enrollment | Call face 2FA from your server with the website's secret key (`sk_`) |
| 403 | `AGENT_KEY_FORBIDDEN` | An agent credential (`ak_`, `xat_`) called an operation no agent may do: face 2FA register or delete, any blacklist call (list, add or remove), any `/verify/v1/tokens` call (create, list, read or delete), or `DELETE /verify/v1/sessions/{id}/files` | Use the website's secret key (`sk_`), held by your own server. No scope grants these. A new website is created in the dashboard, not with a key |
| 403 | `WEBSITE_KEY_CANNOT_CREATE_WEBSITE` | `POST /verify/v1/tokens` called with a website key. A website key cannot create another website | Create websites (projects) in the dashboard |
| 402 | `ALLOWANCE_EXHAUSTED` | Included volume used up | Change the plan, or contact support@xident.io — a human, in billing settings |
| 402 | `BUDGET_EXCEEDED` | Account hit a self-imposed spend budget | Raise or remove it in billing settings |
| 402 | `PAYMENT_REQUIRED` | Account suspended. The API sends this code only for a suspended account | A human contacts support@xident.io to restore the account. Retrying does not help |
| 404 | — | No such token for this website | A token belongs to the website (project) whose key created it, and expires. Another website's token answers the same as an unknown one |
| 404 | `PROJECT_NOT_FOUND` | `POST /verify/v1/blacklist/session` for a session whose website (project) is deactivated, deleted or expired. Nothing was added | Retrying does not help. That website has no blacklist to add to any more |
| 409 | `MIN_AGE_REQUIRED` | Not from init: from the call that creates the session from the init token (`GET /verify/v1/requirements/check`, which the widget makes, or `GET /verify/v1/requirements` with a server key). An age verification token was made without `min_age` while the website was in Auto Mode, and the website lost its content category during the token's 10 minutes but still has a manual rule. No session is created. The widget shows the code to the person and offers no retry; its "Return to site" button sends them to your `callback_url` with `status=canceled` and no `token`, so your backend sees that callback or nothing | On a callback with `status=canceled`, no `token` and no `xident_review`, create a new init token with `min_age` (12 to 25) and send the person to its `verify_url`. Retrying the same token does not help while the website has no content category |
| 409 | `REVIEW_PENDING` | Not from init: from the same session call as `MIN_AGE_REQUIRED`, and from `POST /verify/v1/sessions/{token}/retake` of another try of the link. A person is checking a document from this link. No session is created, and the check goes on. The widget says so; its "Return to site" button sends the person to your `callback_url` with `status=canceled`, `xident_review=pending` and no `token` | When your own records say that this person started a check, show "we are checking your document" and wait for `review.approved`, `review.rejected` or `session.expired`. After a request for new photos the link works again |
| 422 | `IDEMPOTENCY_KEY_MISMATCH` | An `Idempotency-Key` reused with a different body | Use a new key for a different request |
| 429 | — | Rate limited | Back off; honour `Retry-After` |
| 5xx | — | Server-side | Retry with exponential backoff |

`ALLOWANCE_EXHAUSTED` and `BUDGET_EXCEEDED` are distinct on purpose — the
remedies differ. Neither can be resolved by retrying, and neither can be
resolved by an automated caller. Surface them to a human.
