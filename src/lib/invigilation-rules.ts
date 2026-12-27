// Invigilation duty rules. Pure: no database access.
//
// Blocks (the exam cell cannot save): the exam is not open, the paper was
// removed or has no date/time/duration, the staff member is not active, they
// are already on duty for a paper whose time overlaps, they take someone else's
// class at that time, or they are on approved full-day leave that day.
// Warnings (shown, but the exam cell decides): they teach the course being
// examined, they have a class of their own then (a substitute is looked for by
// itself), a leave request still waiting, or a half-day leave.

export const INVIGILATION_ROLES = {
  invigilator: "Invigilator",
  chief: "Chief invigilator",
  relief: "Relief invigilator",
} as const;
export type InvigilationRole = keyof typeof INVIGILATION_ROLES;

export function isInvigilationRole(v: unknown): v is InvigilationRole {
  return typeof v === "string" && Object.prototype.hasOwnProperty.call(INVIGILATION_ROLES, v);
}

export function invigilationRoleLabel(v: string | null | undefined): string {
  return isInvigilationRole(v) ? INVIGILATION_ROLES[v] : INVIGILATION_ROLES.invigilator;
}

/** Exam statuses in which duties can still be changed. */
export const DUTY_EDITABLE_EXAM_STATUSES = ["scheduled", "ongoing"] as const;

export type PaperTiming = { examDate: string | null; startTime: string | null; durationMin: number };
export type PaperWindow = { date: string; startMin: number; endMin: number };

/** The paper's date and minutes-from-midnight span, or null when not fully scheduled. */
export function paperWindow(p: PaperTiming): PaperWindow | null {
  if (!p.examDate || !/^\d{4}-\d{2}-\d{2}$/.test(p.examDate)) return null;
  const m = /^(\d{2}):(\d{2})/.exec(p.startTime ?? "");
  if (!m) return null;
  if (!Number.isInteger(p.durationMin) || p.durationMin <= 0) return null;
  const startMin = Number(m[1]) * 60 + Number(m[2]);
  return { date: p.examDate, startMin, endMin: startMin + p.durationMin };
}

export function windowsOverlap(a: PaperWindow, b: PaperWindow): boolean {
  return a.date === b.date && a.startMin < b.endMin && b.startMin < a.endMin;
}

export function formatWindow(w: PaperWindow): string {
  const hhmm = (min: number) => `${String(Math.floor(min / 60) % 24).padStart(2, "0")}:${String(min % 60).padStart(2, "0")}`;
  return `${hhmm(w.startMin)}–${hhmm(w.endMin)}`;
}

export type OtherDuty = PaperTiming & { scheduleId: number; label: string };

/** Duties on other papers whose time overlaps this paper. */
export function findClashes(target: PaperWindow, others: OtherDuty[], scheduleId: number): OtherDuty[] {
  return others.filter((o) => {
    if (o.scheduleId === scheduleId) return false;
    const w = paperWindow(o);
    return w != null && windowsOverlap(target, w);
  });
}

/** A class someone takes for an absent teacher. */
export type TakenCover = { date: string; startTime: string; endTime: string; label: string };

/** Classes taken for others at the time of a paper. */
export function coversDuring(target: PaperWindow, covers: readonly TakenCover[]): TakenCover[] {
  const min = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
  return covers.filter((c) => windowsOverlap(target, { date: c.date, startMin: min(c.startTime), endMin: min(c.endTime) }));
}

export type StaffLeaveSpan = { fromDate: string; toDate: string; status: string; halfDay: boolean };

/** Leave rows that cover the date, split into what blocks and what only warns. */
export function leaveOnDate(date: string, leaves: StaffLeaveSpan[]): { blocking: boolean; warnings: string[] } {
  let blocking = false;
  const warnings: string[] = [];
  for (const l of leaves) {
    if (l.fromDate > date || l.toDate < date) continue;
    if (l.status === "approved") {
      if (l.halfDay) warnings.push("half-day leave that day");
      else blocking = true;
    } else if (l.status === "pending" || l.status === "hod_approved") {
      warnings.push("leave request pending for that day");
    }
  }
  return { blocking, warnings };
}

export type DutyCheckInput = {
  examStatus: string;
  paperActive: boolean;
  window: PaperWindow | null;
  staffActive: boolean;
  clashes: OtherDuty[];
  /** Classes they take for an absent teacher at that time. */
  covers: TakenCover[];
  approvedLeaveThatDay: boolean;
};

export type DutyCheck = { ok: true } | { ok: false; reason: string };

export function checkDutyAssignment(input: DutyCheckInput): DutyCheck {
  if (!(DUTY_EDITABLE_EXAM_STATUSES as readonly string[]).includes(input.examStatus)) {
    return {
      ok: false,
      reason: input.examStatus === "draft" ? "Publish the schedule first." : `Duties cannot be changed: the exam is ${input.examStatus}.`,
    };
  }
  if (!input.paperActive) return { ok: false, reason: "This paper was removed from the exam." };
  if (!input.window) {
    return { ok: false, reason: "Set the paper's date, start time and duration before assigning invigilators." };
  }
  if (!input.staffActive) return { ok: false, reason: "This staff member is not active." };
  if (input.clashes.length > 0) {
    return { ok: false, reason: `Already on duty at that time: ${input.clashes.map((c) => c.label).join("; ")}.` };
  }
  if (input.covers.length > 0) {
    return { ok: false, reason: `Substitute teacher at that time: ${input.covers.map((c) => c.label).join("; ")}.` };
  }
  if (input.approvedLeaveThatDay) return { ok: false, reason: "On approved leave that day." };
  return { ok: true };
}

export function dutyWarnings(input: { teachesCourse: boolean; leaveWarnings: string[]; classes?: string[] }): string[] {
  const out: string[] = [];
  if (input.teachesCourse) out.push("teaches this subject");
  if (input.classes?.length) out.push(`has a class then that needs a substitute (${input.classes.join("; ")})`);
  out.push(...input.leaveWarnings);
  return out;
}

/** Removing is allowed while the exam is open. */
export function checkDutyRemoval(input: { examStatus: string }): DutyCheck {
  if (!(DUTY_EDITABLE_EXAM_STATUSES as readonly string[]).includes(input.examStatus)) {
    return { ok: false, reason: `Duties cannot be changed: the exam is ${input.examStatus}.` };
  }
  return { ok: true };
}
