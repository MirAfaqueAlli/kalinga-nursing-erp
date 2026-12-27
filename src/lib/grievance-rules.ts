/**
 * Pure rules for grievances (no database).
 */

import { addIsoDays } from "@/lib/exam-rules";
import type { XlsxCell, XlsxSheet } from "@/lib/xlsx-write";

// ---- Grievances ----------------------------------------------------------------

export const GRIEVANCE_STATUSES = ["open", "in_progress", "resolved", "rejected", "closed"] as const;
export type GrievanceStatus = (typeof GRIEVANCE_STATUSES)[number];

export const GRIEVANCE_STATUS_LABELS: Record<GrievanceStatus, string> = {
  open: "Open",
  in_progress: "In progress",
  resolved: "Resolved",
  rejected: "Rejected",
  closed: "Closed",
};

export function isGrievanceStatus(v: unknown): v is GrievanceStatus {
  return typeof v === "string" && (GRIEVANCE_STATUSES as readonly string[]).includes(v);
}

const ACTIVE = ["open", "in_progress"];
export const isActiveStatus = (status: string) => ACTIVE.includes(status);

/** What the list can be narrowed to, besides the plain statuses. */
export const STATUS_FILTERS = ["active", "open", "in_progress", "late", "answer", "resolved", "rejected", "closed"] as const;
export type StatusFilter = (typeof STATUS_FILTERS)[number];
export const STATUS_FILTER_LABELS: Record<StatusFilter, string> = {
  active: "Not finished",
  open: "Open, nobody started",
  in_progress: "In progress",
  late: "Late",
  answer: "Waiting for our answer",
  resolved: "Resolved",
  rejected: "Rejected",
  closed: "Closed",
};

export type GrievanceAction =
  | "assign"
  | "start"
  | "resolve"
  | "reject"
  | "change"
  | "give_back"
  | "open_again"
  | "staff_reply"
  | "note"
  | "raiser_reply"
  | "accept"
  | "reopen";

export type GrievanceActionContext = {
  status: string;
  text?: string | null;
  /** Date the grievance was resolved or rejected (ISO). */
  decidedOn?: string | null;
  today?: string;
  reopenCount?: number;
  maxReopens?: number;
  reopenWindowDays?: number;
};

const MIN_TEXT = 10;

/** Last day a resolved or rejected grievance can be reopened (inclusive). */
export function reopenDeadline(decidedOn: string | null | undefined, windowDays: number): string | null {
  if (!decidedOn) return null;
  return addIsoDays(decidedOn, Math.max(0, Math.floor(windowDays)));
}

/** Why an action on a grievance is refused, or null when it is allowed. */
export function grievanceActionError(action: GrievanceAction, ctx: GrievanceActionContext): string | null {
  const text = (ctx.text ?? "").trim();
  const active = isActiveStatus(ctx.status);
  switch (action) {
    case "assign":
    case "start":
    case "change":
    case "give_back":
      return active ? null : "This grievance is already decided. Open it again first.";
    case "resolve":
      if (!active) return "This grievance is already decided.";
      return text.length >= MIN_TEXT ? null : `Write what was done (at least ${MIN_TEXT} letters).`;
    case "reject":
      if (!active) return "This grievance is already decided.";
      return text.length >= MIN_TEXT ? null : `Write the reason (at least ${MIN_TEXT} letters).`;
    case "open_again":
      if (active) return "This grievance is open already.";
      return text.length >= MIN_TEXT ? null : `Write why it is opened again (at least ${MIN_TEXT} letters).`;
    case "staff_reply":
      if (!active) return "This grievance is already decided. Open it again to reply.";
      return text.length >= 2 ? null : "Write a message.";
    case "note":
      return text.length >= 2 ? null : "Write a note.";
    case "raiser_reply":
      if (!active) return "Replies can be added while the grievance is open. Reopen it if the answer did not help.";
      return text.length >= 2 ? null : "Write a message.";
    case "accept":
      return ctx.status === "resolved" ? null : "Only a resolved grievance can be accepted.";
    case "reopen": {
      if (ctx.status !== "resolved" && ctx.status !== "rejected") return "Only a resolved or rejected grievance can be reopened.";
      if ((ctx.reopenCount ?? 0) >= (ctx.maxReopens ?? 1)) return "This grievance can't be reopened any more. You can write a new one.";
      const last = reopenDeadline(ctx.decidedOn, ctx.reopenWindowDays ?? 7);
      if (last && ctx.today && ctx.today > last) return "The time to reopen this grievance has passed. You can write a new one.";
      return text.length >= MIN_TEXT ? null : `Write why it did not help (at least ${MIN_TEXT} letters).`;
    }
  }
}

/** The status a grievance moves to after an allowed action (null = unchanged). */
export function grievanceNextStatus(action: GrievanceAction, status: string): GrievanceStatus | null {
  switch (action) {
    case "assign":
    case "start":
    case "staff_reply":
      return status === "open" ? "in_progress" : null;
    case "give_back":
      return status === "in_progress" ? "open" : null;
    case "resolve":
      return "resolved";
    case "reject":
      return "rejected";
    case "accept":
      return "closed";
    case "reopen":
    case "open_again":
      return "open";
    default:
      return null;
  }
}

/** What staff see in place of the writer. A hidden name is never given. */
export function raiserLabel(g: { isAnonymous: boolean; name: string | null }): string {
  if (g.isAnonymous) return "Name hidden";
  return g.name ?? "Unknown";
}

/** Who is looking: rights, and who they are. */
export type GrievanceViewer = {
  userId: number;
  staffId: number | null;
  isSuper: boolean;
  view: boolean;
  manage: boolean;
  /** May see the private kinds (ragging, harassment). */
  restricted: boolean;
};

export type CaseAccess = {
  /** The login of whoever wrote it; null for a letter from somebody without one. */
  raiserId: number | null;
  assignedTo: number | null;
  restricted: boolean;
  aboutStaffId: number | null;
  aboutUserId: number | null;
  /** About the Principal. */
  aboutHead: boolean;
};

export const isAbout = (v: Pick<GrievanceViewer, "userId" | "staffId">, c: Pick<CaseAccess, "aboutStaffId" | "aboutUserId">) =>
  c.aboutUserId === v.userId || (v.staffId !== null && c.aboutStaffId === v.staffId);

/**
 * What somebody may do with a grievance on the college's side.
 * "own": they wrote it themselves and it was given to them, so they can only give it back.
 * Nobody ever sees a grievance about themselves; one about the Principal is for the
 * super admins and whoever they give it to. Keep in step with `visibleTo` in grievances.ts.
 */
export function caseAccess(v: GrievanceViewer, c: CaseAccess): "none" | "read" | "handle" | "manage" | "own" {
  if (isAbout(v, c)) return "none";
  const handler = v.staffId !== null && c.assignedTo === v.staffId;
  if (c.raiserId === v.userId) return handler ? "own" : "none";
  if (v.isSuper) return "manage";
  const sees = v.view && !c.aboutHead && (!c.restricted || v.restricted);
  if (sees && v.manage) return "manage";
  return handler ? "handle" : sees ? "read" : "none";
}

/** What each of them may do. A decision against the writer (reject) and opening again stay with the managers. */
export function mayDo(access: ReturnType<typeof caseAccess>, action: GrievanceAction): boolean {
  if (action === "give_back") return access === "handle" || access === "own";
  if (access === "manage") return true;
  return access === "handle" && ["start", "resolve", "staff_reply", "note"].includes(action);
}

/** Whether staff wrote something the raiser has not opened yet. */
export function hasUnseenReply(lastStaffPublicAt: string | null, raiserSeenAt: string | null): boolean {
  if (!lastStaffPublicAt) return false;
  return !raiserSeenAt || lastStaffPublicAt > raiserSeenAt;
}

// ---- The time limit --------------------------------------------------------------

const isSunday = (iso: string) => new Date(`${iso}T00:00:00Z`).getUTCDay() === 0;

/** The last day to answer: `days` working days after the day it came. */
export function answerBy(openedOn: string, days: number, holidays: ReadonlySet<string>): string {
  let day = openedOn;
  for (let left = days, guard = 0; left > 0 && guard < 1000; guard += 1) {
    day = addIsoDays(day, 1);
    if (!isSunday(day) && !holidays.has(day)) left -= 1;
  }
  return day;
}

/** Grievances opened on this day or before are late today. */
export function lateSince(today: string, days: number, holidays: ReadonlySet<string>): string {
  let day = addIsoDays(today, -1);
  for (let guard = 0; guard < 1000 && answerBy(day, days, holidays) >= today; guard += 1) day = addIsoDays(day, -1);
  return day;
}

/** Days somebody has waited, or waited until the decision. */
export const daysWaited = (openedOn: string, decidedOn: string | null, today: string) => daysSince(openedOn, decidedOn ?? today);
export const daysText = (n: number) => (n === 0 ? "Today" : n === 1 ? "1 day" : `${n} days`);

// ---- What a new grievance needs ---------------------------------------------------

export const MAX_PHOTOS = 3;
export const MAX_TEXT = 5000;

export function newGrievanceError(i: { subject: string; description: string; byLetter: boolean; files: number }): string | null {
  if (i.subject.length < 5) return "Write a short subject (at least 5 letters).";
  if (i.subject.length > 200) return "Keep the subject under 200 letters.";
  // A scanned letter speaks for itself.
  if (!(i.byLetter && i.files > 0) && i.description.length < 20) return i.byLetter ? "Add a photo of the letter, or type what it says (at least 20 letters)." : "Write what happened (at least 20 letters).";
  if (i.description.length > MAX_TEXT) return `Keep the text under ${MAX_TEXT} letters.`;
  if (i.files > MAX_PHOTOS) return `Add up to ${MAX_PHOTOS} files.`;
  return null;
}

/** "Asha Das (KNC/26/014)" → "KNC/26/014", for the box that finds a student. */
export function admissionNoOf(typed: string): string {
  const m = /\(([^()]+)\)\s*$/.exec(typed.trim());
  return (m ? m[1] : typed).trim();
}

// ---- The register ----------------------------------------------------------------

export type RegisterRow = {
  ticketNo: string;
  receivedOn: string;
  from: string;
  category: string;
  about: string | null;
  subject: string;
  handler: string | null;
  status: string;
  decidedOn: string | null;
  resolution: string | null;
  days: number;
};

export function registerSheet(p: { college: string; only: string | null; rows: readonly RegisterRow[]; date: (iso: string) => string }): XlsxSheet {
  const rows: XlsxCell[][] = [
    [p.college],
    [`Grievance register${p.only ? `: ${p.only}` : ""}`],
    [],
    ["Number", "Date", "From", "Kind", "About", "Subject", "Handler", "Status", "Decided on", "Days", "Decision"],
    ...p.rows.map((r): XlsxCell[] => [r.ticketNo, p.date(r.receivedOn), r.from, r.category, r.about, r.subject, r.handler, r.status, r.decidedOn ? p.date(r.decidedOn) : null, r.days, r.resolution]),
  ];
  return { name: "Grievances", rows, bold: [0, 1, 3], widths: [18, 12, 26, 26, 22, 40, 22, 14, 12, 8, 60] };
}

/** Whole days between issue and today (0 on the day of issue). */
export function daysSince(fromIso: string, todayIso: string): number {
  const a = Date.parse(`${fromIso}T00:00:00Z`);
  const b = Date.parse(`${todayIso}T00:00:00Z`);
  return Math.max(0, Math.round((b - a) / 86_400_000));
}
