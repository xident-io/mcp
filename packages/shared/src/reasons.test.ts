import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { explainReason, knownReasons, type ReasonExplanation } from "./reasons.js";

/**
 * Every reason that the API writes to a session and sends to a website's
 * server (`reason` of GET /verify/v1/result/{token} and of every webhook),
 * read from the API's code on 2 January 2027, plus `verification_failed`, the
 * general reason of GET /verify/v1/status/{token}.
 *
 * Two lists explain them: the table in reasons.ts, for the MCP server, and
 * the table in the skill's errors.md, which agents read. Both explained
 * `document_rejected` for months, a name that the API never sent, and did not
 * know `docverify_reject`, the one it sends. So the names stand here once
 * more, and a wrong one in either list is red.
 *
 * Take a name from the line that WRITES it, not from a list of constants: the
 * API also has names that nothing writes, for example `document_unreadable`.
 *
 * status: what the session can have with this reason.
 */
type Expected = Pick<ReasonExplanation, "actor" | "retryable"> & { status: string[] };

const failed = ["failed"];
const API_REASONS: Record<string, Expected> = {
  account_deleted: { status: ["canceled"], actor: "nobody", retryable: false },
  age_below_threshold: { status: failed, actor: "nobody", retryable: false },
  all_methods_verified: { status: ["success"], actor: "nobody", retryable: false },
  blacklist_match: { status: failed, actor: "nobody", retryable: false },
  blacklist_scope_error: { status: failed, actor: "integrator", retryable: true },
  client_unspecified: { status: ["failed", "canceled"], actor: "end_user", retryable: true },
  data_match_unavailable: { status: failed, actor: "integrator", retryable: true },
  dob_unreadable: { status: failed, actor: "end_user", retryable: true },
  document_required: { status: failed, actor: "integrator", retryable: false },
  docverify_reject: { status: failed, actor: "end_user", retryable: true },
  face_mismatch: { status: failed, actor: "end_user", retryable: true },
  face_not_detected: { status: failed, actor: "end_user", retryable: true },
  files_erased: { status: failed, actor: "integrator", retryable: true },
  liveness_failed: { status: failed, actor: "end_user", retryable: true },
  manual_review_enqueue_failed: { status: failed, actor: "integrator", retryable: true },
  min_age_invalid: { status: failed, actor: "integrator", retryable: true },
  processing_failed: { status: failed, actor: "integrator", retryable: true },
  retake_not_started: { status: ["expired"], actor: "end_user", retryable: true },
  review_not_decided: { status: ["expired"], actor: "integrator", retryable: true },
  selfie_required: { status: failed, actor: "integrator", retryable: true },
  superseded: { status: ["canceled"], actor: "nobody", retryable: false },
  tenant_approved_review: { status: ["success"], actor: "nobody", retryable: false },
  tenant_rejected_final: { status: ["failed", "canceled"], actor: "nobody", retryable: false },
  test_mode: { status: ["success", "failed"], actor: "integrator", retryable: false },
  verification_failed: { status: failed, actor: "integrator", retryable: false },
  xident_id_reused: { status: ["success"], actor: "nobody", retryable: false },
};
const names = Object.keys(API_REASONS).sort();
const expected = Object.entries(API_REASONS);

const errorsMd = readFileSync(
  join(dirname(fileURLToPath(import.meta.url)), "../../../plugin/skills/xident-verification/references/errors.md"),
  "utf8",
);
const section = errorsMd.slice(errorsMd.indexOf("## Verification reasons"), errorsMd.indexOf("## HTTP errors"));
const rows = section
  .split("\n")
  .filter((line) => line.startsWith("| `"))
  .map((line) => line.slice(2, -2).split(" | "));
const row = (reason: string): string[] => rows.find((cells) => cells[0] === `\`${reason}\``) ?? [];

/** The skill says "Xident" where the package says: start again, then write to support. */
const ACTORS: Record<string, string> = {
  "end user": "end_user", integrator: "integrator", nobody: "nobody", Xident: "integrator",
};

describe("the reasons that the API sends", () => {
  it("reasons.ts explains exactly these", () => {
    expect(knownReasons()).toEqual(names);
  });

  it("the skill's errors.md explains exactly these, each once", () => {
    expect(rows.map((cells) => cells[0]!.replaceAll("`", "")).sort()).toEqual(names);
    expect(rows.every((cells) => cells.length === 4 && cells.every((cell) => cell.trim() !== ""))).toBe(true);
  });

  it.each(expected)("%s: both lists name the same actor and the same answer about a retry", (reason, want) => {
    expect(explainReason(reason)).toMatchObject({ reason, actor: want.actor, retryable: want.retryable });
    const [, , actor, retry] = row(reason);
    expect(ACTORS[actor!]).toBe(want.actor);
    expect(retry).toMatch(want.retryable ? /^Yes\b/ : /^\*\*No\*\*/);
  });

  // A reader takes a reason for a failure. Where the status is another one,
  // the text must say it, or an agent refuses a person who passed.
  it.each(expected.filter(([, want]) => want.status !== failed))(
    "%s: both lists name its status, because it is not only `failed`",
    (reason, want) => {
      const meaning = explainReason(reason).meaning;
      const inSkill = row(reason)[1];
      for (const status of want.status) {
        expect(meaning).toMatch(new RegExp(`\\b${status}\\b`));
        expect(inSkill).toContain(`\`${status}\``);
      }
      expect(meaning.startsWith("Not a failure")).toBe(want.status.join() === "success");
    },
  );
});

describe("a reason that this package does not know", () => {
  // The last three are names that every JavaScript object has. The table
  // answered them with an explanation that had no meaning and no fix.
  it.each(["document_rejected", "new_from_the_server", "constructor", "toString", "__proto__"])(
    "%s: says that it does not know it and goes by nothing else",
    (reason) => {
      expect(explainReason(reason)).toEqual({
        reason,
        meaning:
          "Unknown: this reason code is not in the local table, which may mean the server is newer than this package. Its meaning is not guessed here.",
        actor: "integrator",
        fix: "Go by the status and verified of the result, not by this code. Do not retry automatically. Check the changelog at https://docs.xident.io/changelog, and upgrade this package.",
        retryable: false,
      });
    },
  );

  it("errors.md: do not guess, go by the status", () => {
    expect(section.replace(/\s+/g, " ")).toContain(
      "Is the reason not in this table? Then its meaning is not known here, so do not guess it. " +
        "Go by `status` and `verified`, do not retry automatically, and check the changelog.",
    );
  });
});
