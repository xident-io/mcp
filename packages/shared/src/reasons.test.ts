import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { explainReason, knownReasons, type ReasonExplanation } from "./reasons.js";

/**
 * The reasons that the API can send to a website's server (`reason` of
 * GET /verify/v1/result/{token} and of the webhooks), read from the API's code
 * on 2 January 2027, plus `verification_failed`, the general reason of
 * GET /verify/v1/status/{token}.
 *
 * Two lists explain them: the table in reasons.ts, for the MCP server, and
 * the table in the skill's errors.md, which agents read. Both explained
 * `document_rejected` for months, a name that the API never sent, and did not
 * know `docverify_reject`, the one it sends. So the names stand here once
 * more, and a wrong one in either list is red.
 *
 * Take a name from the line that WRITES it, and check that a website can get
 * it. Left out on purpose: `document_unreadable` (nothing writes it),
 * `verdict_missing` and `manual_review_no_review_system` (written only in a
 * state that production cannot be in), and `account_deleted` (only sessions of
 * Xident's own portal get it).
 *
 * status: what the session can have with this reason.
 * says: words that both lists must hold, in this form. Every statement about
 * money, a webhook or a check that passed belongs here (a test below asks for it).
 */
type Expected = Pick<ReasonExplanation, "actor" | "retryable"> & { status: string[]; says?: string[] };

const failed = ["failed"];
const API_REASONS: Record<string, Expected> = {
  age_below_threshold: {
    status: failed, actor: "nobody", retryable: false,
    says: ["born on or after 1 January 2009. That person can be 18 or older"],
  },
  all_methods_verified: {
    status: ["success"], actor: "nobody", retryable: false,
    says: ["asked for passed, without an ID document"],
  },
  blacklist_match: {
    status: failed, actor: "nobody", retryable: false,
    says: ["website's fraud blacklist", "a deliberate refusal"],
  },
  blacklist_scope_error: {
    status: failed, actor: "integrator", retryable: true,
    says: ["could not run safely, so the verification was stopped instead of passing. It is not billed."],
  },
  // The page ends a session without a reason after a camera check that did not
  // pass. Read as "the person stopped, try again", it makes an agent start new
  // checks for a person who was refused.
  client_unspecified: {
    status: ["failed", "canceled"], actor: "end_user", retryable: false,
    says: [
      "ended without an exact reason",
      "With the status failed it can be a camera check that did not pass, the age check or the head turn. The result does not say so.",
      "Treat failed as a refusal and start no new verification by yourself",
      "Do not write that the person is too young",
    ],
  },
  data_match_unavailable: {
    status: failed, actor: "integrator", retryable: true,
    says: ["that data was not available when the document was read"],
  },
  dob_unreadable: { status: failed, actor: "end_user", retryable: true },
  document_required: {
    status: failed, actor: "integrator", retryable: false,
    says: ["asks everybody for an ID document", "Nothing was checked, and it is not billed.", "it ends the same way"],
  },
  docverify_reject: {
    status: failed, actor: "end_user", retryable: true,
    says: [
      "did not accept the document",
      "It is billed, and another try can be billed too.",
      "once, and only when the person asks",
      "Refused again is a refusal",
    ],
  },
  face_mismatch: { status: failed, actor: "end_user", retryable: true, says: ["did not match", "It is billed, and another try can be billed too.", "only when the person asks"] },
  face_not_detected: {
    status: failed, actor: "end_user", retryable: true,
    says: ["No face was found in the selfie or in the photo on the document"],
  },
  files_erased: {
    status: failed, actor: "integrator", retryable: true,
    says: ["photos of the session were deleted"],
  },
  liveness_failed: {
    status: failed, actor: "end_user", retryable: true,
    says: ["It is billed, and another try can be billed too.", "only when the person asks", "The liveness challenge did not pass"],
  },
  manual_review_enqueue_failed: {
    status: failed, actor: "integrator", retryable: true,
    says: ["A reviewer had to decide, but the check could not be handed to one", "It is not billed."],
  },
  min_age_invalid: {
    status: failed, actor: "integrator", retryable: true,
    says: ["had no usable minimum age, so it failed instead of passing"],
  },
  processing_failed: {
    status: failed, actor: "integrator", retryable: true,
    says: ["ended without a decision, so the session failed. It is not billed."],
  },
  retake_not_started: {
    status: ["expired"], actor: "end_user", retryable: true,
    says: ["a reviewer asked for new photos"],
  },
  review_not_decided: {
    status: ["expired"], actor: "integrator", retryable: true,
    says: ["nobody decided", "before the photos were deleted"],
  },
  selfie_required: {
    status: failed, actor: "integrator", retryable: true,
    says: ["arrived without a selfie"],
  },
  superseded: {
    status: ["canceled"], actor: "nobody", retryable: false,
    says: ["another session of the same person counts now. No webhook is sent for this one, and it is not billed."],
  },
  tenant_approved_review: {
    status: ["success"], actor: "nobody", retryable: false,
    says: ["a reviewer passed the person"],
  },
  tenant_rejected_final: {
    status: ["failed", "canceled"], actor: "nobody", retryable: false,
    says: ["failed the person. Other open tries from the same link end with this reason too"],
  },
  test_mode: {
    status: ["success", "failed"], actor: "integrator", retryable: false,
    says: [
      "Nobody was checked: the status is success, or failed when the user_id ends in +fail.",
      "Never give access in production because of a test result",
    ],
  },
  verification_failed: {
    status: failed, actor: "integrator", retryable: false,
    says: ["sends it in place of some exact reasons", "Do not show that one to the person"],
  },
  xident_id_reused: {
    status: ["success"], actor: "nobody", retryable: false,
    says: ["signed in with a Xident ID that already holds a checked document"],
  },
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

/** All that each of the two lists says about a reason, without the code marks. */
const texts = (reason: string): string[] => {
  const { meaning, fix } = explainReason(reason);
  return [`${meaning} ${fix}`, row(reason).slice(1).join(" ")].map((text) => text.replaceAll("`", "").toLowerCase());
};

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

  it.each(expected)("%s: both lists state the same facts", (reason, want) => {
    for (const text of texts(reason)) {
      for (const clause of want.says ?? []) expect(text).toContain(clause.toLowerCase());
      // A statement about money, a webhook or a check, which no clause holds,
      // could be turned into its opposite and every test would stay green.
      const held = (want.says ?? []).join(" ").toLowerCase();
      for (const word of ["billed", "free", "webhook is", "passed", "checked", "only when the person asks"]) {
        expect(held.split(word).length, `"${word}" in: ${text}`).toBe(text.split(word).length);
      }
    }
  });

  it("errors.md: a yes is a new try of the person, never a loop", () => {
    expect(section.replace(/\s+/g, " ")).toContain(
      "**Yes means that another try of the person can help.** It is never a reason to start new verifications by yourself, one after the other.",
    );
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
