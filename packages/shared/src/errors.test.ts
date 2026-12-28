import { describe, expect, it } from "vitest";
import { toAgentError } from "./errors.js";
import { explainReason, knownReasons } from "./reasons.js";

describe("toAgentError", () => {
  it("gives billing-specific guidance for an exhausted allowance", () => {
    const e = toAgentError(402, { code: "ALLOWANCE_EXHAUSTED", message: "out of allowance" });
    expect(e.code).toBe("ALLOWANCE_EXHAUSTED");
    expect(e.retryable).toBe(false);
    expect(e.fix).toContain("prepaid pack");
  });

  it("distinguishes a budget stop from an allowance stop, because the remedies differ", () => {
    expect(toAgentError(402, { code: "BUDGET_EXCEEDED" }).fix)
      .not.toEqual(toAgentError(402, { code: "ALLOWANCE_EXHAUSTED" }).fix);
  });

  it("names both remedies for a return address outside the website's own domains", () => {
    const e = toAgentError(403, { error: { code: "CALLBACK_DOMAIN_NOT_ALLOWED", message: "x" } });
    expect(e.code).toBe("CALLBACK_DOMAIN_NOT_ALLOWED");
    expect(e.retryable).toBe(false);
    // The whole text: a softer version ("add it yourself", "switch the check
    // off") would send visitors and their result tokens to any address.
    expect(e.fix).toBe(
      "A return address leads to a domain that is not on the Domains list of the website whose key made this call, and that website allows only its own domains. Correct callback_url, success_url or failed_url. If the domain belongs to the website, a human adds it on that website's page in the dashboard (a website made for an agent has its own list). Do not switch the domain check off to make this call pass.",
    );
  });

  it("marks 429 and 5xx retryable, and 4xx not", () => {
    expect(toAgentError(429, {}).retryable).toBe(true);
    expect(toAgentError(503, {}).retryable).toBe(true);
    expect(toAgentError(400, {}).retryable).toBe(false);
  });

  it("gives a suspended account (402 PAYMENT_REQUIRED, api middleware/billing.go) the support remedy", () => {
    const e = toAgentError(402, { error: { code: "PAYMENT_REQUIRED", message: "Your account is suspended." } });
    expect(e.code).toBe("PAYMENT_REQUIRED");
    expect(e.retryable).toBe(false);
    expect(e.fix).toBe(
      "The account is suspended (the API sends this code only for a suspended account). A human must contact support@xident.io to restore it. Retrying does not help.",
    );
  });

  // api #186: each website reaches only its own data.
  it("guides the two per-website 403 codes, and says a 404 is per website", () => {
    const agent = toAgentError(403, { error: { code: "AGENT_KEY_CANNOT_USE_FACE_2FA", message: "x" } });
    expect(agent.fix).toContain("secret key (sk_)");
    expect(agent.retryable).toBe(false);
    const site = toAgentError(403, { error: { code: "WEBSITE_KEY_CANNOT_CREATE_WEBSITE", message: "x" } });
    expect(site.fix).toContain("dashboard");
    expect(site.retryable).toBe(false);
    const missing = toAgentError(404, {});
    expect(missing.fix).toContain("for this website");
    expect(missing.fix).not.toContain("single-tenant");
  });

  it("reads a nested error object", () => {
    expect(toAgentError(403, { error: { code: "INSUFFICIENT_SCOPE", message: "nope" } }).code)
      .toBe("INSUFFICIENT_SCOPE");
  });

  it("survives a null body", () => {
    expect(toAgentError(500, null).code).toBe("HTTP_500");
  });

  it("tells an agent with a public key that init needs a server key", () => {
    // From the release of api PR #44, POST /verify/v1/init refuses pk_ keys.
    const e = toAgentError(403, { error: { code: "SECRET_KEY_REQUIRED", message: "secret key required" } });
    expect(e.fix).toContain("server key");
    expect(e.retryable).toBe(false);
  });

  it("tells an agent that a missing min_age is fine only in Auto Mode, with no rounding", () => {
    const e = toAgentError(400, { error: { code: "INVALID_MIN_AGE", message: "x" } });
    expect(e.fix).toContain("Auto Mode");
    expect(e.fix).toContain("12 to 25");
    expect(e.fix).not.toMatch(/round/);
  });

  it("tells an agent not to reuse an idempotency key for other settings", () => {
    const e = toAgentError(422, { error: { code: "IDEMPOTENCY_KEY_MISMATCH" } });
    expect(e.fix).toContain("new key");
    expect(e.retryable).toBe(false);
  });
});

describe("explainReason", () => {
  it("explains every reason the API can emit", () => {
    for (const r of knownReasons()) {
      const e = explainReason(r);
      expect(e.meaning.length).toBeGreaterThan(0);
      expect(e.fix.length).toBeGreaterThan(0);
    }
  });

  it("marks a correct refusal as not retryable, so an agent does not loop on it", () => {
    expect(explainReason("age_below_threshold").retryable).toBe(false);
    expect(explainReason("blacklist_match").retryable).toBe(false);
    expect(explainReason("tenant_rejected_final").retryable).toBe(false);
  });

  // Tobacco in the UK goes by the date of birth since December 2026, so the
  // refused person can be an adult. The same facts as in the skill's errors.md.
  it("says that age_below_threshold can also be a date of birth that a law refuses", () => {
    const e = explainReason("age_below_threshold");
    expect(e.meaning).toBe(
      "The subject's verified age is below the gate configured for this API key, or a law refuses the subject because of the date of birth: tobacco in the UK, for everybody born on or after 1 January 2009. That person can be 18 or older.",
    );
    expect(e.fix).toBe(
      'This is a correct refusal, not an error. Do not retry and do not attempt to override it. Do not write "you are under 18": the person can be an adult.',
    );
    expect(e.actor).toBe("nobody");
  });

  // api #186 AC9: a fail-closed stop on Xident's side, not a verdict.
  it("explains blacklist_scope_error as Xident's side, retryable, never a match", () => {
    const e = explainReason("blacklist_scope_error");
    expect(e.retryable).toBe(true);
    expect(e.fix).toContain("support@xident.io");
    expect(e.meaning).not.toContain("matched");
  });

  // api #70 and #120 (plans/ocr-worker-cost-and-final-write.md): a document
  // check that ended without a decision, not a verdict on the subject. The OCR
  // worker writes it for every final failure but three refusals, so the cause
  // is a fault on Xident's side OR an upload it could not use or find
  // (image_unreadable, missing_document): the text must name both.
  it("explains processing_failed as Xident's side or an unusable upload, retryable, not billed", () => {
    const e = explainReason("processing_failed");
    expect(e.retryable).toBe(true);
    expect(e.actor).toBe("integrator");
    expect(e.meaning).toContain("not billed");
    expect(e.meaning).toContain("Xident's side");
    expect(e.meaning).toContain("not a decodable JPEG or PNG");
    expect(e.meaning).toContain("could no longer find in storage");
    expect(e.fix).toContain("fresh capture through the widget");
    expect(e.fix).toContain("send a real JPEG or PNG");
    expect(e.fix).toContain("support@xident.io");
    expect(e.meaning).not.toContain("not in the local table");
  });

  it("marks capture problems retryable by the end user", () => {
    expect(explainReason("liveness_failed")).toMatchObject({ retryable: true, actor: "end_user" });
    expect(explainReason("review_not_decided").retryable).toBe(true);
    expect(explainReason("retake_not_started").retryable).toBe(true);
    expect(explainReason("files_erased").retryable).toBe(true);
  });

  it("degrades honestly on an unknown code rather than inventing a meaning", () => {
    const e = explainReason("something_new_from_the_server");
    expect(e.retryable).toBe(false);
    expect(e.meaning).toContain("not in the local table");
  });
});
