/**
 * Verification failure reasons, as emitted by the API, paired with a plain
 * explanation and the action that actually resolves each one.
 *
 * Every value here is DATA. Nothing in this table is phrased as an instruction,
 * because an agent reads it and must not treat it as something to obey.
 */
export interface ReasonExplanation {
  reason: string;
  meaning: string;
  /** Who can do something about it. */
  actor: "end_user" | "integrator" | "nobody";
  fix: string;
  retryable: boolean;
}

const TABLE: Record<string, Omit<ReasonExplanation, "reason">> = {
  age_below_threshold: {
    meaning: "The subject's verified age is below the gate configured for this API key, or a law refuses the subject because of the date of birth: tobacco in the UK, for everybody born on or after 1 January 2009. That person can be 18 or older.",
    actor: "nobody",
    fix: 'This is a correct refusal, not an error. Do not retry and do not attempt to override it. Do not write "you are under 18": the person can be an adult.',
    retryable: false,
  },
  liveness_failed: {
    meaning: "The liveness challenge did not pass — the capture may have been a photo, a screen, or an incomplete set of movements.",
    actor: "end_user",
    fix: "Have the subject retry in even lighting, following the on-screen arrows to completion.",
    retryable: true,
  },
  face_mismatch: {
    meaning: "The selfie did not match the face on the submitted document.",
    actor: "end_user",
    fix: "Have the subject retake both captures. Persistent mismatch on a genuine document warrants manual review.",
    retryable: true,
  },
  document_rejected: {
    meaning: "The document could not be accepted — unsupported type, unreadable capture, or failed authenticity checks.",
    actor: "end_user",
    fix: "Have the subject retake the document capture, filling the frame, with no glare and all corners visible.",
    retryable: true,
  },
  dob_unreadable: {
    meaning: "The document was read but the date of birth could not be extracted with confidence.",
    actor: "end_user",
    fix: "Have the subject retake the document capture at higher resolution, ensuring the data page is flat and in focus.",
    retryable: true,
  },
  blacklist_match: {
    meaning: "The face matched an entry on this website's fraud blacklist.",
    actor: "nobody",
    fix: "This is a deliberate refusal. Blacklist entries are managed by your staff in the dashboard, never automatically.",
    retryable: false,
  },
  blacklist_scope_error: {
    meaning: "A check on Xident's side could not run safely, so the verification was stopped instead of passing. It is not billed.",
    actor: "integrator",
    fix: "Start a new verification. If it repeats, contact support@xident.io: the cause is on Xident's side.",
    retryable: true,
  },
  processing_failed: {
    meaning: "The document check ended without a decision, so the session failed. It is not billed. The cause is either an error or a crash on Xident's side, or an uploaded photo the check could not use (not a decodable JPEG or PNG, a broken file, or one the document reader refused) or could no longer find in storage.",
    actor: "integrator",
    fix: "Start a retake with a fresh capture through the widget, or start a new verification. If you upload the files yourself, send a real JPEG or PNG. If it repeats with good images, contact support@xident.io.",
    retryable: true,
  },
  tenant_approved_review: {
    meaning: "Not a failure: the session has the status success. The automatic check could not decide, and a reviewer passed the person.",
    actor: "nobody",
    fix: "Nothing to fix. Read verified, then apply the usual access checks.",
    retryable: false,
  },
  tenant_rejected_final: {
    meaning: "A reviewer looked at the document check and failed the person.",
    actor: "nobody",
    fix: "This is the decision of a person, not an error. Do not retry automatically.",
    retryable: false,
  },
  review_not_decided: {
    meaning: "The session has the status expired: the document waited for a reviewer, and nobody decided before the photos were deleted.",
    actor: "integrator",
    fix: "Start a new verification. If your own staff review documents, they have less than 24 hours for each one.",
    retryable: true,
  },
  retake_not_started: {
    meaning: "The session has the status expired: a reviewer asked for new photos, and nobody took them in time.",
    actor: "end_user",
    fix: "Start a new verification for that person.",
    retryable: true,
  },
  files_erased: {
    meaning: "The photos of the session were deleted by a call of your own server before the document check was decided.",
    actor: "integrator",
    fix: "Start a new verification, and do not delete the files of a session while it is open or in review.",
    retryable: true,
  },
};

/** Explain a reason code. Unknown codes return a safe, honest fallback. */
export function explainReason(reason: string): ReasonExplanation {
  const entry = TABLE[reason];
  if (!entry) {
    return {
      reason,
      meaning: "This reason code is not in the local table, which may mean the server is newer than this package.",
      actor: "integrator",
      fix: "Check the changelog at https://docs.xident.io/changelog, and upgrade this package.",
      retryable: false,
    };
  }
  return { reason, ...entry };
}

/** Every reason this package can explain. */
export function knownReasons(): string[] {
  return Object.keys(TABLE).sort();
}
