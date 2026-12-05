import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { toAgentError } from "./errors.js";
import { INVALID_MIN_AGE_MESSAGE, MIN_AGE_DESCRIPTION } from "./init-args.js";
import { REQUIRED_MIN_AGE_DESCRIPTION } from "./result.js";

/**
 * The API stores min_age exactly since 2026-11-16 (api init.go: "19 stays
 * 19"). It does not round it to a band, and checks.age.gate reports the
 * stored age. These checks keep the old rounding text out of what agents and
 * developers read: the READMEs, the plugin skill, the shared source and the
 * texts the tools send. Whitespace is collapsed first, so a phrase wrapped
 * over two lines is still found. (projects plans/mcp-min-age-texts.md)
 */
const root = join(dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const files = [
  "README.md",
  "packages/mcp/README.md",
  "packages/mcp-dev/README.md",
  "plugin/skills/xident-verification/SKILL.md",
  "plugin/skills/xident-verification/references/integration.md",
  "plugin/skills/xident-verification/references/errors.md",
  "plugin/skills/xident-verification/references/webhooks.md",
  "packages/shared/src/init-args.ts",
  "packages/shared/src/errors.ts",
  "packages/shared/src/result.ts",
];
// Any rounding verb near "up", "to the band" or "to 21", and "enforced as"
// in any form. Case is ignored.
const stale = [
  /enforced as/i,
  /\bround(s|ed|ing)?\b(\s+\S+){0,2}\s+(up|to (the )?(next )?band|to 1[2-9]|to 2[0-5])\b/i,
  /enforces that band/i,
  /turns 19 into 21/i,
];
const flat = (text: string): string => text.replace(/\s+/g, " ");

describe("min_age wording matches the API (19 is checked at 19)", () => {
  it.each(files)("%s has no rounding text", (file) => {
    const text = flat(readFileSync(join(root, file), "utf8"));
    for (const re of stale) expect(text, `${file}: ${re}`).not.toMatch(re);
  });

  it("catches the old phrasings it is meant to catch", () => {
    // Fails if a pattern is loosened so far that it misses a known stale phrase.
    for (const phrase of [
      "Xident rounds it up to the next of 12, 15, 18, 21 or 25",
      "min_age is rounded up to 21",
      "it rounds to the band",
      "19 is Enforced As 21",
      "it is rounded\n  up to the next band",
    ]) {
      expect(stale.some((re) => re.test(flat(phrase))), phrase).toBe(true);
    }
    expect(stale.some((re) => re.test("the camera check starts from the next band at or above it"))).toBe(false);
  });

  it("the texts the tools send have no rounding text", () => {
    const sent = [MIN_AGE_DESCRIPTION, INVALID_MIN_AGE_MESSAGE, REQUIRED_MIN_AGE_DESCRIPTION,
      toAgentError(400, { error: { code: "INVALID_MIN_AGE", message: "x" } }).fix];
    for (const text of sent) for (const re of stale) expect(text, String(re)).not.toMatch(re);
  });

  it.each(files.slice(0, 4))("%s says the Auto Mode rule in the min_age paragraph itself", (file) => {
    // Fails if the Auto Mode sentences move out of the min_age paragraph or
    // lose their content (step 3 mutations M12 and M20 survived a check that
    // only looked for "Auto Mode" anywhere in the file).
    const paragraphs = readFileSync(join(root, file), "utf8").split(/\n\s*\n/).map(flat);
    const minAge = paragraphs.find((p) => p.includes("a whole number from 12 to 25"));
    expect(minAge, file).toBeDefined();
    expect(minAge).toMatch(/unless the website uses Auto Mode \(a content category\)/);
    expect(minAge).toContain("the highest of three ages: the visitor's country rule, the website's own saved minimum age, and a `min_age` you send");
    expect(minAge).toContain("19 is checked at 19 on a document and from 21 on the camera");
  });

  it("the READMEs and the skill say that a missing min_age needs Auto Mode", () => {
    for (const file of files.slice(0, 5)) {
      expect(flat(readFileSync(join(root, file), "utf8")), file).toContain("Auto Mode");
    }
  });
});
