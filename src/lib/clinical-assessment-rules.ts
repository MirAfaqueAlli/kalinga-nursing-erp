/**
 * Pure rules for C16b clinical assessment: case studies (a student's written
 * or presented clinical work for a posting) and the supervisor's clinical
 * evaluation of a posting. No DB access — unit tested in
 * `__tests__/clinical-assessment-rules.test.ts`.
 */

import { isIsoDate, toIsoDatePart } from "@/lib/clinical-rules";
import { addDaysIso } from "@/lib/clinical-training-rules";

// ---- Case study statuses -------------------------------------------------------

export const CASE_STUDY_STATUSES = ["submitted", "returned", "marked", "withdrawn"] as const;
export type CaseStudyStatus = (typeof CASE_STUDY_STATUSES)[number];

export const CASE_STUDY_STATUS_LABELS: Record<CaseStudyStatus, string> = {
  submitted: "Awaiting marks",
  returned: "Returned for rework",
  marked: "Marked",
  withdrawn: "Withdrawn",
};

export function isCaseStudyStatus(value: string): value is CaseStudyStatus {
  return (CASE_STUDY_STATUSES as readonly string[]).includes(value);
}

/** Submitted or returned work is still open: the supervisor or the student owes the next step. */
export function isOpenCaseStudy(status: string): boolean {
  return status === "submitted" || status === "returned";
}

/** The student may withdraw work that is not yet marked. */
export function canWithdrawCaseStudy(status: string): boolean {
  return isOpenCaseStudy(status);
}

/** The student may upload a revised version of work returned for rework. */
export function canResubmitCaseStudy(status: string): boolean {
  return status === "returned";
}

// ---- Work types ----------------------------------------------------------------

/** `clinical_work_type` master: `extra.requires_file` (default true), `extra.max_marks` (optional). */
export function workTypeRequiresFile(extra: Record<string, unknown> | null | undefined): boolean {
  return extra?.requires_file !== false;
}

export function workTypeMaxMarks(extra: Record<string, unknown> | null | undefined, fallback: number): number {
  const v = Number(extra?.max_marks);
  return Number.isFinite(v) && v > 0 && v <= 999 ? v : fallback;
}

// ---- Scores --------------------------------------------------------------------

/**
 * A score out of a maximum: the maximum is more than 0 and at most `limit`,
 * the score from 0 to the maximum, both with at most two decimals.
 */
export function scoreError(score: number, max: number, limit = 999): string | null {
  if (!Number.isFinite(max) || max <= 0 || max > limit) return `Maximum marks must be more than 0 and at most ${limit}.`;
  if (!Number.isFinite(score) || score < 0) return "Marks must be 0 or more.";
  if (score > max) return `Marks cannot be more than the maximum (${trimNumber(max)}).`;
  if (!hasAtMostTwoDecimals(score) || !hasAtMostTwoDecimals(max)) return "Use at most two decimal places.";
  return null;
}

function hasAtMostTwoDecimals(n: number): boolean {
  return Math.abs(Math.round(n * 100) - n * 100) < 1e-6;
}

export function trimNumber(n: number): string {
  return Number.isInteger(n) ? String(n) : String(Math.round(n * 100) / 100);
}

export function scorePercent(score: number, max: number): number {
  if (!(max > 0)) return 0;
  return Math.round((score / max) * 1000) / 10;
}

// ---- Case study submission -----------------------------------------------------

type PostingWindow = { status: string; startDate: string | null; endDate: string | null };

/**
 * A student can submit (or resubmit) work for an active posting from its first
 * day until `windowDays` after its last day. Signed-off, withdrawn and
 * cancelled postings take no more work.
 */
export function caseStudySubmitError(posting: PostingWindow, todayIso: string, windowDays: number): string | null {
  if (posting.status === "completed") return "This posting is signed off; it takes no more work.";
  if (posting.status !== "active") return "This posting is no longer active.";
  const start = toIsoDatePart(posting.startDate);
  const end = toIsoDatePart(posting.endDate);
  if (start && todayIso < start) return "Work can be submitted once the posting has started.";
  if (end) {
    const last = addDaysIso(end, Math.max(0, Math.floor(windowDays)));
    if (todayIso > last) {
      const [y, m, d] = last.split("-");
      return `Submissions for this posting closed on ${d}/${m}/${y}.`;
    }
  }
  return null;
}

/** Title is required (3–255 characters); a note is optional, up to 1000. */
export function caseStudyTextError(title: string, note: string | null): string | null {
  const t = title.trim();
  if (t.length < 3) return "Give the work a title (at least 3 characters).";
  if (t.length > 255) return "The title can be at most 255 characters.";
  if (note && note.length > 1000) return "The note can be at most 1000 characters.";
  return null;
}

// ---- Case study review ---------------------------------------------------------

export type CaseStudyReview = "mark" | "return";

/**
 * Marking: submitted work, or already-marked work again (a revision) while the
 * posting is not signed off. Returning: submitted work only, with feedback.
 */
export function caseStudyReviewError(params: {
  action: CaseStudyReview;
  status: string;
  postingStatus: string;
  feedback: string | null;
}): string | null {
  if (params.postingStatus === "completed") {
    return "The posting is signed off, so its work is locked. Reopen the posting to change it.";
  }
  if (params.action === "return") {
    if (params.status !== "submitted") return "Only work awaiting marks can be returned.";
    if (!params.feedback || params.feedback.trim().length < 5) {
      return "Tell the student what to rework (at least 5 characters).";
    }
    return null;
  }
  if (params.status !== "submitted" && params.status !== "marked") {
    return params.status === "returned"
      ? "This work is back with the student for rework."
      : "This work was withdrawn by the student.";
  }
  return null;
}

// ---- Clinical evaluation -------------------------------------------------------

/**
 * A posting's evaluation can be recorded or revised while it is active and has
 * started, for a date inside the posting (or after it) and not in the future.
 */
export function evaluationRecordError(posting: PostingWindow, evalDateIso: string, todayIso: string): string | null {
  if (posting.status === "completed") {
    return "The posting is signed off, so its evaluation is locked. Reopen the posting to change it.";
  }
  if (posting.status !== "active") return "This posting is no longer active.";
  if (!isIsoDate(evalDateIso)) return "Choose a valid evaluation date.";
  if (evalDateIso > todayIso) return "The evaluation date cannot be in the future.";
  const start = toIsoDatePart(posting.startDate);
  if (start && evalDateIso < start) return "The evaluation date is before the posting started.";
  return null;
}

// ---- Completion requirements ---------------------------------------------------

/**
 * Extra sign-off shortfalls from assessment: a missing evaluation, and work
 * still open (awaiting marks or back with the student). Each check can be
 * switched off in settings.
 */
export function assessmentShortfalls(params: {
  requireEvaluation: boolean;
  hasEvaluation: boolean;
  requireMarkedWork: boolean;
  awaitingMarks: number;
  returned: number;
}): string[] {
  const out: string[] = [];
  if (params.requireEvaluation && !params.hasEvaluation) out.push("Clinical evaluation not recorded");
  if (params.requireMarkedWork) {
    if (params.awaitingMarks > 0) {
      out.push(`${params.awaitingMarks} case ${params.awaitingMarks === 1 ? "study" : "studies"} awaiting marks`);
    }
    if (params.returned > 0) {
      out.push(`${params.returned} case ${params.returned === 1 ? "study" : "studies"} returned for rework`);
    }
  }
  return out;
}
