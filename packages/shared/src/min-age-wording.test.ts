import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { toAgentError } from "./errors.js";
import { INVALID_MIN_AGE_MESSAGE, MIN_AGE_DESCRIPTION } from "./init-args.js";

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
const stale = [/enforced as 21/i, /rounds it up/i, /rounded up to the next/i, /turns 19 into 21/i, /enforces that band/i];
const flat = (text: string): string => text.replace(/\s+/g, " ");

describe("min_age wording matches the API (19 is checked at 19)", () => {
  it.each(files)("%s has no rounding text", (file) => {
    const text = flat(readFileSync(join(root, file), "utf8"));
    for (const re of stale) expect(text, `${file}: ${re}`).not.toMatch(re);
  });

  it("the texts the tools send have no rounding text", () => {
    const sent = [MIN_AGE_DESCRIPTION, INVALID_MIN_AGE_MESSAGE, toAgentError(400, { error: { code: "INVALID_MIN_AGE", message: "x" } }).fix];
    for (const text of sent) for (const re of stale) expect(text, String(re)).not.toMatch(re);
  });

  it("the READMEs and the skill say that a missing min_age needs Auto Mode", () => {
    for (const file of files.slice(0, 5)) {
      expect(flat(readFileSync(join(root, file), "utf8")), file).toContain("Auto Mode");
    }
  });
});
