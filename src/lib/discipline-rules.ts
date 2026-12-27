/**
 * Rules of a discipline case (no database): reported → the student explains →
 * decided → closed. Small warnings can be given at once; whatever costs money or
 * keeps a student out needs the student's explanation first, or a missed date.
 */
import { isValidIsoDate } from "./leave-rules";
import type { XlsxCell, XlsxSheet } from "./xlsx-write";

export const CASE_STATUSES = ["reported", "asked", "answered", "decided", "closed", "dismissed", "cancelled", "taken_back"] as const;
export type CaseStatus = (typeof CASE_STATUSES)[number];

export const CASE_STATUS_LABELS: Record<CaseStatus, string> = {
  reported: "New",
  asked: "Asked the student",
  answered: "Student explained",
  decided: "Decided",
  closed: "Closed",
  dismissed: "No punishment",
  cancelled: "Cancelled",
  taken_back: "Taken back",
};
export const isCaseStatus = (s: string): s is CaseStatus => (CASE_STATUSES as readonly string[]).includes(s);
export const isOpenCase = (s: string) => s === "reported" || s === "asked" || s === "answered";
/** A punishment stands: also after the student has read it. */
export const isPunished = (s: string) => s === "decided" || s === "closed";

/** What a punishment does; chosen for each one under Settings → Dropdown lists. */
export type Punishment = { valueId: number; code: string; label: string; fine: boolean; suspension: boolean; examBan: boolean; removal: boolean };
export const needsExplanation = (t: Pick<Punishment, "fine" | "suspension" | "examBan" | "removal">) => t.fine || t.suspension || t.examBan || t.removal;

/** The student explained, or let the day go by. */
export const wasHeard = (c: { status: string; answerBy: string | null }, today: string) => c.status === "answered" || (c.status === "asked" && c.answerBy !== null && c.answerBy < today);
/** Waits for the Principal, not for the student. */
export const waitsForUs = (c: { status: string; answerBy: string | null }, today: string) => c.status === "reported" || wasHeard(c, today);

export type StaffStep = "ask" | "type_answer" | "decide" | "dismiss" | "change" | "note" | "letter_given" | "cancel" | "take_back";
const FROM: Record<StaffStep, readonly CaseStatus[]> = {
  ask: ["reported", "asked"],
  type_answer: ["reported", "asked"],
  decide: ["reported", "asked", "answered"],
  dismiss: ["reported", "asked", "answered"],
  change: ["reported", "asked", "answered"],
  note: CASE_STATUSES.filter((s) => s !== "taken_back"),
  letter_given: ["decided"],
  cancel: ["decided", "closed"],
  take_back: ["reported"],
};
export const canStep = (step: StaffStep, status: string) => isCaseStatus(status) && FROM[step].includes(status);

/** Who may open a case: `all` its whole story, `own` only what they reported and what came of it. */
export type CaseViewer = { userId: number; view: boolean; decide: boolean; cancel: boolean; report: boolean };
export function caseView(v: CaseViewer, c: { reportedBy: number; studentUserId: number | null }): "all" | "own" | "none" {
  if (c.studentUserId === v.userId) return "none";
  if (v.view || v.decide || v.cancel) return "all";
  return c.reportedBy === v.userId ? "own" : "none";
}
export const mayStep = (v: CaseViewer, step: StaffStep, c: { reportedBy: number; studentUserId: number | null }) =>
  c.studentUserId === v.userId ? false : step === "take_back" ? c.reportedBy === v.userId : step === "cancel" ? v.cancel : v.decide;

const longEnough = (text: string, least: number, most: number, what: string) =>
  text.trim().length < least ? `${what} is too short.` : text.length > most ? `${what} is too long.` : null;

export function reportError(x: { title: string; description: string; happenedOn: string; today: string; files: number }): string | null {
  if (!isValidIsoDate(x.happenedOn)) return "Choose the day it happened.";
  if (x.happenedOn > x.today) return "The day it happened can't be in the future.";
  if (Number(x.today.slice(0, 4)) - Number(x.happenedOn.slice(0, 4)) > 2) return "The day it happened is years ago. Check it.";
  if (x.files > 3) return "Add up to 3 photos.";
  return longEnough(x.title, 5, 200, "What happened") ?? longEnough(x.description, 10, 5000, "The description");
}

export function askError(x: { text: string; answerBy: string; today: string }): string | null {
  if (!isValidIsoDate(x.answerBy)) return "Choose the last day to explain.";
  if (x.answerBy < x.today) return "The last day to explain can't be a day that is over.";
  if (Date.parse(x.answerBy) - Date.parse(x.today) > 92 * 86_400_000) return "The last day to explain is more than three months away. Check it.";
  return longEnough(x.text, 10, 5000, "What the student reads");
}

export type Decision = {
  text: string;
  /** Rupees; null when none was typed. */
  fine: number | null;
  fineBy: string;
  suspensionFrom: string;
  suspensionTo: string;
  banFrom: string;
  /** Empty: until it is cancelled. */
  banTo: string;
  removalOn: string;
};

function spanError(from: string, to: string | null, today: string, what: string): string | null {
  if (!isValidIsoDate(from) || (to !== null && !isValidIsoDate(to))) return `Choose the days of the ${what}.`;
  if (to !== null && to < from) return `The ${what} ends before it starts.`;
  if (to !== null && to < today) return `The ${what} would be over already. Check the days.`;
  if (to !== null && Date.parse(to) - Date.parse(from) > 1830 * 86_400_000) return `The ${what} is longer than five years. Check the days.`;
  return null;
}

/** Why this punishment can't be given, or null. */
export function decisionError(t: Punishment, d: Decision, c: { status: string; answerBy: string | null }, today: string): string | null {
  if (needsExplanation(t) && !wasHeard(c, today)) return `Ask the student to explain first. ${t.label} can be given after that.`;
  if (t.fine) {
    if (d.fine === null || !(d.fine > 0)) return "Enter the fine.";
    if (d.fine > 100_000) return "The fine is too large.";
    if (Math.abs(Math.round(d.fine * 100) - d.fine * 100) > 1e-6) return "The fine can have two decimals at most.";
    if (!isValidIsoDate(d.fineBy)) return "Choose the last day to pay the fine.";
    if (d.fineBy < today) return "The last day to pay can't be a day that is over.";
  }
  return (
    (t.suspension ? spanError(d.suspensionFrom, d.suspensionTo, today, "suspension") : null) ??
    (t.examBan ? spanError(d.banFrom, d.banTo || null, today, "exam ban") : null) ??
    (t.removal && !isValidIsoDate(d.removalOn) ? "Choose the day the student has to leave." : null) ??
    longEnough(d.text, 10, 5000, "What the student reads")
  );
}

export const reasonError = (text: string) => (text.trim().length < 5 ? "Write the reason." : text.length > 1000 ? "The reason is too long." : null);
export const answerError = (text: string) => longEnough(text, 5, 5000, "The explanation");

/** An exam falls in the time a student may not sit exams. Without dates it counts as today. */
export function examInBan(e: { startDate: string | null; endDate: string | null }, ban: { from: string; to: string | null }, today: string): boolean {
  const start = e.startDate ?? today;
  const end = e.endDate && e.endDate > start ? e.endDate : start;
  return end >= ban.from && (ban.to === null || start <= ban.to);
}

/** "20/12/2026 to 05/01/2027" */
export const spanText = (from: string, to: string | null, day: (iso: string) => string) => (to === null ? `From ${day(from)}` : from === to ? day(from) : `${day(from)} to ${day(to)}`);

// ---- The list --------------------------------------------------------------------

export const LIST_FILTERS = ["waiting", "reported", "asked", "ready", "decided", "closed", "dismissed", "cancelled", "suspended", "banned", "expelled"] as const;
export type ListFilter = (typeof LIST_FILTERS)[number];
export const LIST_FILTER_LABELS: Record<ListFilter, string> = {
  waiting: "Waiting for us",
  reported: "New",
  asked: "Waiting for the student",
  ready: "Ready to decide",
  decided: "Decided, not read yet",
  closed: "Closed",
  dismissed: "No punishment",
  cancelled: "Cancelled",
  suspended: "Suspended today",
  banned: "Not allowed in exams now",
  expelled: "Expelled",
};

export type RegisterRow = {
  caseNo: string;
  reportedOn: string;
  happenedOn: string | null;
  student: string;
  admissionNo: string;
  batch: string;
  kind: string;
  title: string;
  status: string;
  punishment: string | null;
  fine: number | null;
  days: string;
};
export function registerSheet(p: { college: string; only: string | null; rows: readonly RegisterRow[]; date: (iso: string) => string }): XlsxSheet {
  const rows: XlsxCell[][] = [
    [p.college],
    [`Discipline register${p.only ? `: ${p.only}` : ""}`],
    [],
    ["Number", "Reported", "Happened", "Student", "Admission no.", "Batch", "About", "What happened", "Status", "Punishment", "Fine", "Days"],
    ...p.rows.map((r): XlsxCell[] => [r.caseNo, p.date(r.reportedOn), r.happenedOn ? p.date(r.happenedOn) : null, r.student, r.admissionNo, r.batch, r.kind, r.title, r.status, r.punishment, r.fine, r.days || null]),
  ];
  return { name: "Discipline", rows, bold: [0, 1, 3], widths: [16, 12, 12, 26, 18, 24, 26, 40, 20, 24, 10, 26] };
}
