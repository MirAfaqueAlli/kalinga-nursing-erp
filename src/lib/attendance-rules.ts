/**
 * Pure domain math, lock evaluation, status classification, and eligibility rules for C8 attendance.
 * Kept DB-free so unit tests verify every calculation deterministically.
 */

export type AttendanceCategory = "theory" | "practical";

export type AttendanceEntryInput = {
  offeringId: number;
  sessionTypeCode: string | null | undefined;
  sessionTypeExtra?: Record<string, unknown> | null;
  durationHours: number;
  statusCode: string;
  statusExtra?: Record<string, unknown> | null;
};

export type AttendanceStatsBucket = {
  classesHeld: number;
  classesAttended: number;
  hoursHeld: number;
  hoursAttended: number;
  percentage: number | null;
};

export type AttendanceSplitStats = AttendanceStatsBucket & {
  theory: AttendanceStatsBucket;
  practical: AttendanceStatsBucket;
};

export function roundAttendancePct(numerator: number, denominator: number): number | null {
  if (!Number.isFinite(denominator) || denominator <= 0) return null;
  const raw = (numerator / denominator) * 100;
  return Math.round(raw * 100) / 100;
}

export function roundHours(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.round(value * 100) / 100;
}

/**
 * Computes session duration in decimal hours from HH:MM(:SS) start/end strings.
 */
export function computeDurationHours(
  startTime?: string | null,
  endTime?: string | null,
  fallbackHours = 1,
): number {
  const safeFallback =
    Number.isFinite(fallbackHours) && fallbackHours > 0 ? roundHours(fallbackHours) : 1;

  if (!startTime || !endTime) return safeFallback;

  const parseMinutes = (t: string): number | null => {
    const match = t.trim().match(/^(\d{1,2}):(\d{2})(?::(\d{2}))?$/);
    if (!match) return null;
    const h = Number(match[1]);
    const m = Number(match[2]);
    if (!Number.isInteger(h) || !Number.isInteger(m) || h < 0 || h > 23 || m < 0 || m > 59) {
      return null;
    }
    return h * 60 + m;
  };

  const s = parseMinutes(startTime);
  const e = parseMinutes(endTime);
  if (s == null || e == null || e <= s) return safeFallback;
  return roundHours((e - s) / 60);
}

/**
 * Classifies an attendance session into "theory" or "practical" (practical + clinical).
 */
export function resolveSessionCategory(
  sessionTypeCode?: string | null,
  sessionTypeExtra?: Record<string, unknown> | null,
): AttendanceCategory {
  const extraCat =
    typeof sessionTypeExtra?.category === "string"
      ? sessionTypeExtra.category.trim().toLowerCase()
      : "";
  if (extraCat === "practical" || extraCat === "clinical" || extraCat === "lab") {
    return "practical";
  }
  if (extraCat === "theory" || extraCat === "lecture") {
    return "theory";
  }

  const code = (sessionTypeCode ?? "").trim().toLowerCase();
  if (
    code === "practical" ||
    code === "clinical" ||
    code === "lab" ||
    code === "ward" ||
    code === "internship"
  ) {
    return "practical";
  }
  return "theory";
}

/**
 * Determines whether a student status counts toward attended classes/hours.
 * - Approved leave ("leave" or extra.is_leave=true) honors `attendance.count_leave_as_present`.
 * - Any other status (including admin-defined custom statuses) honors `extra.counts_as_present`,
 *   defaulting sensibly for built-in codes when extra metadata is absent.
 */
export function doesStatusCountAsPresent(params: {
  statusCode: string;
  statusExtra?: Record<string, unknown> | null;
  countLeaveAsPresent: boolean;
}): boolean {
  const code = params.statusCode.trim().toLowerCase();
  const extra = params.statusExtra ?? null;

  if (code === "leave" || extra?.is_leave === true) {
    return params.countLeaveAsPresent || extra?.counts_as_present === true;
  }

  if (typeof extra?.counts_as_present === "boolean") {
    return extra.counts_as_present;
  }

  return code === "present" || code === "on_duty" || code === "late";
}

/** At the hospital when the class was held. Without `counts_as_present` such a class is not counted at all. */
export const HOSPITAL_DUTY = "hospital_duty";

/** A class that is neither held nor attended for this student: they were on hospital duty. */
export function isNotCounted(statusCode: string, statusExtra?: Record<string, unknown> | null): boolean {
  return statusCode.trim().toLowerCase() === HOSPITAL_DUTY && statusExtra?.counts_as_present !== true;
}

/** The statuses with the college's rule for classes missed for hospital duty (Settings, Attendance). */
export function withHospitalRule<T extends { code: string; extra: Record<string, unknown> | null }>(
  statuses: readonly T[],
  countsAsPresent: boolean,
): T[] {
  return statuses.map((x) =>
    countsAsPresent && x.code.toLowerCase() === HOSPITAL_DUTY ? { ...x, extra: { ...x.extra, counts_as_present: true } } : x,
  );
}

/** What a student on hospital duty is marked with; until migration 64 is applied, "on duty" as before. */
export const hospitalDutyCode = (statuses: ReadonlyArray<{ code: string }>): "hospital_duty" | "on_duty" =>
  statuses.some((x) => x.code.toLowerCase() === HOSPITAL_DUTY) ? HOSPITAL_DUTY : "on_duty";

/**
 * Determines whether an approved C6 student leave pre-marks as `on_duty` or `leave`.
 */
export function matchLeaveStatusFromLeaveType(
  leaveTypeName?: string | null,
): "on_duty" | "leave" {
  if (!leaveTypeName) return "leave";
  return /\bon[\s_-]?duty\b|\bod\b/i.test(leaveTypeName) ? "on_duty" : "leave";
}

/**
 * Whether the time to correct saved attendance is over: so many hours after it was
 * saved (not after the class), or locked by hand in the past.
 */
export function isCorrectionOver(p: {
  isLocked: boolean | number;
  /** When it was first saved, in milliseconds. */
  savedAt: number;
  correctHours: number;
  now?: number;
}): boolean {
  if (p.isLocked === true || p.isLocked === 1) return true;
  if (!Number.isFinite(p.correctHours) || p.correctHours < 0) return false;
  return (p.now ?? Date.now()) >= p.savedAt + p.correctHours * 3600_000;
}

/**
 * Computes overall, theory, and practical attendance metrics from session record entries.
 * Classes missed for hospital duty are left out, unless the college counts them as present.
 */
export function computeAttendanceStats(
  entries: AttendanceEntryInput[],
  options: { countLeaveAsPresent: boolean },
): AttendanceSplitStats {
  let classesHeld = 0;
  let classesAttended = 0;
  let hoursHeld = 0;
  let hoursAttended = 0;

  let theoryClassesHeld = 0;
  let theoryClassesAttended = 0;
  let theoryHoursHeld = 0;
  let theoryHoursAttended = 0;

  let practicalClassesHeld = 0;
  let practicalClassesAttended = 0;
  let practicalHoursHeld = 0;
  let practicalHoursAttended = 0;

  for (const entry of entries) {
    if (isNotCounted(entry.statusCode, entry.statusExtra)) continue;
    const duration =
      Number.isFinite(entry.durationHours) && entry.durationHours > 0
        ? entry.durationHours
        : 1;
    const present = doesStatusCountAsPresent({
      statusCode: entry.statusCode,
      statusExtra: entry.statusExtra,
      countLeaveAsPresent: options.countLeaveAsPresent,
    });
    const category = resolveSessionCategory(entry.sessionTypeCode, entry.sessionTypeExtra);

    classesHeld += 1;
    hoursHeld += duration;
    if (present) {
      classesAttended += 1;
      hoursAttended += duration;
    }

    if (category === "practical") {
      practicalClassesHeld += 1;
      practicalHoursHeld += duration;
      if (present) {
        practicalClassesAttended += 1;
        practicalHoursAttended += duration;
      }
    } else {
      theoryClassesHeld += 1;
      theoryHoursHeld += duration;
      if (present) {
        theoryClassesAttended += 1;
        theoryHoursAttended += duration;
      }
    }
  }

  const roundedHoursHeld = roundHours(hoursHeld);
  const roundedHoursAttended = roundHours(hoursAttended);
  const roundedTheoryHoursHeld = roundHours(theoryHoursHeld);
  const roundedTheoryHoursAttended = roundHours(theoryHoursAttended);
  const roundedPracticalHoursHeld = roundHours(practicalHoursHeld);
  const roundedPracticalHoursAttended = roundHours(practicalHoursAttended);

  return {
    classesHeld,
    classesAttended,
    hoursHeld: roundedHoursHeld,
    hoursAttended: roundedHoursAttended,
    percentage: roundAttendancePct(roundedHoursAttended, roundedHoursHeld),
    theory: {
      classesHeld: theoryClassesHeld,
      classesAttended: theoryClassesAttended,
      hoursHeld: roundedTheoryHoursHeld,
      hoursAttended: roundedTheoryHoursAttended,
      percentage: roundAttendancePct(roundedTheoryHoursAttended, roundedTheoryHoursHeld),
    },
    practical: {
      classesHeld: practicalClassesHeld,
      classesAttended: practicalClassesAttended,
      hoursHeld: roundedPracticalHoursHeld,
      hoursAttended: roundedPracticalHoursAttended,
      percentage: roundAttendancePct(
        roundedPracticalHoursAttended,
        roundedPracticalHoursHeld,
      ),
    },
  };
}

export type OfferingEligibilityInput = {
  offeringId: number;
  courseCode: string;
  courseTitle: string;
  theoryHoursHeld: number;
  theoryPercentage: number | null;
  practicalHoursHeld: number;
  practicalPercentage: number | null;
  overallPercentage: number | null;
};

/**
 * Evaluates exam eligibility for a single offering based on held theory/practical components.
 */
export function evaluateOfferingEligibility(params: {
  theoryHoursHeld: number;
  theoryPercentage: number | null;
  practicalHoursHeld: number;
  practicalPercentage: number | null;
  minTheoryPct: number;
  minPracticalPct: number;
}): { eligible: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (
    params.theoryHoursHeld > 0 &&
    params.theoryPercentage !== null &&
    params.theoryPercentage < params.minTheoryPct
  ) {
    reasons.push(
      `Theory ${params.theoryPercentage.toFixed(2)}% is below ${params.minTheoryPct}%`,
    );
  }

  if (
    params.practicalHoursHeld > 0 &&
    params.practicalPercentage !== null &&
    params.practicalPercentage < params.minPracticalPct
  ) {
    reasons.push(
      `Practical ${params.practicalPercentage.toFixed(2)}% is below ${params.minPracticalPct}%`,
    );
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}

/**
 * Evaluates overall exam eligibility across all offerings and returns human-readable reasons.
 */
export function evaluateEnrollmentEligibility(params: {
  theoryPercentage: number | null;
  practicalPercentage: number | null;
  minTheoryPct: number;
  minPracticalPct: number;
  offerings?: OfferingEligibilityInput[];
}): { eligible: boolean; reasons: string[] } {
  const reasons: string[] = [];

  if (
    params.theoryPercentage !== null &&
    params.theoryPercentage < params.minTheoryPct
  ) {
    reasons.push(
      `Aggregate theory attendance is ${params.theoryPercentage.toFixed(2)}% (minimum required: ${params.minTheoryPct}%).`,
    );
  }

  if (
    params.practicalPercentage !== null &&
    params.practicalPercentage < params.minPracticalPct
  ) {
    reasons.push(
      `Aggregate practical attendance is ${params.practicalPercentage.toFixed(2)}% (minimum required: ${params.minPracticalPct}%).`,
    );
  }

  for (const off of params.offerings ?? []) {
    const offEval = evaluateOfferingEligibility({
      theoryHoursHeld: off.theoryHoursHeld,
      theoryPercentage: off.theoryPercentage,
      practicalHoursHeld: off.practicalHoursHeld,
      practicalPercentage: off.practicalPercentage,
      minTheoryPct: params.minTheoryPct,
      minPracticalPct: params.minPracticalPct,
    });
    if (!offEval.eligible) {
      reasons.push(`${off.courseCode} (${off.courseTitle}): ${offEval.reasons.join("; ")}.`);
    }
  }

  return {
    eligible: reasons.length === 0,
    reasons,
  };
}
