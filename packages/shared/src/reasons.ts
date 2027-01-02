/**
 * The reasons of a verification, as the API sends them, paired with a plain
 * explanation and the action that actually resolves each one. Most of them
 * explain a failure; some stand next to another status, and then the meaning
 * names it.
 *
 * The skill's errors.md explains the same reasons. reasons.test.ts holds the
 * names and fails when one of the two lists differs.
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
    meaning: "The liveness challenge did not pass — the capture may have been a photo, a screen, or an incomplete set of movements. It is billed, and another try can be billed too.",
    actor: "end_user",
    fix: "Another try can help, only when the person asks: in even lighting, following the on-screen arrows to completion.",
    retryable: true,
  },
  face_mismatch: {
    meaning: "The selfie did not match the face on the submitted document. It is billed, and another try can be billed too.",
    actor: "end_user",
    fix: "Another try can help, only when the person asks: retake both captures. Persistent mismatch on a genuine document warrants manual review.",
    retryable: true,
  },
  docverify_reject: {
    meaning: "The document check did not accept the document. The result does not say which part of the check refused it. It is billed, and another try can be billed too.",
    actor: "end_user",
    fix: "One more try can help: once, and only when the person asks, with the original document, valid, complete in the frame, sharp and with no glare. Refused again is a refusal. Do not tell the person that the document is false.",
    retryable: true,
  },
  face_not_detected: {
    meaning: "No face was found in the selfie or in the photo on the document, so the two could not be compared.",
    actor: "end_user",
    fix: "Have the subject retake both captures: the whole face in the selfie, in even lighting, and the photo on the document sharp and with no glare.",
    retryable: true,
  },
  selfie_required: {
    meaning: "The document arrived without a selfie, and this verification needs one to compare the two faces.",
    actor: "integrator",
    fix: "Start a new verification. The widget always takes the selfie. If you upload the files yourself, send the selfie too.",
    retryable: true,
  },
  dob_unreadable: {
    meaning: "The document was read but the date of birth could not be extracted with confidence.",
    actor: "end_user",
    fix: "Have the subject retake the document capture at higher resolution, ensuring the data page is flat and in focus, or use a document that shows the full date of birth.",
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
    meaning: "A reviewer looked at the document check and failed the person. Other open tries from the same link end with this reason too, with the status failed or canceled.",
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
  manual_review_enqueue_failed: {
    meaning: "A reviewer had to decide, but the check could not be handed to one because of a fault on Xident's side, so the verification failed instead of passing. It is not billed.",
    actor: "integrator",
    fix: "Start a new verification. If it repeats, contact support@xident.io: the cause is on Xident's side.",
    retryable: true,
  },
  data_match_unavailable: {
    meaning: "You asked for a comparison with your own data (expected), but that data was not available when the document was read. The verification failed instead of passing without the comparison.",
    actor: "integrator",
    fix: "Start a new verification and send expected again. If it repeats, contact support@xident.io.",
    retryable: true,
  },
  min_age_invalid: {
    meaning: "The age verification had no usable minimum age, so it failed instead of passing without one.",
    actor: "integrator",
    fix: "Start a new verification with min_age from 12 to 25, or use Auto Mode and leave it out. If it repeats, contact support@xident.io.",
    retryable: true,
  },
  document_required: {
    meaning: "The rule of the visitor's country asks everybody for an ID document, and this verification cannot check one: it was started with verification_mode facial, or the plan has no document check. Nothing was checked, and it is not billed.",
    actor: "integrator",
    fix: "Do not retry the same verification: it ends the same way. To accept visitors from that country, use verification_mode auto or document, on a plan with a document check.",
    retryable: false,
  },
  client_unspecified: {
    meaning: "The session ended without an exact reason. With the status failed it can be a camera check that did not pass, the age check or the head turn. The result does not say so. With the status canceled, the page or your server ended it before a decision.",
    actor: "end_user",
    fix: "Treat failed as a refusal and start no new verification by yourself: only the person can ask for one. Do not write that the person is too young, because that is not known.",
    retryable: false,
  },
  superseded: {
    meaning: "The session has the status canceled: another session of the same person counts now. No webhook is sent for this one, and it is not billed.",
    actor: "nobody",
    fix: "Nothing to fix. Go by the other session. If that one waits for a reviewer, wait for the decision.",
    retryable: false,
  },
  all_methods_verified: {
    meaning: "Not a failure: the session has the status success. Every check that it asked for passed, without an ID document.",
    actor: "nobody",
    fix: "Nothing to fix. Read verified, then apply the usual access checks.",
    retryable: false,
  },
  xident_id_reused: {
    meaning: "Not a failure: the session has the status success. The person signed in with a Xident ID that already holds a checked document, so no new check was needed.",
    actor: "nobody",
    fix: "Nothing to fix. Read verified, then apply the usual access checks.",
    retryable: false,
  },
  test_mode: {
    meaning: "A session of a test key. Nobody was checked: the status is success, or failed when the user_id ends in +fail.",
    actor: "integrator",
    fix: "Nothing to fix. Never give access in production because of a test result. Use a live key for a real check.",
    retryable: false,
  },
  verification_failed: {
    meaning: "The general reason that the person's page gets. GET /verify/v1/status/{token} sends it in place of some exact reasons.",
    actor: "integrator",
    fix: "Read the exact reason on your server: GET /verify/v1/result/{token} with your secret key, or the webhook. Do not show that one to the person.",
    retryable: false,
  },
};

/** Explain a reason code. An unknown code gets an answer that says so. */
export function explainReason(reason: string): ReasonExplanation {
  // Object.hasOwn, because TABLE["constructor"] is not undefined: every object
  // has that name, and the answer then had no meaning and no fix.
  if (!Object.hasOwn(TABLE, reason)) {
    return {
      reason,
      meaning: "Unknown: this reason code is not in the local table, which may mean the server is newer than this package. Its meaning is not guessed here.",
      actor: "integrator",
      fix: "Go by the status and verified of the result, not by this code. Do not retry automatically. Check the changelog at https://docs.xident.io/changelog, and upgrade this package.",
      retryable: false,
    };
  }
  return { reason, ...TABLE[reason]! };
}

/** Every reason this package can explain. */
export function knownReasons(): string[] {
  return Object.keys(TABLE).sort();
}
