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
    for (const phrase of ["xident_id", "eu_wallet", "Test mode"]) expect(skill, phrase).toContain(phrase);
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
 * The skill recommends Auto Mode without min_age. A token made that way is
 * refused with 409 MIN_AGE_REQUIRED when the website loses its content
 * category during the token's 10 minutes (api requirements.go,
 * errMinAgeRequired, answered by respondCreateSessionError on both
 * GET /verify/v1/requirements/check and GET /verify/v1/requirements). These
 * checks keep that answer in the error table and next to the advice.
 */
describe("plugin skill: 409 MIN_AGE_REQUIRED", () => {
  it("errors.md has a 409 MIN_AGE_REQUIRED row in the HTTP errors table", () => {
    const table = errors.slice(errors.indexOf("## HTTP errors"));
    const row = table.split("\n").find((line) => line.startsWith("| 409 | `MIN_AGE_REQUIRED` |"));
    expect(row, "row missing").toBeDefined();
    for (const phrase of [
      "GET /verify/v1/requirements/check",
      "GET /verify/v1/requirements`",
      "without `min_age`",
      "content category",
      "10 minutes",
      "No session is created",
      "new init token with `min_age`",
    ]) {
      expect(row, phrase).toContain(phrase);
    }
  });

  it("SKILL.md names it in the min_age paragraph that recommends Auto Mode", () => {
    const paragraph = skill.split(/\n\s*\n/).map((p) => p.replace(/\s+/g, " "))
      .find((p) => p.includes("Xident recommends Auto Mode without `min_age`"));
    expect(paragraph).toBeDefined();
    expect(paragraph).toContain("409 `MIN_AGE_REQUIRED`");
    expect(paragraph).toContain("create a new token with `min_age`");
  });
});
