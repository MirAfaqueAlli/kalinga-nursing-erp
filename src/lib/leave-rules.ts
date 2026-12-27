export type LeaveEntitlementRuleDTO = {
  id: number;
  leaveTypeId: number;
  leaveTypeName: string;
  ayId: number;
  designationId: number | null;
  allowedDays: number;
  carryForwardDays: number;
  maxConsecutiveDays: number | null;
  minNoticeDays: number;
  requiresDocument: boolean;
  halfDayAllowed: boolean;
  allowExceed: boolean;
  isActive: boolean;
};

export type LeaveBalanceDTO = {
  id: number;
  staffId: number;
  ayId: number;
  leaveTypeId: number;
  leaveTypeName: string;
  allowedDays: number;
  availedDays: number;
  remainingDays: number;
  rule: LeaveEntitlementRuleDTO | null;
};

export type ExistingLeaveRecord = {
  leaveId: number;
  leaveTypeId: number;
  fromDate: string;
  toDate: string;
  days: number;
  status: string;
  /** Counts against another year's days: checked for overlap only. */
  otherYear?: boolean;
};

export type ValidateLeaveInput = {
  leaveTypeId: number;
  fromDate: string;
  toDate: string;
  halfDay: boolean;
  appliedDate: string;
  documentUrl: string | null;
  principalThresholdDays: number;
  entitlement: LeaveEntitlementRuleDTO | null;
  balance: { allowedDays: number; availedDays: number } | null;
  existingLeaves: readonly ExistingLeaveRecord[];
  scopeLabel?: "designation" | "programme year";
  /**
   * For leave types that skip Sundays and holidays: the holidays between the
   * dates. Leave out to count every calendar day.
   */
  skipHolidays?: ReadonlySet<string>;
};

export type ValidateLeaveResult = {
  valid: boolean;
  errors: string[];
  warnings: string[];
  days: number;
  requiresPrincipal: boolean;
  exceededBalance: boolean;
  exceededByDays: number;
};

/** Requests not finally decided yet: staff ("hod_approved") and students ("coordinator_approved") wait for the Principal. */
const WAITING_STATUSES: ReadonlySet<string> = new Set(["pending", "hod_approved", "coordinator_approved"]);

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export function isValidIsoDate(value: string): boolean {
  if (!ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y &&
    dt.getUTCMonth() === m - 1 &&
    dt.getUTCDate() === d
  );
}

export function todayKolkataIso(now: Date = new Date()): string {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(now);

  const year = parts.find((p) => p.type === "year")?.value ?? "2026";
  const month = parts.find((p) => p.type === "month")?.value ?? "01";
  const day = parts.find((p) => p.type === "day")?.value ?? "01";
  return `${year}-${month}-${day}`;
}

export function formatIndiaDate(iso: string | null | undefined): string {
  if (!iso || !ISO_DATE_RE.test(iso)) return iso ?? "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

export function toUtcDayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function calendarDayDiff(fromIso: string, toIso: string): number {
  return toUtcDayNumber(toIso) - toUtcDayNumber(fromIso);
}

export function inclusiveCalendarDays(fromIso: string, toIso: string): number {
  return calendarDayDiff(fromIso, toIso) + 1;
}

/**
 * Leave days between two dates. With `holidays` given, Sundays and those dates
 * are not counted; without it every calendar day is.
 */
export function countLeaveDays(
  fromIso: string,
  toIso: string,
  halfDay: boolean,
  holidays?: ReadonlySet<string>,
): number {
  let days = 0;
  if (!holidays) {
    days = inclusiveCalendarDays(fromIso, toIso);
  } else {
    const first = toUtcDayNumber(fromIso);
    const last = Math.min(toUtcDayNumber(toIso), first + 1000);
    for (let n = first; n <= last; n += 1) {
      const d = new Date(n * 86_400_000);
      if (d.getUTCDay() !== 0 && !holidays.has(d.toISOString().slice(0, 10))) days += 1;
    }
  }
  return halfDay ? Math.min(days, 1) * 0.5 : days;
}

/** No days set and "can go over": the type has no limit (unpaid leave), unless someone was given days by hand. */
export function isNoLimitRule(
  rule: { allowedDays: number; allowExceed: boolean },
  balance?: { allowedDays: number } | null,
): boolean {
  return rule.allowExceed && rule.allowedDays === 0 && !balance?.allowedDays;
}

/**
 * Which leave types skip Sundays and holidays, from the setting. Until someone
 * chooses, that is Casual Leave.
 */
export function leaveTypesSkippingHolidays(
  raw: unknown,
  types: ReadonlyArray<{ leaveTypeId: number; name: string }>,
): Set<number> {
  if (Array.isArray(raw)) return new Set(raw.map(Number).filter((n) => Number.isInteger(n) && n > 0));
  return new Set(types.filter((t) => /\bcasual\b/i.test(t.name)).map((t) => t.leaveTypeId));
}

/**
 * Why the staff member can't cancel their own leave, or null. Once approved
 * leave has begun, the days may already be used: the office cancels it.
 */
export function ownLeaveCancelError(p: { status: string; fromDate: string; today: string }): string | null {
  if (p.status === "rejected" || p.status === "cancelled") return `This leave is already ${p.status}.`;
  if (p.status === "approved" && p.fromDate <= p.today) {
    return "This leave has already started. Ask the Principal to cancel it.";
  }
  return null;
}

export function rangesOverlap(
  fromA: string,
  toA: string,
  fromB: string,
  toB: string,
): boolean {
  return fromA <= toB && fromB <= toA;
}

export function clipDateRange(
  fromDate: string,
  toDate: string,
  windowFrom: string,
  windowTo: string,
): { from: string; to: string } | null {
  if (!rangesOverlap(fromDate, toDate, windowFrom, windowTo)) return null;
  return {
    from: fromDate > windowFrom ? fromDate : windowFrom,
    to: toDate < windowTo ? toDate : windowTo,
  };
}

/**
 * Days a student is allowed after their leave rule changes. A balance still equal to
 * what the old rule gave follows the new rule; one changed by hand stays as it is.
 */
export function allowedAfterRuleChange(p: {
  currentAllowed: number | null;
  oldAllowed: number;
  newAllowed: number;
}): number {
  if (p.currentAllowed === null || p.currentAllowed === p.oldAllowed) return p.newAllowed;
  return p.currentAllowed;
}

export function computeEntitledAllowedDays(params: {
  baseAllowedDays: number;
  carryForwardCap: number;
  prevAllowedDays?: number;
  prevAvailedDays?: number;
}): number {
  const base = Math.max(0, Number(params.baseAllowedDays) || 0);
  const cap = Math.max(0, Number(params.carryForwardCap) || 0);
  if (
    cap === 0 ||
    params.prevAllowedDays == null ||
    params.prevAvailedDays == null
  ) {
    return Number(base.toFixed(2));
  }
  const prevRemaining = Math.max(
    0,
    Number(params.prevAllowedDays) - Number(params.prevAvailedDays),
  );
  const carried = Math.min(prevRemaining, cap);
  return Number((base + carried).toFixed(2));
}

export function validateLeaveApplication(
  input: ValidateLeaveInput,
): ValidateLeaveResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!isValidIsoDate(input.fromDate) || !isValidIsoDate(input.toDate)) {
    errors.push("Valid From and To dates (YYYY-MM-DD) are required.");
    return {
      valid: false,
      errors,
      warnings,
      days: 0,
      requiresPrincipal: false,
      exceededBalance: false,
      exceededByDays: 0,
    };
  }

  if (input.toDate < input.fromDate) {
    errors.push("To date cannot be before From date.");
    return {
      valid: false,
      errors,
      warnings,
      days: 0,
      requiresPrincipal: false,
      exceededBalance: false,
      exceededByDays: 0,
    };
  }

  if (input.halfDay && input.fromDate !== input.toDate) {
    errors.push("Half-day leave must start and end on the same date.");
  }

  const days = countLeaveDays(input.fromDate, input.toDate, input.halfDay, input.skipHolidays);
  if (days === 0) {
    errors.push(
      input.fromDate === input.toDate
        ? "That day is a Sunday or holiday: no leave is needed."
        : "Those days are all Sundays or holidays: no leave is needed.",
    );
  }

  const rule = input.entitlement;
  if (!rule) {
    const scope = input.scopeLabel ?? "designation";
    errors.push(
      `No active leave entitlement rule is configured for your ${scope} in this academic year.`,
    );
  } else {
    if (input.halfDay && !rule.halfDayAllowed) {
      errors.push(
        `Half-day leave is not allowed for '${rule.leaveTypeName}'.`,
      );
    }

    if (
      rule.maxConsecutiveDays != null &&
      days > rule.maxConsecutiveDays
    ) {
      errors.push(
        `Requested ${days} day(s) exceeds the maximum consecutive limit of ${rule.maxConsecutiveDays} day(s).`,
      );
    }

    if (rule.minNoticeDays > 0 && isValidIsoDate(input.appliedDate)) {
      const notice = calendarDayDiff(input.appliedDate, input.fromDate);
      if (notice < rule.minNoticeDays) {
        errors.push(
          `${rule.leaveTypeName} must be asked at least ${rule.minNoticeDays} ${rule.minNoticeDays === 1 ? "day" : "days"} before it starts.`,
        );
      }
    }

    if (rule.requiresDocument && !input.documentUrl?.trim()) {
      errors.push(
        `A supporting document is required for '${rule.leaveTypeName}'.`,
      );
    }
  }

  // Date overlap check against active pending/approved leaves
  const blockingStatuses = new Set([...WAITING_STATUSES, "approved"]);
  const overlapping = input.existingLeaves.find(
    (l) =>
      blockingStatuses.has(l.status) &&
      rangesOverlap(input.fromDate, input.toDate, l.fromDate, l.toDate),
  );
  if (overlapping) {
    errors.push(
      `Leave dates overlap with an existing ${overlapping.status.replace("_", " ")} request (${formatIndiaDate(overlapping.fromDate)} to ${formatIndiaDate(overlapping.toDate)}).`,
    );
  }

  // Balance check
  let exceededBalance = false;
  let exceededByDays = 0;

  // Nothing to run out of, e.g. unpaid leave.
  if (rule && !isNoLimitRule(rule, input.balance)) {
    const allowed = input.balance ? input.balance.allowedDays : rule.allowedDays;
    const availed = input.balance ? input.balance.availedDays : 0;
    const remaining = Number((allowed - availed).toFixed(2));
    const pendingSameTypeDays = input.existingLeaves
      .filter(
        (l) =>
          l.leaveTypeId === input.leaveTypeId &&
          !l.otherYear &&
          WAITING_STATUSES.has(l.status),
      )
      .reduce((sum, l) => sum + Number(l.days || 0), 0);
    const availableAfterPending = Number(
      (remaining - pendingSameTypeDays).toFixed(2),
    );

    if (days > remaining) {
      exceededBalance = true;
      exceededByDays = Number((days - Math.max(0, remaining)).toFixed(2));
      if (!rule.allowExceed) {
        errors.push(
          `Insufficient leave balance for '${rule.leaveTypeName}': requested ${days} day(s), remaining ${remaining} day(s).`,
        );
      } else {
        warnings.push(
          `Exceeds remaining balance by ${exceededByDays} day(s) (permitted by rule — will be recorded as excess / LOP if approved).`,
        );
      }
    } else if (days > availableAfterPending) {
      exceededBalance = true;
      exceededByDays = Number(
        (days - Math.max(0, availableAfterPending)).toFixed(2),
      );
      if (!rule.allowExceed) {
        errors.push(
          `Pending requests (${pendingSameTypeDays} day(s)) plus this request (${days} day(s)) exceed your remaining balance of ${remaining} day(s).`,
        );
      } else {
        warnings.push(
          `Including ${pendingSameTypeDays} pending day(s), this exceeds remaining balance by ${exceededByDays} day(s).`,
        );
      }
    }
  }

  const threshold = Math.max(0, Number(input.principalThresholdDays) || 0);
  const requiresPrincipal = days > threshold;

  return {
    valid: errors.length === 0,
    errors,
    warnings,
    days,
    requiresPrincipal,
    exceededBalance,
    exceededByDays,
  };
}

export type ApprovedLeaveSpanDTO = {
  leaveId: number;
  staffId: number;
  leaveTypeId: number;
  leaveTypeName: string;
  fromDate: string;
  toDate: string;
  clippedFrom: string;
  clippedTo: string;
  days: number;
  halfDay: boolean;
  halfDaySlot: string | null;
  reason: string | null;
};

export function clipApprovedLeaves(
  rows: readonly {
    leaveId: number;
    staffId: number;
    leaveTypeId: number;
    leaveTypeName: string;
    fromDate: string;
    toDate: string;
    days: number;
    halfDay: boolean;
    halfDaySlot: string | null;
    reason: string | null;
    status: string;
  }[],
  windowFrom: string,
  windowTo: string,
): ApprovedLeaveSpanDTO[] {
  const out: ApprovedLeaveSpanDTO[] = [];
  for (const r of rows) {
    if (r.status !== "approved") continue;
    const clipped = clipDateRange(r.fromDate, r.toDate, windowFrom, windowTo);
    if (!clipped) continue;
    out.push({
      leaveId: r.leaveId,
      staffId: r.staffId,
      leaveTypeId: r.leaveTypeId,
      leaveTypeName: r.leaveTypeName,
      fromDate: r.fromDate,
      toDate: r.toDate,
      clippedFrom: clipped.from,
      clippedTo: clipped.to,
      days: r.days,
      halfDay: r.halfDay,
      halfDaySlot: r.halfDaySlot,
      reason: r.reason,
    });
  }
  return out;
}

export type StudentLeaveLedgerEntry = {
  leaveId: number;
  fromDate: string;
  toDate: string;
  dateRangeLabel: string;
  days: number;
  reason: string | null;
  status: string;
};

export type StudentLeaveLedgerTypeRow = {
  leaveTypeId: number;
  leaveTypeName: string;
  allowedDays: number;
  availedDays: number;
  remainingDays: number;
  entries: StudentLeaveLedgerEntry[];
};

export function buildLeaveLedgerByType(params: {
  balances: ReadonlyArray<{
    leaveTypeId: number;
    leaveTypeName: string;
    allowedDays: number;
    availedDays: number;
  }>;
  leaves: ReadonlyArray<{
    leaveId: number;
    leaveTypeId: number | null;
    leaveTypeName: string;
    fromDate: string;
    toDate: string;
    days: number;
    reason: string | null;
    status: string;
  }>;
  includeAllStatuses?: boolean;
}): StudentLeaveLedgerTypeRow[] {
  const byType = new Map<number, StudentLeaveLedgerTypeRow>();
  const extraNonIdRows = new Map<string, StudentLeaveLedgerTypeRow>();

  for (const b of params.balances) {
    const allowed = Number(b.allowedDays) || 0;
    const availed = Number(b.availedDays) || 0;
    byType.set(b.leaveTypeId, {
      leaveTypeId: b.leaveTypeId,
      leaveTypeName: b.leaveTypeName,
      allowedDays: Number(allowed.toFixed(2)),
      availedDays: Number(availed.toFixed(2)),
      remainingDays: Number((allowed - availed).toFixed(2)),
      entries: [],
    });
  }

  const sortedLeaves = [...params.leaves].sort((a, b) =>
    a.fromDate === b.fromDate ? a.leaveId - b.leaveId : a.fromDate.localeCompare(b.fromDate),
  );

  for (const l of sortedLeaves) {
    if (!params.includeAllStatuses && l.status !== "approved") continue;
    const entry: StudentLeaveLedgerEntry = {
      leaveId: l.leaveId,
      fromDate: l.fromDate,
      toDate: l.toDate,
      dateRangeLabel:
        l.fromDate === l.toDate
          ? formatIndiaDate(l.fromDate)
          : `${formatIndiaDate(l.fromDate)} - ${formatIndiaDate(l.toDate)}`,
      days: Number(l.days) || 0,
      reason: l.reason,
      status: l.status,
    };

    if (l.leaveTypeId != null) {
      let bucket = byType.get(l.leaveTypeId);
      if (!bucket) {
        bucket = {
          leaveTypeId: l.leaveTypeId,
          leaveTypeName: l.leaveTypeName,
          allowedDays: 0,
          availedDays: l.status === "approved" ? Number(entry.days.toFixed(2)) : 0,
          remainingDays: l.status === "approved" ? Number((-entry.days).toFixed(2)) : 0,
          entries: [],
        };
        byType.set(l.leaveTypeId, bucket);
      }
      bucket.entries.push(entry);
    } else {
      const key = l.leaveTypeName || "Leave";
      let bucket = extraNonIdRows.get(key);
      if (!bucket) {
        bucket = {
          leaveTypeId: 0,
          leaveTypeName: key,
          allowedDays: 0,
          availedDays: l.status === "approved" ? Number(entry.days.toFixed(2)) : 0,
          remainingDays: l.status === "approved" ? Number((-entry.days).toFixed(2)) : 0,
          entries: [],
        };
        extraNonIdRows.set(key, bucket);
      }
      bucket.entries.push(entry);
    }
  }

  return [...byType.values(), ...extraNonIdRows.values()].sort((a, b) =>
    a.leaveTypeName.localeCompare(b.leaveTypeName),
  );
}
