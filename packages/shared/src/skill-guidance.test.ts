import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/**
 * The plugin skill is what an agent reads before it writes an integration, so
 * a wrong access rule there is copied into tenants' backends. Astra round 2
 * found it teaching "Gate access on verified". These checks keep the rule the
 * same as provesAge in result.ts and in every SDK.
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const skillDir = join(root, "plugin", "skills", "xident-verification");
const skill = readFileSync(join(skillDir, "SKILL.md"), "utf8");
const webhooks = readFileSync(join(skillDir, "references", "webhooks.md"), "utf8");
const integration = readFileSync(join(skillDir, "references", "integration.md"), "utf8");
const errors = readFileSync(join(skillDir, "references", "errors.md"), "utf8");

describe("plugin skill access rule", () => {
  it("no longer grants on verified alone", () => {
    expect(skill).not.toMatch(/Gate access on \*\*`verified`\*\*/);
  });

  it("teaches ownership, the age gate, ID results and test verdicts", () => {
    for (const phrase of ["external_user_id", "checks.age.gate", "id_verification", "`test` is not `true`"]) {
      expect(skill, phrase).toContain(phrase);
    }
  });

  it("names the three successes whose checks.age.passed is false, and never requires it in code", () => {
    // The bullets themselves, not the bare values: "eu_wallet" also appears in
    // the example JSON, so a keyword check would pass with a bullet deleted.
    for (const bullet of [
      '- **Xident ID reuse** (`verification_type: "xident_id"`)',
      '- **EU wallet** (`verification_type: "eu_wallet"`)',
      "- **Test mode** (`test: true`)",
    ]) {
      expect(skill, bullet).toContain(bullet);
    }
    expect(skill).not.toMatch(/age\??\.passed\s*===\s*true/);
  });

  it("repeats the rule where results and webhooks are described", () => {
    for (const text of [webhooks, integration]) {
      expect(text).toContain("external_user_id");
      expect(text).toContain("checks.age.gate");
    }
  });
});

/**
 * The skill recommends Auto Mode without min_age. An age verification token
 * made that way is refused with 409 MIN_AGE_REQUIRED when the website loses
 * its content category during the token's 10 minutes but keeps a manual rule
 * (api requirements.go: errMinAgeRequired, answered by
 * respondCreateSessionError on GET /verify/v1/requirements/check and
 * GET /verify/v1/requirements). With neither category nor rule the engine
 * answers 400 NO_RULE before the token is read. The widget (verify-react
 * start-error.ts) shows the code with no retry, and "Return to site" goes to
 * callback_url with status=canceled and no token. A suspended account gets
 * 402 PAYMENT_REQUIRED (api middleware/billing.go), never TENANT_SUSPENDED.
 *
 * Whole clauses are pinned, not keywords: a step 3 review showed that
 * keyword checks passed with "loses" turned into "gains", "no session" into
 * "a session", "(10 minutes)" into "(24 hours)" and similar.
 */
const flatText = (text: string): string => text.replace(/\s+/g, " ");
const httpRow = (prefix: string): string | undefined =>
  errors.slice(errors.indexOf("## HTTP errors")).split("\n").find((line) => line.startsWith(prefix));

// A person can have two sessions, and a reviewer's yes for the older one must
// count. The skill used to say "ignore events of older ones".
describe("plugin skill: which session counts", () => {
  it("webhooks.md: a yes for any session, a fail only of the newest one and after the yes", () => {
    const text = flatText(webhooks);
    for (const clause of [
      "A yes for any session counts.",
      "An expired or canceled session, or a request for new photos, never takes access away.",
      "A fail takes access away only when it is about the newest session (`created_at`) and came after the yes (`completed_at`).",
      "A yes is `session.success` or `review.approved`.",
      "A fail is `session.failed`, or `review.rejected` with the status `failed`.",
    ]) {
      expect(text, clause).toContain(clause);
    }
    expect(text).not.toContain("ignore events of older ones");
  });
});

// For tobacco in the UK the API refuses by a fixed date of birth, with the reason
// that meant "too young" before. A site that reads only the old meaning tells a
// customer of 18 that they are a minor. The docs copy this file, so the row is whole.
describe("plugin skill: a refusal because of the date of birth", () => {
  it("errors.md: the age_below_threshold row says that the person can be an adult", () => {
    expect(errors.split("\n").find((line) => line.startsWith("| `age_below_threshold` | "))).toBe(
      "| `age_below_threshold` | Verified age is under the configured gate, or a law refuses the person because of the date of birth: tobacco in the UK, for everybody born on or after 1 January 2009. That person can be 18 or older, so do not write \"you are under 18\" | nobody | **No** — a correct refusal |",
    );
  });
});

describe("plugin skill: session-call refusals and the suspension code", () => {
  it("errors.md: the 409 MIN_AGE_REQUIRED row, clause by clause", () => {
    const row = httpRow("| 409 | `MIN_AGE_REQUIRED` | ");
    expect(row, "row missing").toBeDefined();
    for (const clause of [
      "| 409 | `MIN_AGE_REQUIRED` | Not from init: from the call that creates the session from the init token (`GET /verify/v1/requirements/check`, which the widget makes, or `GET /verify/v1/requirements` with a server key).",
      " An age verification token was made without `min_age` while the website was in Auto Mode, and the website lost its content category during the token's 10 minutes but still has a manual rule.",
      " No session is created.",
      " The widget shows the code to the person and offers no retry; its \"Return to site\" button sends them to your `callback_url` with `status=canceled` and no `token`, so your backend sees that callback or nothing |",
      "| On a callback with `status=canceled`, no `token` and no `xident_review`, create a new init token with `min_age` (12 to 25) and send the person to its `verify_url`.",
      " Retrying the same token does not help while the website has no content category |",
    ]) {
      expect(row, clause).toContain(clause);
    }
  });

  // api plan "nobody goes around the reviewer": while a person decides a check,
  // its link starts nothing new, and the page has no token to send back.
  it("errors.md: the 409 REVIEW_PENDING row, clause by clause", () => {
    const row = httpRow("| 409 | `REVIEW_PENDING` | ");
    expect(row, "row missing").toBeDefined();
    for (const clause of [
      " from the same session call as `MIN_AGE_REQUIRED`, and from `POST /verify/v1/sessions/{token}/retake` of another try of the link.",
      " No session is created, and the check goes on.",
      " with `status=canceled`, `xident_review=pending` and no `token` |",
      "| When your own records say that this person started a check, show \"we are checking your document\" and wait for `review.approved`, `review.rejected` or `session.expired`.",
      " After a request for new photos the link works again |",
    ]) {
      expect(row, clause).toContain(clause);
    }
  });

  // Anyone can write the hint into an address, so it does not count alone.
  it("integration.md: a missing token is no cancel while a review is open, when the site's own records agree", () => {
    expect(flatText(integration)).toContain(
      "The `token` can be missing then, so look at `xident_review` before you treat a missing `token` as canceled. " +
        "Go by it only when your own records say that this person started a check: anyone can write it into an address. " +
        "With a token, read `/result/{token}` on every callback value.",
    );
  });

  it("errors.md: the 400 NO_RULE row, clause by clause", () => {
    const row = httpRow("| 400 | `NO_RULE` | ");
    expect(row, "row missing").toBeDefined();
    for (const clause of [
      "| 400 | `NO_RULE` | Not from init: from the same session call as `MIN_AGE_REQUIRED`.",
      " The website has neither a content category nor a rule.",
      " It is sent before the token is read, so every token gets it, with or without `min_age`.",
      " No session is created, and the widget shows the code with no retry |",
      "| Set a content category (Auto Mode) or a rule for the website again in the dashboard.",
      " Retrying does not help until then |",
    ]) {
      expect(row, clause).toContain(clause);
    }
  });

  it("errors.md: a suspended account is 402 PAYMENT_REQUIRED, and TENANT_SUSPENDED is gone", () => {
    expect(httpRow("| 402 | `PAYMENT_REQUIRED` | ")).toBe(
      "| 402 | `PAYMENT_REQUIRED` | Account suspended. The API sends this code only for a suspended account | A human contacts support@xident.io to restore the account. Retrying does not help |",
    );
    expect(errors).not.toContain("TENANT_SUSPENDED");
  });

  it("SKILL.md: the min_age paragraph that recommends Auto Mode names both refusals, clause by clause", () => {
    const paragraph = skill.split(/\n\s*\n/).map(flatText)
      .find((p) => p.includes("Xident recommends Auto Mode without `min_age`"));
    expect(paragraph).toBeDefined();
    for (const clause of [
      "If the website loses its content category but keeps a manual rule while an age verification token without `min_age` is still valid (10 minutes),",
      " the widget gets 409 `MIN_AGE_REQUIRED` and no session is created.",
      " Your backend then sees a callback with `status=canceled` and no `token`, or nothing: create a new token with `min_age`.",
      " With neither a content category nor a rule, the widget gets 400 `NO_RULE` for any token: set a content category or a rule again in the dashboard.",
    ]) {
      expect(paragraph, clause).toContain(clause);
    }
  });
});

/**
 * A website can allow only its own domains as return addresses (api
 * handlers/verify/init.go, 403 CALLBACK_DOMAIN_NOT_ALLOWED). The remedy is a
 * security text: an agent that tells the owner to switch the check off opens
 * the way for a foreign address. So the whole row is pinned, not keywords.
 */
describe("plugin skill on a refused return address", () => {
  it("gives the whole row of the error table", () => {
    expect(errors).toContain(
      "| 403 | `CALLBACK_DOMAIN_NOT_ALLOWED` | `callback_url`, `success_url` or `failed_url` leads to a domain that is not on the Domains list of the website whose key made the call, and that website allows only its own domains | Correct the address. If the domain is the website's own, a human adds it on that website's page in the dashboard. Do not switch the domain check off to make the call pass |",
    );
  });

  it("names the code, its status and its cause where init is described", () => {
    expect(integration.replace(/\s+/g, " ")).toContain(
      "403 `CALLBACK_DOMAIN_NOT_ALLOWED` when the website allows only its own domains and a return address leads elsewhere",
    );
  });
});

/**
 * The look of the verification page (docs.xident.io/integration/#page-look).
 * A guide that names no values makes an agent guess them, and a language sent
 * for everybody shows that language to everybody.
 */
describe("plugin skill on the look of the verification page", () => {
  const row = (field: string) => integration.split("\n").find((line) => line.startsWith(`| \`${field}\` | `));

  it.each([
    ["locale", "| `locale` | string | Language of the verification page: `en`, `es`, `fr`, `de`, `pt`, `pt-BR` or `ar`. Leave it out, or send `auto`, and the visitor's browser decides; an unsupported code does the same. Do not send one fixed language for everybody unless your site has only that one |"],
    ["theme", "| `theme` | string | `light`, `dark` or `system` (default: the page follows the visitor's device) |"],
    ["orientation", "| `orientation` | string | `auto` (default), `portrait` or `landscape`. A phone that is held the other way shows one line that asks to turn it; it never blocks the check |"],
  ])("integration.md gives the whole row of %s", (field, whole) => {
    expect(row(field)).toBe(whole);
  });

  it("says that these three are the exception to the settings that nothing can change", () => {
    expect(integration.replace(/\s+/g, " ")).toContain(
      "`locale`, `theme` and `orientation` are the exception: they change only how the page looks, and the visitor can pick another language there.",
    );
    expect(skill.replace(/\s+/g, " ")).toContain("`failed_url`, `locale`, `theme`, `orientation`, `metadata`.");
  });
});
