/**
 * Pure exam rules (no database): status changes, mark validation, paper and
 * exam outcomes, hall-ticket blocks, re-evaluation windows, marksheet serials
 * and the year-wise result used by the docbook.
 */

import { resolveDivisionRule, resolveGradeBand, type DivisionRuleInput, type GradeBandInput } from "@/lib/curriculum-calc";

export const EXAM_KINDS = ["internal", "final", "supplementary"] as const;
export type ExamKind = (typeof EXAM_KINDS)[number];

export const EXAM_KIND_LABELS: Record<ExamKind, string> = {
  internal: "Internal",
  final: "Final",
  supplementary: "Supplementary",
};

export const EXAM_STATUSES = ["draft", "scheduled", "ongoing", "published", "cancelled"] as const;
export type ExamStatus = (typeof EXAM_STATUSES)[number];

export const EXAM_STATUS_LABELS: Record<ExamStatus, string> = {
  draft: "Draft",
  scheduled: "Scheduled",
  ongoing: "Results withdrawn",
  published: "Published",
  cancelled: "Cancelled",
};

/** Not on: a draft is seen only by those who prepare it, and stops no classes. */
export const EXAM_NOT_ON: readonly ExamStatus[] = ["draft", "cancelled"];

export function isExamKind(v: unknown): v is ExamKind {
  return typeof v === "string" && (EXAM_KINDS as readonly string[]).includes(v);
}

/** Who enters the marks: the subject teachers, or the exam office from the result of the university or board. */
export const MARKS_BY = ["teachers", "office"] as const;
export type MarksBy = (typeof MARKS_BY)[number];

export function isExamStatus(v: unknown): v is ExamStatus {
  return typeof v === "string" && (EXAM_STATUSES as readonly string[]).includes(v);
}

export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

/**
 * Why a manual status change is refused, or null when it is allowed.
 * Publishing has its own action (it computes results), so `published` is not a
 * manual target. Unpublishing (published → ongoing) needs a reason.
 */
export function examStatusChangeError(from: string, to: string, reason?: string | null): string | null {
  if (from === to) return "The exam already has that status.";
  if (from === "draft" && to === "scheduled") return "Use Publish schedule.";
  const allowed: Record<string, string[]> = {
    draft: ["cancelled"],
    scheduled: ["cancelled"],
    ongoing: ["cancelled"],
    published: ["ongoing"],
    cancelled: ["draft"],
  };
  if (to === "published") return "Use Publish results to publish an exam.";
  if (!(allowed[from] ?? []).includes(to)) return `An exam that is ${from} cannot be moved to ${to}.`;
  if (from === "published" && (!reason || reason.trim().length < 5)) {
    return "Give a reason (at least 5 characters) for withdrawing published results.";
  }
  return null;
}

/** An exam begins by itself on the day of its first paper; "ongoing" is one whose results were withdrawn. */
export function examStarted(e: { status: string; startDate: string | null }, today: string): boolean {
  return e.status === "ongoing" || (e.status === "scheduled" && e.startDate !== null && today >= e.startDate);
}

/** Why marks can't be entered or changed now. They can from the day of the paper until they are submitted. */
export function markEntryBlockReason(p: {
  examStatus: string;
  examDate: string | null;
  today: string;
  paperLocked: boolean;
  paperActive: boolean;
}): string | null {
  if (!p.paperActive) return "This paper has been taken out of the exam.";
  if (p.examStatus === "published") return "The results are published.";
  if (p.examStatus === "cancelled") return "The exam is cancelled.";
  if (p.examStatus === "draft") return "The exam schedule is not published yet.";
  if (p.paperLocked) return "The marks are submitted.";
  if (p.examDate && p.today < p.examDate) return `Marks can be entered from ${ddmmyyyy(p.examDate)}, the day of the paper.`;
  return null;
}

// ---- Result statuses, hall-ticket gate and withheld results ----------------------

/**
 * Stored in result.status. `not_permitted`: the student was on the roster of a
 * final or supplementary exam but their hall ticket was not issued, so they
 * did not sit it. "Withheld" is not a status: it is a hold on top of the
 * computed result (result.withheld_at), so releasing it restores the outcome.
 */
export const RESULT_STATUSES = ["pass", "fail", "absent", "not_permitted"] as const;
export type ResultStatus = (typeof RESULT_STATUSES)[number];

export const RESULT_STATUS_LABELS: Record<ResultStatus | "withheld", string> = {
  pass: "Pass",
  fail: "Fail",
  absent: "Absent",
  not_permitted: "Not permitted",
  withheld: "Withheld",
};

/** Results that get a marksheet: the student sat at least one paper and the result is not withheld. */
export function resultGetsMarksheet(status: string, withheld: boolean): boolean {
  return !withheld && status !== "absent" && status !== "not_permitted";
}

export type HallTicketState = "issued" | "held" | "none";

export function hallTicketState(ticket: { isEligible: number | boolean } | null | undefined): HallTicketState {
  if (!ticket) return "none";
  return ticket.isEligible === 1 || ticket.isEligible === true ? "issued" : "held";
}

/**
 * Whether a student may have marks in a paper. Exams without hall tickets let
 * everyone on the roster sit; the others need an issued ticket.
 */
export function sitsWithTicket(params: { hallTickets: boolean; ticket: HallTicketState }): { permitted: true } | { permitted: false; reason: string } {
  if (!params.hallTickets || params.ticket === "issued") return { permitted: true };
  return {
    permitted: false,
    reason: params.ticket === "held" ? "Hall ticket held back, so the student may not sit this exam." : "No hall ticket has been generated for this student.",
  };
}

const listNames = (names: readonly string[]) => `${names.slice(0, 5).join(", ")}${names.length > 5 ? ", …" : ""}`;

/**
 * The marks of an exam with hall tickets are submitted, and its results published,
 * only when every student on its roster has been checked for a hall ticket (issued
 * or held back). `unchecked` names the students with no ticket row.
 */
export function uncheckedTicketsError(params: { hallTickets: boolean; unchecked: readonly string[]; action: "publish" | "lock" }): string | null {
  if (!params.hallTickets || params.unchecked.length === 0) return null;
  const n = params.unchecked.length;
  const verb = params.action === "publish" ? "publishing" : "submitting the marks";
  return `${n} student${n === 1 ? " has" : "s have"} not been checked for a hall ticket (${listNames(params.unchecked)}). Generate or re-check hall tickets before ${verb}.`;
}

/**
 * Before publishing a final or supplementary exam, every locked paper must match
 * the hall tickets as they are now: a ticket issued after the paper was locked
 * leaves that student without marks, and a ticket held back after marks went in
 * leaves marks the student should not have. Either way the paper must be
 * unlocked and corrected. Null when every paper is consistent.
 */
export function lockedPaperTicketError(
  papers: ReadonlyArray<{ label: string; students: ReadonlyArray<{ name: string; ticket: HallTicketState; hasMark: boolean }> }>,
): string | null {
  const missing: string[] = [];
  const stray: string[] = [];
  for (const p of papers) {
    const noMarks = p.students.filter((s) => s.ticket === "issued" && !s.hasMark).map((s) => s.name);
    const extra = p.students.filter((s) => s.ticket !== "issued" && s.hasMark).map((s) => s.name);
    if (noMarks.length) missing.push(`${p.label}: ${listNames(noMarks)}`);
    if (extra.length) stray.push(`${p.label}: ${listNames(extra)}`);
  }
  if (!missing.length && !stray.length) return null;
  const parts: string[] = [];
  if (missing.length) parts.push(`Hall ticket issued but no marks (issued after they were submitted?) — ${missing.slice(0, 4).join("; ")}.`);
  if (stray.length) parts.push(`Marks entered but the hall ticket is held back — ${stray.slice(0, 4).join("; ")}.`);
  return `Send these papers back for correction before publishing. ${parts.join(" ")}`;
}

/**
 * On re-check, an issued ticket stays issued when the exam cell issued it by
 * override, or when the exam has begun (the student may be sitting papers; a new shortfall is shown but does not take the ticket back).
 */
export function keepsIssuedTicket(params: { started: boolean; current: { isEligible: number | boolean; overrideBy: number | null } | null }): boolean {
  const c = params.current;
  if (!c) return false;
  if (c.overrideBy != null) return true;
  return params.started && hallTicketState(c) === "issued";
}

/** Why a result cannot be withheld now, or null. */
export function withholdResultError(params: { examStatus: string; resultStatus: string; withheld: boolean; reason: string | null | undefined }): string | null {
  if (params.examStatus === "cancelled") return "The exam is cancelled.";
  if (params.withheld) return "This result is already on hold.";
  if (params.resultStatus === "not_permitted") return "The student did not sit this exam, so there is no result to withhold.";
  const reason = params.reason?.trim() ?? "";
  if (reason.length < 5) return "Give a reason (at least 5 characters) for withholding the result.";
  if (reason.length > 255) return "Keep the reason under 255 characters.";
  return null;
}

/** Why a withheld result cannot be released now, or null. */
export function releaseResultError(params: { examStatus: string; withheld: boolean; reason: string | null | undefined }): string | null {
  if (!params.withheld) return "This result is not on hold.";
  if (params.examStatus === "cancelled") return "The exam is cancelled.";
  const reason = params.reason?.trim() ?? "";
  if (reason.length < 5) return "Say why the result is being released (at least 5 characters).";
  if (reason.length > 255) return "Keep the note under 255 characters.";
  return null;
}

export type MarkInput = { raw: string; absent: boolean };
export type ParsedMark =
  | { kind: "blank" }
  | { kind: "absent" }
  | { kind: "marks"; marks: number }
  | { kind: "error"; message: string };

/** Parse one cell of the mark sheet. Absent wins over any number typed. */
export function parseMarkEntry(input: MarkInput, maxMarks: number): ParsedMark {
  if (input.absent) return { kind: "absent" };
  const raw = input.raw.trim();
  if (raw === "") return { kind: "blank" };
  if (/^(ab|a)$/i.test(raw)) return { kind: "absent" };
  if (!/^\d+(\.\d{1,2})?$/.test(raw)) return { kind: "error", message: `"${raw}" is not a valid mark (use a number with up to 2 decimals).` };
  const marks = Number(raw);
  if (marks > maxMarks) return { kind: "error", message: `${raw} is more than the maximum of ${maxMarks}.` };
  return { kind: "marks", marks };
}

export type PaperMark = {
  marks: number | null;
  absent: boolean;
  maxMarks: number;
  passMarks: number;
};

export type PaperOutcome = "pass" | "fail" | "absent" | "pending";

export function paperOutcome(p: PaperMark): PaperOutcome {
  if (p.absent) return "absent";
  if (p.marks == null) return "pending";
  return p.marks >= p.passMarks ? "pass" : "fail";
}

/** A category with pass marks of its own. */
export type CategoryPass = { label: string; pct: number };

/** The pass percentage kept with a category; null when the paper's own pass marks count. */
export function categoryPassPercent(extra: unknown): number | null {
  const e = typeof extra === "string" ? safeJson(extra) : extra;
  const v = Number((e as Record<string, unknown> | null)?.pass_percent ?? NaN);
  return Number.isFinite(v) && v > 0 && v <= 100 ? v : null;
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

/** What a student has to reach: the paper's pass marks, or less when their category has a lower percentage (rounded up). */
export function passMarksFor(paper: { maxMarks: number; passMarks: number }, pct: number | null): number {
  return pct === null ? paper.passMarks : Math.min(paper.passMarks, Math.ceil(round2((paper.maxMarks * pct) / 100)));
}

/** "38, OBC 30, SC and ST 27": the pass marks of a paper for everybody who reads them. */
export function passMarksText(paper: { maxMarks: number; passMarks: number }, categories: readonly CategoryPass[]): string {
  const by = new Map<number, string[]>();
  for (const c of categories) {
    const m = passMarksFor(paper, c.pct);
    if (m < paper.passMarks) by.set(m, [...(by.get(m) ?? []), c.label]);
  }
  return [String(paper.passMarks), ...[...by].map(([m, labels]) => `${labels.join(" and ")} ${m}`)].join(", ");
}

/** "Pass marks: OBC 40%, SC and ST 36%.", for a table of several papers; null when everybody has the same. */
export function categoryPassNote(categories: readonly CategoryPass[]): string | null {
  const by = new Map<number, string[]>();
  for (const c of categories) by.set(c.pct, [...(by.get(c.pct) ?? []), c.label]);
  return by.size ? `Pass marks: ${[...by].map(([pct, labels]) => `${labels.join(" and ")} ${pct}%`).join(", ")}.` : null;
}

/** A paper the student may sit again in a supplementary exam. */
export function needsSupplementary(p: PaperMark): boolean {
  const o = paperOutcome(p);
  return o === "fail" || o === "absent";
}

export type ExamResultCalc<G> = {
  total: number;
  max: number;
  pct: number;
  grade: G | null;
  status: "pass" | "fail" | "absent";
  failedPapers: number;
  pendingPapers: number;
};

/**
 * One student's result across the papers they sat in an exam. Absent in every
 * paper → absent; any paper failed or missed → fail; otherwise pass.
 * Percentage is rounded to 2 dp before the grade band is looked up, so values
 * such as 89.995 cannot fall into the gap between bands. Only a pass has a grade.
 */
export function computeExamResult<G extends GradeBandInput>(papers: readonly PaperMark[], bands: readonly G[]): ExamResultCalc<G> {
  let total = 0;
  let max = 0;
  let failed = 0;
  let pending = 0;
  let absent = 0;
  for (const p of papers) {
    max += p.maxMarks;
    const o = paperOutcome(p);
    if (o === "pending") pending += 1;
    if (o === "absent") absent += 1;
    if (o === "fail" || o === "absent" || o === "pending") failed += 1;
    if (!p.absent && p.marks != null) total += p.marks;
  }
  total = round2(total);
  const pct = max > 0 ? round2((total / max) * 100) : 0;
  const status = papers.length > 0 && absent === papers.length ? "absent" : failed > 0 ? "fail" : "pass";
  return {
    total,
    max,
    pct,
    grade: status === "pass" ? resolveGradeBand(pct, bands) : null,
    status,
    failedPapers: failed,
    pendingPapers: pending,
  };
}

/** Start of the dues reason in a hall ticket's block reason; the fees office looks for it. */
export const DUES_BLOCK_PREFIX = "Overdue fees of";
/** Separator between reasons stored in hall_ticket.block_reason. */
export const BLOCK_REASON_SEPARATOR = " · ";

/** The separate reasons stored in one block_reason. */
export function splitBlockReasons(blockReason: string | null | undefined): string[] {
  return (blockReason ?? "")
    .split(BLOCK_REASON_SEPARATOR)
    .map((r) => r.trim())
    .filter(Boolean);
}

/**
 * How the fees office may act on a held-back ticket: `dues` when unpaid fees are
 * one of the reasons (with the other reasons, which only the exam cell can deal
 * with), or null when fees are not a reason at all.
 */
export function duesHold(blockReason: string | null | undefined): { other: string[] } | null {
  const reasons = splitBlockReasons(blockReason);
  if (!reasons.some((r) => r.startsWith(DUES_BLOCK_PREFIX))) return null;
  return { other: reasons.filter((r) => !r.startsWith(DUES_BLOCK_PREFIX)) };
}

/** A punishment: lifted only by cancelling the discipline case. */
const BAN_BLOCK_PREFIX = "Not allowed to sit exams";
export const banReason = (caseNo: string) => `${BAN_BLOCK_PREFIX} (${caseNo})`;
export const isBanReason = (reason: string) => reason.startsWith(BAN_BLOCK_PREFIX);
export const banHold = (blockReason: string | null | undefined) => splitBlockReasons(blockReason).some(isBanReason);

/** Why a hall ticket is held back. Empty means the student may sit. */
export function hallTicketBlockReasons(params: {
  blockOnAttendance: boolean;
  attendanceEligible: boolean;
  attendanceReasons: readonly string[];
  blockOnDues: boolean;
  overdue: number;
  duesTolerance: number;
  /** Optional so older callers keep working; C16 clinical duty hours per course. */
  blockOnClinicalHours?: boolean;
  clinicalShortages?: ReadonlyArray<{ label: string; required: number; obtained: number; percent: number }>;
  clinicalMinPercent?: number;
}): string[] {
  const out: string[] = [];
  if (params.blockOnAttendance && !params.attendanceEligible) {
    out.push(params.attendanceReasons.length ? `Attendance: ${params.attendanceReasons.join("; ")}` : "Attendance below the required level");
  }
  if (params.blockOnDues && params.overdue > params.duesTolerance) {
    out.push(`${DUES_BLOCK_PREFIX} ₹${params.overdue.toFixed(2)}`);
  }
  if (params.blockOnClinicalHours && params.clinicalShortages?.length) {
    const h = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1));
    const parts = params.clinicalShortages.map((s) => `${s.label} ${h(s.obtained)}/${h(s.required)} h (${s.percent}%)`);
    out.push(`Clinical hours below ${params.clinicalMinPercent ?? 100}%: ${parts.join("; ")}`);
  }
  return out;
}

/**
 * Clinical postings that end before this date are judged for a hall ticket:
 * the exam's first day, or today when that is earlier (a posting still running
 * now may yet make up its hours; re-checking later picks it up).
 */
export function clinicalHoursCutoff(examStartIso: string | null | undefined, todayIso: string): string {
  const start = examStartIso ? examStartIso.slice(0, 10) : null;
  return start && start < todayIso ? start : todayIso;
}

/** Whether the college gives a hall ticket: as chosen for the exam, else for final and supplementary exams. */
export function hasHallTickets(e: { kind: string; hallTicket: number | null | undefined }): boolean {
  return e.hallTicket == null ? e.kind === "final" || e.kind === "supplementary" : e.hallTicket === 1;
}

export function kindAllowsReevaluation(kind: string): boolean {
  return kind === "final" || kind === "supplementary";
}

/** ISO date `days` after `iso` (calendar arithmetic, no time zone). */
export function addIsoDays(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Re-evaluation requests are accepted from publication until `windowDays` later (inclusive). */
export function reevaluationWindow(params: { publishedOn: string | null; windowDays: number; today: string }): {
  open: boolean;
  closesOn: string | null;
} {
  if (!params.publishedOn) return { open: false, closesOn: null };
  const closesOn = addIsoDays(params.publishedOn, Math.max(0, Math.floor(params.windowDays)));
  return { open: params.today >= params.publishedOn && params.today <= closesOn, closesOn };
}

/** Outcome of a re-evaluation decision given the new marks. */
export function reevaluationDecision(params: {
  oldMarks: number | null;
  newMarks: number;
  maxMarks: number;
}): { status: "changed" | "unchanged" } | { error: string } {
  if (!Number.isFinite(params.newMarks) || params.newMarks < 0) return { error: "Enter the marks after review." };
  if (params.newMarks > params.maxMarks) return { error: `Marks cannot exceed the maximum of ${params.maxMarks}.` };
  if (Math.abs(round2(params.newMarks) - params.newMarks) > 1e-9) return { error: "Use at most 2 decimals." };
  return { status: params.oldMarks != null && round2(params.oldMarks) === round2(params.newMarks) ? "unchanged" : "changed" };
}

/**
 * The paper's teacher re-checks the script and proposes marks; the exam cell
 * decides afterwards. Only while the request is pending; a note is required
 * when the proposed marks differ from the original.
 */
export function checkTeacherReview(params: {
  requestStatus: string;
  teachesPaper: boolean;
  oldMarks: number | null;
  reviewMarks: number;
  maxMarks: number;
  remarks: string | null;
}): { ok: true; changed: boolean } | { error: string } {
  if (!params.teachesPaper) return { error: "You can only review re-evaluation requests on papers you teach." };
  if (params.requestStatus !== "pending") return { error: "The exam office has already decided this request." };
  const verdict = reevaluationDecision({ oldMarks: params.oldMarks, newMarks: params.reviewMarks, maxMarks: params.maxMarks });
  if ("error" in verdict) return verdict;
  const changed = verdict.status === "changed";
  const note = params.remarks?.trim() ?? "";
  if (changed && note.length < 5) return { error: "Explain the change in marks (at least 5 characters)." };
  if (note.length > 500) return { error: "Keep the note under 500 characters." };
  return { ok: true, changed };
}

/** Fill a numbering pattern: {YEAR}, {YY}, {SEQn}. */
export function formatSerial(pattern: string, year: number, seq: number): string {
  return (pattern.trim() || "MS-{YEAR}-{SEQ5}")
    .replaceAll("{YEAR}", String(year))
    .replaceAll("{YY}", String(year).slice(-2))
    .replace(/\{SEQ(\d*)\}/g, (_m, d: string) => String(seq).padStart(d ? Number(d) : 5, "0"));
}

// ---- Year result (docbook parts 6 and 7) -----------------------------------------

export type YearComponent = { componentId: number; label: string; maxMarks: number; passMarks: number };
export type YearCourse = { courseId: number; code: string; title: string; components: readonly YearComponent[] };

/** A published mark for one component. Later publications replace earlier ones. */
export type PublishedMark = {
  courseId: number;
  componentId: number;
  /** The marks are the total of the paper and this internal part, as a board gives them. */
  internalId?: number | null;
  examId: number;
  examName: string;
  kind: string;
  publishedOn: string;
  marks: number | null;
  absent: boolean;
  maxMarks: number;
  passMarks: number;
};

export type YearComponentLine = YearComponent & {
  mark: PublishedMark | null;
  outcome: PaperOutcome;
  /** Passed or not through one total for the paper with its internal marks; its own marks may not be known. */
  inTotal: boolean;
  /** That total as the board gave it, on the paper itself. */
  paperTotal?: number | null;
};

export type YearCourseLine = {
  courseId: number;
  code: string;
  title: string;
  components: YearComponentLine[];
  total: number;
  max: number;
  pct: number | null;
  grade: string | null;
  status: "pass" | "fail" | "incomplete";
};

export type YearResult = {
  courses: YearCourseLine[];
  total: number;
  max: number;
  pct: number | null;
  division: string | null;
  status: "pass" | "fail" | "incomplete";
  failedCourses: number;
  missingComponents: number;
};

function laterMark(a: PublishedMark, b: PublishedMark): PublishedMark {
  if (a.publishedOn !== b.publishedOn) return a.publishedOn > b.publishedOn ? a : b;
  return a.examId > b.examId ? a : b;
}

/**
 * A programme year's result from the curriculum (every course and its
 * assessment components) and the published marks. For each component the most
 * recently published mark counts, so a supplementary pass replaces the
 * original fail. A course passes only when every component passes; the year
 * is incomplete while any component has no published mark.
 *
 * A board may give one total for a paper with its internal marks (69 of 100).
 * That total decides about both parts and is what counts; each part shows its
 * own marks only when the internal marks are known here too.
 */
export function buildYearResult(params: {
  courses: readonly YearCourse[];
  marks: readonly PublishedMark[];
  bands: readonly GradeBandInput[];
  divisions: readonly DivisionRuleInput[];
}): YearResult {
  const best = new Map<string, PublishedMark>();
  for (const m of params.marks) {
    const key = `${m.courseId}:${m.componentId}`;
    const cur = best.get(key);
    best.set(key, cur ? laterMark(cur, m) : m);
  }

  let yearTotal = 0;
  let yearMax = 0;
  let failedCourses = 0;
  let missing = 0;
  const courses: YearCourseLine[] = params.courses.map((c) => {
    let total = 0;
    let max = 0;
    let anyFail = false;
    let anyMissing = false;
    const own = (id: number) => best.get(`${c.courseId}:${id}`) ?? null;
    // Totals by the internal part they include.
    const totals = new Map(
      c.components.flatMap((comp) => {
        const m = own(comp.componentId);
        return m?.internalId != null && c.components.some((x) => x.componentId === m.internalId) ? [[m.internalId, m] as const] : [];
      }),
    );
    const components: YearComponentLine[] = c.components.map((comp) => {
      const mark = own(comp.componentId);
      const included = totals.get(comp.componentId);
      if (included) return { ...comp, mark, outcome: paperOutcome(mark ?? included), inTotal: true };
      if (mark?.internalId != null && totals.get(mark.internalId) === mark) {
        const outcome = paperOutcome(mark);
        if (outcome !== "pass") anyFail = true;
        if (!mark.absent && mark.marks != null) total += mark.marks;
        max += mark.maxMarks;
        const internal = own(mark.internalId);
        const rest = mark.marks != null && internal?.marks != null && !internal.absent ? round2(mark.marks - internal.marks) : null;
        const marks = rest !== null && rest >= 0 && rest <= comp.maxMarks ? rest : null;
        return { ...comp, mark: { ...mark, marks, maxMarks: comp.maxMarks, passMarks: comp.passMarks }, outcome, inTotal: true, paperTotal: mark.marks };
      }
      const maxMarks = mark?.maxMarks ?? comp.maxMarks;
      const outcome: PaperOutcome = mark ? paperOutcome(mark) : "pending";
      if (!mark) {
        anyMissing = true;
        missing += 1;
      } else {
        if (outcome !== "pass") anyFail = true;
        if (!mark.absent && mark.marks != null) total += mark.marks;
      }
      max += maxMarks;
      return { ...comp, maxMarks, mark, outcome, inTotal: false };
    });
    total = round2(total);
    const status = anyFail ? "fail" : anyMissing ? "incomplete" : "pass";
    if (status === "fail") failedCourses += 1;
    const pct = !anyMissing && max > 0 ? round2((total / max) * 100) : null;
    yearTotal += total;
    yearMax += max;
    return {
      courseId: c.courseId,
      code: c.code,
      title: c.title,
      components,
      total,
      max,
      pct,
      grade: status === "pass" && pct != null ? resolveGradeBand(pct, params.bands)?.grade ?? null : null,
      status,
    };
  });

  const status = failedCourses > 0 ? "fail" : missing > 0 || courses.length === 0 ? "incomplete" : "pass";
  const pct = missing === 0 && yearMax > 0 ? round2((yearTotal / yearMax) * 100) : null;
  return {
    courses,
    total: round2(yearTotal),
    max: yearMax,
    pct,
    division: status === "pass" && pct != null ? resolveDivisionRule(pct, params.divisions)?.label ?? null : null,
    status,
    failedCourses,
    missingComponents: missing,
  };
}

// ---- Emails to students ------------------------------------------------------

/** dd/mm/yyyy */
function ddmmyyyy(iso: string): string {
  const [y, m, d] = iso.slice(0, 10).split("-");
  return `${d}/${m}/${y}`;
}

/** "10/03/2027 to 20/03/2027", "From 10/03/2027", or "Dates to be announced". */
export function examDatesText(start: string | null, end: string | null): string {
  if (start && end) return start === end ? ddmmyyyy(start) : `${ddmmyyyy(start)} to ${ddmmyyyy(end)}`;
  if (start) return `From ${ddmmyyyy(start)}`;
  if (end) return `Until ${ddmmyyyy(end)}`;
  return "Dates to be announced";
}

const papersText = (n: number) => `${n} paper${n === 1 ? "" : "s"}`;

/**
 * The result line and what the student can do next, for the "results published"
 * and "result released" emails. `reevaluationClosesOn` is the last day to ask for
 * re-evaluation, or null when it cannot be asked (internal exam, window over).
 */
export function resultEmailLines(params: {
  status: string;
  percentage: number | null;
  grade: string | null;
  failedPapers: number;
  examKind: string;
  reevaluationClosesOn: string | null;
}): { outcome: string; nextStep: string } {
  const pct = params.percentage == null ? null : `${params.percentage.toFixed(2)}%`;
  const scored = [pct, params.grade ? `grade ${params.grade}` : null].filter(Boolean).join(", ");
  const reeval =
    params.reevaluationClosesOn && kindAllowsReevaluation(params.examKind)
      ? `You can ask for re-totalling or re-evaluation until ${ddmmyyyy(params.reevaluationClosesOn)}.`
      : null;
  // Supplementary exams are created from final exams, and a supplementary paper can be failed again.
  const supp = params.examKind === "final" || params.examKind === "supplementary";
  const suppLine = (what: string) => (supp ? `You can register for the supplementary exam for ${what} once it is announced.` : null);
  let outcome: string;
  const next: (string | null)[] = [];
  switch (params.status) {
    case "pass":
      outcome = scored ? `Pass (${scored})` : "Pass";
      next.push(reeval);
      break;
    case "fail":
      outcome = `Fail: ${papersText(params.failedPapers)} not cleared${scored ? ` (${scored})` : ""}`;
      next.push(reeval, suppLine("the papers you did not clear"));
      break;
    case "absent":
      outcome = "Absent";
      next.push(suppLine("the papers you missed"));
      break;
    case "not_permitted":
      outcome = "Not permitted to sit (your hall ticket was not issued)";
      next.push(suppLine("these papers"));
      break;
    default:
      outcome = RESULT_STATUS_LABELS[params.status as ResultStatus] ?? params.status;
  }
  return { outcome, nextStep: next.filter(Boolean).join(" ") };
}

/** Which email a hall-ticket change sends: only when the student's state actually changes. */
export function hallTicketEmailEvent(before: HallTicketState, after: HallTicketState): "issued" | "held" | null {
  if (before === after) return null;
  if (after === "issued") return "issued";
  if (after === "held") return "held";
  return null;
}

/** What a held-back student should do, from the stored reasons. */
export function heldTicketNextStep(blockReason: string | null | undefined): string {
  const dues = duesHold(blockReason);
  if (!dues) return "Ask the exam office about the reasons above.";
  const pay = "Pay the overdue fees at the fees office or online. Your hall ticket is issued automatically once the fees are cleared";
  return dues.other.length ? `${pay} and the other reasons are resolved; ask the exam office about those.` : `${pay}.`;
}

/** Who was emailed, for the person who made the change. */
export type ExamEmailNotice = {
  /** `off`: the setting or this email's template is switched off. */
  skipped: "off" | null;
  emailed: number;
  withoutEmail: string[];
};

/** " Emailed 3 students." / " No email address for: A, B." / " 7 students have no email address." — empty when nothing is worth saying. */
export function examEmailNote(notice: ExamEmailNotice | null | undefined): string {
  if (!notice || notice.skipped) return "";
  const parts: string[] = [];
  if (notice.emailed > 0) parts.push(`Emailed ${notice.emailed} student${notice.emailed === 1 ? "" : "s"}.`);
  if (notice.withoutEmail.length) {
    const names = notice.withoutEmail;
    parts.push(names.length > 3 ? `${names.length} students have no email address.` : `No email address for: ${names.join(", ")}.`);
  }
  return parts.length ? ` ${parts.join(" ")}` : "";
}
