export const WEEKDAYS = [
  { day: 1, short: "Mon", label: "Monday" },
  { day: 2, short: "Tue", label: "Tuesday" },
  { day: 3, short: "Wed", label: "Wednesday" },
  { day: 4, short: "Thu", label: "Thursday" },
  { day: 5, short: "Fri", label: "Friday" },
  { day: 6, short: "Sat", label: "Saturday" },
  { day: 7, short: "Sun", label: "Sunday" },
] as const;

export function weekdayLabel(dayOfWeek: number): string {
  return WEEKDAYS.find((d) => d.day === dayOfWeek)?.label ?? `Day ${dayOfWeek}`;
}

/**
 * ISO-8601 day of week (`1 = Monday ... 7 = Sunday`) computed purely in UTC
 * from a `YYYY-MM-DD` string so host timezone never shifts calendar days.
 */
export function getIsoDayOfWeek(isoDate: string): number {
  const [y, m, d] = isoDate.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  const jsDay = dt.getUTCDay(); // 0 = Sun ... 6 = Sat
  return jsDay === 0 ? 7 : jsDay;
}

export function addDaysIso(isoDate: string, deltaDays: number): string {
  const [y, m, d] = isoDate.split("-").map(Number);
  const ms = Date.UTC(y, m - 1, d) + deltaDays * 86_400_000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function listIsoDatesBetween(fromIso: string, toIso: string): string[] {
  if (!fromIso || !toIso || toIso < fromIso) return [];
  const out: string[] = [];
  let cur = fromIso;
  for (let i = 0; i < 366 && cur <= toIso; i += 1) {
    out.push(cur);
    cur = addDaysIso(cur, 1);
  }
  return out;
}

export function timeToMinutes(raw: string): number {
  const parts = raw.trim().split(":");
  const hh = Number(parts[0] ?? 0);
  const mm = Number(parts[1] ?? 0);
  return hh * 60 + mm;
}

export function normalizeMysqlTime(raw: string): string {
  const parts = raw.trim().split(":");
  const hh = String(Math.max(0, Math.min(23, Number(parts[0] ?? 0)))).padStart(2, "0");
  const mm = String(Math.max(0, Math.min(59, Number(parts[1] ?? 0)))).padStart(2, "0");
  return `${hh}:${mm}:00`;
}

export function formatTimeShort(raw: string | null | undefined): string {
  if (!raw) return "—";
  const parts = raw.split(":");
  return parts.length >= 2 ? `${parts[0].padStart(2, "0")}:${parts[1].padStart(2, "0")}` : raw;
}

export function timesOverlap(
  startA: string,
  endA: string,
  startB: string,
  endB: string,
): boolean {
  const sA = timeToMinutes(startA);
  const eA = timeToMinutes(endA);
  const sB = timeToMinutes(startB);
  const eB = timeToMinutes(endB);
  if (!(eA > sA && eB > sB)) return false;
  return sA < eB && sB < eA;
}

export function validityRangesOverlap(
  fromA: string | null | undefined,
  toA: string | null | undefined,
  fromB: string | null | undefined,
  toB: string | null | undefined,
): boolean {
  const startA = fromA && fromA.trim() ? fromA.trim() : "0000-01-01";
  const endA = toA && toA.trim() ? toA.trim() : "9999-12-31";
  const startB = fromB && fromB.trim() ? fromB.trim() : "0000-01-01";
  const endB = toB && toB.trim() ? toB.trim() : "9999-12-31";
  return startA <= endB && startB <= endA;
}

export function isDateWithinValidity(
  dateIso: string,
  validFrom: string | null | undefined,
  validTo: string | null | undefined,
): boolean {
  const from = validFrom && validFrom.trim() ? validFrom.trim() : "0000-01-01";
  const to = validTo && validTo.trim() ? validTo.trim() : "9999-12-31";
  return dateIso >= from && dateIso <= to;
}

export type TimetableSlotCheckTarget = {
  slotId?: number;
  batchId: number;
  sectionId: number | null;
  staffId: number | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  validFrom: string | null;
  validTo: string | null;
};

export type ExistingTimetableSlotInfo = TimetableSlotCheckTarget & {
  slotId: number;
  sectionLabel: string;
  courseLabel: string;
  staffName: string | null;
  isActive: boolean;
};

export type TimetableClash = {
  kind: "section" | "faculty";
  conflictingSlotId: number;
  message: string;
};

export function detectSlotClashes(
  candidate: TimetableSlotCheckTarget,
  existingSlots: ReadonlyArray<ExistingTimetableSlotInfo>,
): { hasClash: boolean; clashes: TimetableClash[] } {
  const clashes: TimetableClash[] = [];

  if (timeToMinutes(candidate.endTime) <= timeToMinutes(candidate.startTime)) {
    return {
      hasClash: true,
      clashes: [
        {
          kind: "section",
          conflictingSlotId: 0,
          message: "The class ends before it starts.",
        },
      ],
    };
  }

  if (
    candidate.validFrom &&
    candidate.validTo &&
    candidate.validTo < candidate.validFrom
  ) {
    return {
      hasClash: true,
      clashes: [
        {
          kind: "section",
          conflictingSlotId: 0,
          message: "The last day is before the first day.",
        },
      ],
    };
  }

  for (const s of existingSlots) {
    if (!s.isActive) continue;
    if (candidate.slotId != null && s.slotId === candidate.slotId) continue;
    if (s.dayOfWeek !== candidate.dayOfWeek) continue;
    if (!timesOverlap(candidate.startTime, candidate.endTime, s.startTime, s.endTime)) {
      continue;
    }
    if (
      !validityRangesOverlap(
        candidate.validFrom,
        candidate.validTo,
        s.validFrom,
        s.validTo,
      )
    ) {
      continue;
    }

    const timeWindow = `${formatTimeShort(s.startTime)}–${formatTimeShort(s.endTime)}`;

    const sameCohortClash =
      s.batchId === candidate.batchId &&
      (candidate.sectionId === null ||
        s.sectionId === null ||
        s.sectionId === candidate.sectionId);

    if (sameCohortClash) {
      clashes.push({
        kind: "section",
        conflictingSlotId: s.slotId,
        message: `${s.sectionLabel} already has ${s.courseLabel} at ${timeWindow}.`,
      });
    }

    if (candidate.staffId != null && s.staffId === candidate.staffId) {
      clashes.push({
        kind: "faculty",
        conflictingSlotId: s.slotId,
        message: `${s.staffName ?? `Staff #${s.staffId}`} is already teaching ${s.courseLabel} at ${timeWindow} (${s.sectionLabel}).`,
      });
    }
  }

  return { hasClash: clashes.length > 0, clashes };
}

// ---- Who may teach, what a slot needs ----------------------------------------

/** `staff_type` master codes of people who take classes and covers. */
export const TEACHING_STAFF_TYPES = ["teaching", "clinical_instructor"] as const;

export function canTeach(staffType: string | null | undefined): boolean {
  return (TEACHING_STAFF_TYPES as readonly string[]).includes(staffType ?? "");
}

/** Slot types with nobody teaching. */
const UNTAUGHT_SLOT_TYPES = ["free"];

export function slotRequirementError(p: {
  slotTypeCode: string;
  staffId: number | null;
}): string | null {
  if (p.staffId == null && !UNTAUGHT_SLOT_TYPES.includes(p.slotTypeCode)) {
    return "Choose the faculty member who teaches this class.";
  }
  return null;
}

// ---- Validity inside the academic year ----------------------------------------

/**
 * A slot runs only inside its offering's academic year, whatever its own
 * valid-from / valid-to say. Missing bounds stay open.
 */
export function effectiveValidity(
  validFrom: string | null | undefined,
  validTo: string | null | undefined,
  ayStart: string | null | undefined,
  ayEnd: string | null | undefined,
): { validFrom: string | null; validTo: string | null } {
  const pickMax = (a?: string | null, b?: string | null) => (a && b ? (a > b ? a : b) : (a || b || null));
  const pickMin = (a?: string | null, b?: string | null) => (a && b ? (a < b ? a : b) : (a || b || null));
  return { validFrom: pickMax(validFrom, ayStart), validTo: pickMin(validTo, ayEnd) };
}

export function validityIsEmpty(v: { validFrom: string | null; validTo: string | null }): boolean {
  return v.validFrom != null && v.validTo != null && v.validTo < v.validFrom;
}

// ---- Half-day leave ------------------------------------------------------------

export const DEFAULT_HALF_DAY_SPLIT = "13:00";

/**
 * Whether a leave takes the teacher away from a class. A first-half leave
 * covers classes that start before the split time, a second-half leave those
 * that end after it, so a class across the split is covered by both.
 */
export function leaveCoversClass(
  leave: { halfDay: boolean; halfDaySlot: string | null },
  startTime: string,
  endTime: string,
  splitTime: string = DEFAULT_HALF_DAY_SPLIT,
): boolean {
  if (!leave.halfDay) return true;
  const split = timeToMinutes(splitTime);
  if (leave.halfDaySlot === "second_half") return timeToMinutes(endTime) > split;
  return timeToMinutes(startTime) < split;
}

// ---- Covers when leave changes ---------------------------------------------------

/**
 * Covers to cancel when their leave is cancelled: every one not yet taken, and
 * accepted ones from today on. Accepted covers in the past happened and stay.
 */
export function coversToCancel(
  covers: readonly { subId: number; status: string; subDate: string }[],
  today: string,
): number[] {
  return covers
    .filter(
      (c) =>
        c.status === "open" ||
        c.status === "assigned" ||
        c.status === "declined" ||
        // Agreed, or settled without a substitute: the day may already have happened that way.
        (["accepted", "not_needed", "not_held"].includes(c.status) && c.subDate >= today),
    )
    .map((c) => c.subId);
}

// ---- Editing a slot ---------------------------------------------------------------

export type SlotShape = {
  sectionId: number | null;
  staffId: number | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  slotTypeId: number | null;
  validFrom: string | null;
  validTo: string | null;
};

export type SlotEditPlan =
  | { error: string }
  | {
      /** Change the row itself, or end it yesterday and start a new one today. */
      mode: "in_place" | "split";
      /** Teacher, day or time changed: future covers no longer fit. */
      coversStale: boolean;
      /** Validity of the new row (split) or of the row (in place). */
      validFrom: string | null;
      validTo: string | null;
      /** Split only: the old row now ends here. */
      oldValidTo?: string;
    };

/**
 * When a changed class starts. Records of classes already held keep the old
 * details: such a change starts today (or the day after the last attendance)
 * on a new row, and the old row ends the day before. `from` moves the start to
 * a later day. A class without records, or a new last day only, is changed in
 * place. For a class that has not begun yet, `from` is its first day.
 */
export function planSlotEdit(p: {
  before: SlotShape;
  after: SlotShape;
  hasHistory: boolean;
  today: string;
  from?: string | null;
  /** Last day with attendance taken. */
  lastHeld?: string | null;
  /** First day of the academic year. */
  yearStart?: string | null;
  /** The class becomes one of another subject. */
  otherSubject?: boolean;
}): SlotEditPlan {
  const { before: b, after: a, today } = p;
  const lastHeld = p.lastHeld ?? null;
  const from = p.from || null;
  const same = (x: string, y: string) => normalizeMysqlTime(x) === normalizeMysqlTime(y);
  const coversStale =
    p.otherSubject === true ||
    b.staffId !== a.staffId || b.dayOfWeek !== a.dayOfWeek || !same(b.startTime, a.startTime) || !same(b.endTime, a.endTime);
  const shapeChanged = coversStale || b.sectionId !== a.sectionId || b.slotTypeId !== a.slotTypeId;

  const begins = effectiveValidity(b.validFrom, null, p.yearStart, null).validFrom;
  const begun = begins === null || begins <= today;
  const validFrom = begun ? b.validFrom : (from ?? b.validFrom);
  const endsBeforeStart = "The last day is before the first day.";

  if (!shapeChanged && validFrom === b.validFrom && (b.validTo ?? null) === (a.validTo ?? null)) {
    return { error: "Nothing was changed." };
  }
  if (from && from < today) return { error: "Choose today or a later day." };

  if (begun && shapeChanged) {
    const first = lastHeld && lastHeld >= today ? addDaysIso(lastHeld, 1) : today;
    if (from && from < first) {
      return { error: "Attendance is already taken for this class today. The change can start tomorrow." };
    }
    const start = from ?? first;
    if (start > today || p.hasHistory) {
      if (a.validTo && a.validTo < start) return { error: endsBeforeStart };
      return { mode: "split", coversStale, validFrom: start, validTo: a.validTo, oldValidTo: addDaysIso(start, -1) };
    }
  }
  if (a.validTo && validFrom && a.validTo < validFrom) return { error: endsBeforeStart };
  if (a.validTo && lastHeld && a.validTo < lastHeld) {
    return { error: "Attendance is already taken after that last day." };
  }
  return { mode: "in_place", coversStale, validFrom, validTo: a.validTo };
}

/** Taking a class off: null when it can simply go, else its last day, so past records keep it. */
export function lastDayWhenRemoved(p: { hasHistory: boolean; lastHeld: string | null; today: string }): string | null {
  if (!p.hasHistory) return null;
  const yesterday = addDaysIso(p.today, -1);
  return p.lastHeld && p.lastHeld > yesterday ? p.lastHeld : yesterday;
}
