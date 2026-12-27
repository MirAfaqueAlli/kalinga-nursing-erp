/**
 * Pure rules for C16 clinical training: rotations, postings, duty attendance,
 * the procedure log book, and how posting hours feed C9 hours.
 * No DB access — unit tested in `__tests__/clinical-training-rules.test.ts`.
 */

import { isIsoDate, toIsoDatePart } from "@/lib/clinical-rules";

// ---- Dates -------------------------------------------------------------------

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

function isoFromDayNumber(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

export function addDaysIso(iso: string, days: number): string {
  return isoFromDayNumber(dayNumber(iso) + days);
}

export function isSundayIso(iso: string): boolean {
  return new Date(dayNumber(iso) * 86_400_000).getUTCDay() === 0;
}

/** Every date from `startIso` to `endIso` inclusive (empty when the range is reversed). */
export function eachDateIso(startIso: string, endIso: string): string[] {
  const out: string[] = [];
  for (let n = dayNumber(startIso), end = dayNumber(endIso); n <= end; n++) {
    out.push(isoFromDayNumber(n));
  }
  return out;
}

/** Duty days in a range: Sundays and the given holidays are off. */
export function countDutyDays(
  startIso: string,
  endIso: string,
  options?: { includeSundays?: boolean; holidays?: ReadonlySet<string> },
): number {
  return eachDateIso(startIso, endIso).filter(
    (d) => (options?.includeSundays || !isSundayIso(d)) && !options?.holidays?.has(d),
  ).length;
}

export function roundClinicalHours(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100) / 100;
}

/** Default hours a student must complete in a rotation: duty days × hours per day. */
export function defaultRotationHours(
  startIso: string,
  endIso: string,
  hoursPerDay: number,
  holidays?: ReadonlySet<string>,
): number {
  return Math.round(countDutyDays(startIso, endIso, { holidays }) * Math.max(0, hoursPerDay));
}

// ---- Rotations ---------------------------------------------------------------

export const ROTATION_STATUSES = ["active", "cancelled"] as const;
export type RotationStatus = (typeof ROTATION_STATUSES)[number];

export type RotationPhase = "upcoming" | "ongoing" | "completed" | "cancelled";

export function rotationPhase(
  rotation: { status: string; startDate: string; endDate: string },
  todayIso: string,
): RotationPhase {
  if (rotation.status === "cancelled") return "cancelled";
  const start = toIsoDatePart(rotation.startDate) ?? rotation.startDate;
  const end = toIsoDatePart(rotation.endDate) ?? rotation.endDate;
  if (todayIso < start) return "upcoming";
  if (todayIso > end) return "completed";
  return "ongoing";
}

export const ROTATION_PHASE_LABELS: Record<RotationPhase, string> = {
  upcoming: "Upcoming",
  ongoing: "Ongoing",
  completed: "Completed",
  cancelled: "Cancelled",
};

export const MAX_ROTATION_DAYS = 366;

/** Validates rotation dates and hours. Returns an error message or null. */
export function validateRotationInput(input: {
  startDate: string;
  endDate: string;
  hoursPerDay: number;
  hoursRequired: number;
}): string | null {
  if (!isIsoDate(input.startDate)) return "Start date is not a valid date.";
  if (!isIsoDate(input.endDate)) return "End date is not a valid date.";
  if (input.endDate < input.startDate) return "End date must be on or after the start date.";
  if (dayNumber(input.endDate) - dayNumber(input.startDate) + 1 > MAX_ROTATION_DAYS) {
    return "A rotation cannot run for more than a year.";
  }
  if (!(input.hoursPerDay > 0) || input.hoursPerDay > 24) {
    return "Hours per day must be more than 0 and at most 24.";
  }
  if (!Number.isInteger(input.hoursRequired) || input.hoursRequired < 0 || input.hoursRequired > 5000) {
    return "Required hours must be a whole number between 0 and 5000.";
  }
  return null;
}

/**
 * The hospital MoU must be in force for the whole rotation: it needs an end
 * date on or after the rotation's end, and (if recorded) a start on or before
 * the rotation's start.
 */
export function mouCoversPeriod(
  mouStart: string | null | undefined,
  mouEnd: string | null | undefined,
  startIso: string,
  endIso: string,
): boolean {
  const s = toIsoDatePart(mouStart);
  const e = toIsoDatePart(mouEnd);
  if (!e) return false;
  if (e < endIso) return false;
  if (s && s > startIso) return false;
  return true;
}

// ---- Postings ----------------------------------------------------------------

/**
 * Posting statuses. `completed` is a signed-off posting; `withdrawn` and
 * `cancelled` end a posting early.
 */
export const POSTING_STATUSES = ["active", "completed", "withdrawn", "cancelled"] as const;
export type PostingStatus = (typeof POSTING_STATUSES)[number];

/** Statuses that still hold the student's dates and a ward seat: running and signed-off postings. */
export const OCCUPYING_POSTING_STATUSES = ["active", "completed"] as const;

export function isOccupyingPosting(status: string): boolean {
  return (OCCUPYING_POSTING_STATUSES as readonly string[]).includes(status);
}

export type PostingSpan = {
  postingId: number;
  startDate: string | null;
  endDate: string | null;
  status: string;
};

export function rangesOverlapIso(aStart: string, aEnd: string, bStart: string, bEnd: string): boolean {
  return aStart <= bEnd && bStart <= aEnd;
}

/** First active or completed posting of a student that overlaps the given dates (excluding `ignorePostingId`). */
export function findPostingClash<T extends PostingSpan>(
  existing: readonly T[],
  startIso: string,
  endIso: string,
  ignorePostingId?: number,
): T | null {
  for (const p of existing) {
    if (!isOccupyingPosting(p.status) || p.postingId === ignorePostingId) continue;
    const s = toIsoDatePart(p.startDate);
    const e = toIsoDatePart(p.endDate);
    if (!s || !e) continue;
    if (rangesOverlapIso(s, e, startIso, endIso)) return p;
  }
  return null;
}

/**
 * Highest number of students posted to an area on any single day inside the
 * window. Spans outside the window are ignored.
 */
export function peakOccupancy(
  spans: ReadonlyArray<{ startDate: string | null; endDate: string | null }>,
  windowStart: string,
  windowEnd: string,
): number {
  const events = new Map<number, number>();
  const ws = dayNumber(windowStart);
  const we = dayNumber(windowEnd);
  for (const span of spans) {
    const s0 = toIsoDatePart(span.startDate);
    const e0 = toIsoDatePart(span.endDate);
    if (!s0 || !e0) continue;
    const s = Math.max(dayNumber(s0), ws);
    const e = Math.min(dayNumber(e0), we);
    if (s > e) continue;
    events.set(s, (events.get(s) ?? 0) + 1);
    events.set(e + 1, (events.get(e + 1) ?? 0) - 1);
  }
  let current = 0;
  let peak = 0;
  for (const day of [...events.keys()].sort((a, b) => a - b)) {
    current += events.get(day)!;
    peak = Math.max(peak, current);
  }
  return peak;
}

/** Seats left in an area for the window, given its capacity and the postings already there. */
export function areaSeatsLeft(
  capacity: number,
  spans: ReadonlyArray<{ startDate: string | null; endDate: string | null }>,
  windowStart: string,
  windowEnd: string,
): number {
  return Math.max(0, capacity - peakOccupancy(spans, windowStart, windowEnd));
}

// ---- Duty attendance ---------------------------------------------------------

export type DutyStatusRef = { code: string; countsAsPresent: boolean };

/** Duty attendance can be marked for a date inside the rotation and not in the future. */
export function dutyDateError(
  dateIso: string,
  rotation: { startDate: string; endDate: string },
  todayIso: string,
): string | null {
  if (!isIsoDate(dateIso)) return "Choose a valid duty date.";
  const start = toIsoDatePart(rotation.startDate) ?? rotation.startDate;
  const end = toIsoDatePart(rotation.endDate) ?? rotation.endDate;
  if (dateIso < start || dateIso > end) return "The date is outside this rotation.";
  if (dateIso > todayIso) return "Duty attendance cannot be marked for a future date.";
  return null;
}

/** Hours to record for a duty entry: present statuses default to the rotation's hours per day. */
export function dutyHoursFor(
  status: DutyStatusRef | undefined,
  requestedHours: number | null | undefined,
  hoursPerDay: number,
): number {
  if (!status || !status.countsAsPresent) return 0;
  if (requestedHours == null || !Number.isFinite(requestedHours)) return roundClinicalHours(hoursPerDay);
  return roundClinicalHours(Math.min(24, Math.max(0, requestedHours)));
}

/** Hours completed in a posting: sum of hours on days marked with a present-type status. */
export function postingHoursFromAttendance(
  rows: ReadonlyArray<{ status: string; hours: number | string | null }>,
  presentCodes: ReadonlySet<string>,
): number {
  let total = 0;
  for (const r of rows) {
    if (!presentCodes.has(r.status)) continue;
    total += Number(r.hours) || 0;
  }
  return roundClinicalHours(total);
}

export function summariseDuty(
  rows: ReadonlyArray<{ status: string; hours: number | string | null }>,
  presentCodes: ReadonlySet<string>,
): { daysMarked: number; daysPresent: number; hours: number } {
  let daysPresent = 0;
  for (const r of rows) if (presentCodes.has(r.status)) daysPresent++;
  return {
    daysMarked: rows.length,
    daysPresent,
    hours: postingHoursFromAttendance(rows, presentCodes),
  };
}

// ---- Procedure log book ------------------------------------------------------

export const LOG_STATUSES = ["pending", "verified", "rejected", "cancelled"] as const;
export type LogStatus = (typeof LOG_STATUSES)[number];

export const LOG_STATUS_LABELS: Record<LogStatus, string> = {
  pending: "Awaiting verification",
  verified: "Verified",
  rejected: "Rejected",
  cancelled: "Withdrawn",
};

export function isLogStatus(value: string): value is LogStatus {
  return (LOG_STATUSES as readonly string[]).includes(value);
}

/** Only pending entries can be verified, rejected, or withdrawn by the student. */
export function canReviewLog(status: string): boolean {
  return status === "pending";
}

const PATIENT_REF_RE = /^[A-Za-z0-9 .,/#()-]{1,30}$/;

/**
 * Patient reference must be a bed number or initials — no names, phone
 * numbers, or ID numbers. Returns an error message or null (blank is allowed).
 */
export function patientRefError(value: string | null | undefined): string | null {
  const v = (value ?? "").trim();
  if (!v) return null;
  if (!PATIENT_REF_RE.test(v)) {
    return "Patient reference may only hold a bed number or initials (letters, digits, . / # -), up to 30 characters.";
  }
  if (/\d{6,}/.test(v.replace(/[\s-]/g, ""))) {
    return "Patient reference must not contain phone or ID numbers — use the bed number or initials.";
  }
  if (/[A-Za-z]{4,}/.test(v.replace(/\b(bed|ward|room|no|unit|icu|nicu|picu)\b/gi, ""))) {
    return "Use initials, not the patient's name (e.g. \"Bed 12\" or \"R.K.\").";
  }
  return null;
}

/** A procedure can be logged on a date inside the posting and not in the future. */
export function logDateError(
  dateIso: string,
  posting: { startDate: string | null; endDate: string | null },
  todayIso: string,
): string | null {
  if (!isIsoDate(dateIso)) return "Choose a valid date.";
  if (dateIso > todayIso) return "A procedure cannot be logged for a future date.";
  const s = toIsoDatePart(posting.startDate);
  const e = toIsoDatePart(posting.endDate);
  if ((s && dateIso < s) || (e && dateIso > e)) return "The date is outside this posting.";
  return null;
}

export type ProcedureProgressRow = {
  procedureId: number;
  requiredCount: number;
  verifiedCount: number;
  countedCount: number;
  pendingCount: number;
  remaining: number;
  complete: boolean;
};

/**
 * Progress against required counts. Only verified entries at a level that
 * counts toward the requirement (e.g. "performed") are counted.
 */
export function computeProcedureProgress(
  procedures: ReadonlyArray<{ procedureId: number; requiredCount: number }>,
  logs: ReadonlyArray<{ procedureId: number; status: string; performanceLevel: string | null }>,
  countingLevels: ReadonlySet<string>,
): ProcedureProgressRow[] {
  return procedures.map((p) => {
    let verifiedCount = 0;
    let countedCount = 0;
    let pendingCount = 0;
    for (const l of logs) {
      if (l.procedureId !== p.procedureId) continue;
      if (l.status === "pending") pendingCount++;
      if (l.status !== "verified") continue;
      verifiedCount++;
      if (l.performanceLevel && countingLevels.has(l.performanceLevel)) countedCount++;
    }
    const remaining = Math.max(0, p.requiredCount - countedCount);
    return {
      procedureId: p.procedureId,
      requiredCount: p.requiredCount,
      verifiedCount,
      countedCount,
      pendingCount,
      remaining,
      complete: remaining === 0,
    };
  });
}

// ---- Who may act on a rotation -----------------------------------------------

/**
 * A staff member may act on a rotation when they hold the "any rotation"
 * permission, or the "own rotation" permission and supervise it.
 */
export function canActOnRotation(params: {
  hasAny: boolean;
  hasOwn: boolean;
  staffId: number | null;
  supervisorStaffId: number | null;
}): boolean {
  if (params.hasAny) return true;
  return (
    params.hasOwn &&
    params.staffId != null &&
    params.supervisorStaffId != null &&
    params.staffId === params.supervisorStaffId
  );
}

// ---- Posting completion ------------------------------------------------------

export function indiaDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function hoursText(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export type CompletionProcedure = { name: string; requiredCount: number; countedCount: number };

export type CompletionCheck = {
  /** Why the posting cannot be signed off at all (even with an override), or null. */
  blocker: string | null;
  /** Requirements not met. Completing anyway needs an override with a reason. */
  shortfalls: string[];
  /** Where the course's procedure counts are checked when not at this posting. */
  procedureNote: string | null;
  /** No blocker and no shortfall. */
  ready: boolean;
};

/**
 * Whether a posting can be signed off. It must be active and on or past its
 * last day; it needs its required duty hours, and, when this is the student's
 * last posting for the course, the course's required procedure counts
 * (verified entries at a counting level). `procedures` is null when the counts
 * are checked at a later posting (`deferredTo`) or the rotation names no course.
 */
export function postingCompletionCheck(params: {
  status: string;
  endDate: string | null;
  hoursRequired: number;
  hoursCompleted: number;
  todayIso: string;
  procedures: ReadonlyArray<CompletionProcedure> | null;
  deferredTo?: { areaName: string; endDate: string | null } | null;
  courseCode?: string | null;
  /** Further shortfalls from clinical assessment (evaluation, open case studies). */
  extraShortfalls?: readonly string[];
}): CompletionCheck {
  let blocker: string | null = null;
  if (params.status === "completed") blocker = "This posting is already complete.";
  else if (params.status !== "active") blocker = "Only an active posting can be completed.";
  else {
    const end = toIsoDatePart(params.endDate);
    if (end && end > params.todayIso) {
      blocker = `The posting runs until ${indiaDate(end)}; it can be completed from its last day.`;
    }
  }

  const shortfalls: string[] = [];
  const done = roundClinicalHours(params.hoursCompleted);
  if (done < params.hoursRequired) {
    shortfalls.push(
      `Duty hours ${hoursText(done)} of ${params.hoursRequired} (short by ${hoursText(roundClinicalHours(params.hoursRequired - done))} h)`,
    );
  }
  for (const p of params.procedures ?? []) {
    if (p.countedCount < p.requiredCount) {
      shortfalls.push(`${p.name}: ${p.countedCount} of ${p.requiredCount}`);
    }
  }

  shortfalls.push(...(params.extraShortfalls ?? []));

  let procedureNote: string | null = null;
  if (params.deferredTo) {
    const end = toIsoDatePart(params.deferredTo.endDate);
    procedureNote = `${params.courseCode ?? "Course"} procedure counts are checked at the student's last posting for the course (${params.deferredTo.areaName}${end ? `, ends ${indiaDate(end)}` : ""}).`;
  }

  return { blocker, shortfalls, procedureNote, ready: blocker === null && shortfalls.length === 0 };
}

/**
 * The student's later posting for the same course, if any. A course's required
 * procedure counts are due by the end of its last posting, so earlier postings
 * are signed off on hours alone. Withdrawn and cancelled postings do not count.
 */
export function laterPostingForCourse<
  T extends { postingId: number; courseId: number | null; endDate: string | null; status: string },
>(siblings: readonly T[], current: { postingId: number; courseId: number | null; endDate: string | null }): T | null {
  if (current.courseId == null) return null;
  const end = toIsoDatePart(current.endDate);
  if (!end) return null;
  let latest: T | null = null;
  for (const p of siblings) {
    if (p.postingId === current.postingId || p.courseId !== current.courseId) continue;
    if (!isOccupyingPosting(p.status)) continue;
    const e = toIsoDatePart(p.endDate);
    if (!e || e <= end) continue;
    if (!latest || e > (toIsoDatePart(latest.endDate) ?? "")) latest = p;
  }
  return latest;
}

// ---- Hall ticket: clinical hours shortage ------------------------------------

export type ClinicalHoursShortage = {
  /** Course code, or a label for postings whose rotation names no course. */
  label: string;
  required: number;
  obtained: number;
  percent: number;
};

export const UNLINKED_POSTINGS_LABEL = "Postings with no course";

/**
 * Clinical hours shortages for one student, per course, over postings that
 * ended before `cutoffIso`. Running and future postings are not judged yet.
 * A signed-off (completed) posting counts as fully done, including one an
 * HOD completed with an override. Extra hours in one ward do not cover a
 * shortage in another, so each posting contributes at most its required hours.
 * A course is short when obtained / required is below `minPercent`.
 */
export function clinicalHoursShortages(
  postings: ReadonlyArray<{
    status: string;
    endDate: string | null;
    hoursRequired: number;
    hoursCompleted: number;
    courseCode: string | null;
  }>,
  cutoffIso: string,
  minPercent: number,
): ClinicalHoursShortage[] {
  const min = Math.min(100, Math.max(0, Number.isFinite(minPercent) ? minPercent : 100));
  const groups = new Map<string, { required: number; obtained: number }>();
  for (const p of postings) {
    if (!isOccupyingPosting(p.status)) continue;
    const end = toIsoDatePart(p.endDate);
    if (!end || end >= cutoffIso) continue;
    const required = Math.max(0, p.hoursRequired);
    if (required === 0) continue;
    const obtained = p.status === "completed" ? required : Math.min(required, Math.max(0, p.hoursCompleted));
    const label = p.courseCode ?? UNLINKED_POSTINGS_LABEL;
    const g = groups.get(label) ?? { required: 0, obtained: 0 };
    g.required += required;
    g.obtained = roundClinicalHours(g.obtained + obtained);
    groups.set(label, g);
  }
  const out: ClinicalHoursShortage[] = [];
  for (const [label, g] of groups) {
    const percent = Math.floor((g.obtained / g.required) * 1000) / 10;
    if (percent < min) out.push({ label, required: g.required, obtained: g.obtained, percent });
  }
  return out.sort((a, b) => a.label.localeCompare(b.label));
}

// ---- Hours (C9) integration --------------------------------------------------

/**
 * Which C9 hour component clinical duty hours of a course count toward: the
 * clinical component, or internship when the course only recommends internship hours.
 */
export function clinicalComponentForCourse(
  recommendedByComponentId: Readonly<Record<number, number>>,
  clinicalComponentId: number | null,
  internshipComponentId: number | null,
): number | null {
  const clin = clinicalComponentId != null ? recommendedByComponentId[clinicalComponentId] ?? 0 : 0;
  const intern =
    internshipComponentId != null ? recommendedByComponentId[internshipComponentId] ?? 0 : 0;
  if (clin <= 0 && intern > 0) return internshipComponentId;
  return clinicalComponentId ?? internshipComponentId;
}

// ---- Planning: who may plan for a class, and moving a rotation's dates ---------

/** Whether the user may plan rotations for a batch: any batch, or the ones they coordinate. */
/** Runs rotations of every batch: plans, completes short postings, reopens. */
export const POSTING_MANAGE = "clinical.posting.manage";
/** The same, for batches of departments one heads. */
export const POSTING_DEPARTMENT = "clinical.posting.department";

export function canPlanForBatch(params: {
  hasAny: boolean;
  hasOwn: boolean;
  staffId: number | null;
  coordinatorStaffId: number | null;
}): boolean {
  if (params.hasAny) return true;
  return params.hasOwn && params.staffId != null && params.staffId === params.coordinatorStaffId;
}

/** True when the new dates stay inside the old ones, so no seat, clash or MoU question arises. */
export function isWithinDates(
  inner: { startDate: string; endDate: string },
  outer: { startDate: string; endDate: string },
): boolean {
  return inner.startDate >= outer.startDate && inner.endDate <= outer.endDate;
}

/**
 * Why a rotation cannot move to new dates, or null. Work already recorded
 * (duty, log entries, evaluations, case studies) must stay inside the rotation:
 * it must start on or before `recordedFrom` and end on or after `recordedTo`.
 */
export function rescheduleError(params: {
  status: string;
  current: { startDate: string; endDate: string };
  next: { startDate: string; endDate: string };
  hoursPerDay: number;
  hoursRequired: number;
  recordedFrom: string | null;
  recordedTo: string | null;
}): string | null {
  const { current, next, recordedFrom, recordedTo } = params;
  if (params.status !== "active") return "A cancelled rotation cannot be moved.";
  const invalid = validateRotationInput({
    ...next,
    hoursPerDay: params.hoursPerDay,
    hoursRequired: params.hoursRequired,
  });
  if (invalid) return invalid;
  if (next.startDate === current.startDate && next.endDate === current.endDate) {
    return "These are already the rotation's dates.";
  }
  if (recordedFrom && next.startDate > recordedFrom) {
    return `Work is already recorded on ${indiaDate(recordedFrom)}, so the rotation cannot start after that day.`;
  }
  if (recordedTo && next.endDate < recordedTo) {
    return `Duty or log entries are already recorded on ${indiaDate(recordedTo)}, so the rotation cannot end before that day.`;
  }
  return null;
}

/** Who was emailed about a change of dates. */
export type EmailNotice = {
  /** Why nobody was emailed: switched off, or a rotation that is already over. */
  skipped: "off" | "past" | null;
  students: number;
  studentsWithoutEmail: string[];
  /** `self`: the supervisor made the change; `none`: no supervisor, or their email is switched off. */
  supervisor: "emailed" | "no_email" | "self" | "none";
  /** The supervisor who was replaced, when that is what changed. */
  previousSupervisor?: "emailed" | "no_email" | "self" | "none";
};

export type RotationDetails = {
  /** Labels as people read them; null when not set. */
  shift: string | null;
  supervisor: string | null;
  hoursPerDay: number;
  hoursRequired: number;
};

/** What an edit changed, one line each ("Shift: Evening (was Morning)"); empty when nothing that matters did. */
export function rotationChanges(was: RotationDetails, now: RotationDetails): string[] {
  const rows: Array<[string, string, string]> = [
    ["Shift", was.shift ?? "Not set", now.shift ?? "Not set"],
    ["Hours per day", hoursText(was.hoursPerDay), hoursText(now.hoursPerDay)],
    ["Required hours", hoursText(was.hoursRequired), hoursText(now.hoursRequired)],
    ["Supervisor", was.supervisor ?? "Not assigned", now.supervisor ?? "Not assigned"],
  ];
  return rows.filter(([, a, b]) => a !== b).map(([label, a, b]) => `${label}: ${b} (was ${a})`);
}

/** Joins what two sets of emails about one change say: students from the first, supervisors from the second. */
export function mergeEmailNotices(students: EmailNotice, supervisors: EmailNotice): EmailNotice {
  if (students.skipped === "off") return supervisors;
  if (supervisors.skipped) return students;
  return { ...supervisors, students: students.students, studentsWithoutEmail: students.studentsWithoutEmail };
}

/** "Asha, Binu and the supervisor" */
function andList(items: string[]): string {
  return items.length > 1 ? `${items.slice(0, -1).join(", ")} and ${items.at(-1)}` : items.join("");
}

/** One or two sentences for the person who made the change, or "" when there is nothing to say. */
export function emailNoticeText(n: EmailNotice | null): string {
  if (!n || n.skipped === "off") return "";
  if (n.skipped === "past") return "Nobody was emailed because the rotation is already over.";
  const sent = [
    n.students ? `${n.students} student${n.students === 1 ? "" : "s"}` : "",
    n.supervisor === "emailed" ? "the supervisor" : "",
    n.previousSupervisor === "emailed" ? "the previous supervisor" : "",
  ].filter(Boolean);
  const names = n.studentsWithoutEmail;
  const missing = [
    ...(names.length > 3 ? [...names.slice(0, 3), `${names.length - 3} more student${names.length === 4 ? "" : "s"}`] : names),
    ...(n.supervisor === "no_email" ? ["the supervisor"] : []),
    ...(n.previousSupervisor === "no_email" ? ["the previous supervisor"] : []),
  ];
  return [
    sent.length ? `Emailing ${andList(sent)}.` : "",
    missing.length ? `No email address for ${andList(missing)}; please tell them yourself.` : "",
  ]
    .filter(Boolean)
    .join(" ");
}
