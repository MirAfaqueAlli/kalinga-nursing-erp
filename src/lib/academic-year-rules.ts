/**
 * Academic years: dates and labels, and which leave rules to copy into a new year.
 * What a year still needs is in year-steps-rules.ts. Pure, so it can be unit tested.
 */

export type YearSpan = {
  ayId: number;
  label: string;
  startDate: string | null;
  endDate: string | null;
  isCurrent: boolean;
};

// ---------------------------------------------------------------------------
// Dates and labels
// ---------------------------------------------------------------------------

const ISO = /^\d{4}-\d{2}-\d{2}$/;

function addDays(iso: string, days: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

function addYears(iso: string, years: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const dt = new Date(Date.UTC(y + years, m - 1, d));
  // 29 Feb + 1 year rolls to 1 Mar; step back to 28 Feb.
  if (dt.getUTCMonth() !== m - 1) dt.setUTCDate(0);
  return dt.toISOString().slice(0, 10);
}

/** "2027-08-01" → "2028-07-31": one year less a day. */
export function defaultEndDate(startDate: string): string {
  const [y, m, d] = startDate.split("-").map(Number);
  // Same day next year, less a day (29 Feb rolls to 1 Mar first, so this gives 28 Feb).
  return new Date(Date.UTC(y + 1, m - 1, d - 1)).toISOString().slice(0, 10);
}

/** The label for a year with these dates: "2027-28", or "2027" within one calendar year. */
export function suggestLabel(startDate: string, endDate: string): string {
  const a = startDate.slice(0, 4);
  const b = endDate.slice(0, 4);
  return a === b ? a : `${a}-${b.slice(2)}`;
}

/** The next year's start date and end date, following on from the latest year. */
export function suggestNextYear(years: readonly YearSpan[]): { startDate: string; endDate: string; label: string } | null {
  const ends = years.map((y) => y.endDate).filter((d): d is string => Boolean(d && ISO.test(d))).sort();
  const lastEnd = ends[ends.length - 1];
  if (!lastEnd) return null;
  const startDate = addDays(lastEnd, 1);
  const endDate = defaultEndDate(startDate);
  return { startDate, endDate, label: suggestLabel(startDate, endDate) };
}

/** Problems with a year's dates and label, or null. An empty label means "use the suggested one". */
export function yearDetailsProblem(input: { label: string; startDate: string; endDate: string }): string | null {
  const { startDate, endDate } = input;
  if (!ISO.test(startDate) || !ISO.test(endDate)) return "Enter both the start date and the end date.";
  if (endDate <= startDate) return "The end date must be after the start date.";
  if (endDate >= addYears(startDate, 1)) {
    return "An academic year can't be longer than one year. Check the end date.";
  }
  if (endDate < addDays(addYears(startDate, 1), -60)) {
    return "An academic year should run for about a year. Check the end date.";
  }
  const label = input.label.trim();
  const suggested = suggestLabel(startDate, endDate);
  const long = `${startDate.slice(0, 4)}-${endDate.slice(0, 4)}`;
  if (label && label !== suggested && label !== long) {
    return `The name should be ${suggested} to match these dates.`;
  }
  return null;
}

export function sortYears<T extends YearSpan>(years: readonly T[]): T[] {
  return [...years].sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? "") || b.ayId - a.ayId);
}

/** The year that starts just before `ayId`, or null. */
export function previousYear<T extends YearSpan>(years: readonly T[], ayId: number): T | null {
  const start = years.find((y) => y.ayId === ayId)?.startDate;
  if (!start) return null;
  return (
    years
      .filter((y) => y.startDate != null && y.startDate < start)
      .sort((a, b) => b.startDate!.localeCompare(a.startDate!))[0] ?? null
  );
}

export type YearPhase = "current" | "upcoming" | "past";

export function yearPhase(y: YearSpan, current: YearSpan | null): YearPhase {
  if (y.isCurrent) return "current";
  if (!current?.startDate || !y.startDate) return "past";
  return y.startDate > current.startDate ? "upcoming" : "past";
}

/** The numbers on a year's card. */
export type YearFacts = {
  /** Active enrollments in this year. */
  students: number;
  classOfferings: number;
  /** Years of study with a fee. */
  fees: number;
  staffLeaveRules: number;
  studentLeaveRules: number;
  holidays: number;
};

export function formatDdMmYyyy(iso: string | null | undefined): string {
  if (!iso || !ISO.test(iso)) return "—";
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

// ---------------------------------------------------------------------------
// Copying leave rules into a new year
// ---------------------------------------------------------------------------

export type LeaveRuleRow = {
  leaveTypeId: number;
  designationId: number | null;
  programmeId: number | null;
  yearNo: number | null;
};

/** Staff rules name a designation; student rules name a programme and year of study. */
export function leaveRuleKind(r: LeaveRuleRow): "staff" | "student" | null {
  if (r.designationId != null) return "staff";
  if (r.programmeId != null && r.yearNo != null) return "student";
  return null;
}

function ruleKey(r: LeaveRuleRow): string {
  return [r.leaveTypeId, r.designationId ?? "", r.programmeId ?? "", r.yearNo ?? ""].join("|");
}

/**
 * The source rules to copy: those of the allowed kinds that the target year
 * does not already have (same leave type and same designation or programme/year).
 */
export function planLeaveRuleCopy<T extends LeaveRuleRow>(
  source: readonly T[],
  target: readonly LeaveRuleRow[],
  allowed: { staff: boolean; student: boolean },
): { copy: T[]; alreadyThere: number } {
  const have = new Set(target.map(ruleKey));
  const copy: T[] = [];
  let alreadyThere = 0;
  for (const r of source) {
    const kind = leaveRuleKind(r);
    if (!kind || !allowed[kind]) continue;
    if (have.has(ruleKey(r))) {
      alreadyThere += 1;
      continue;
    }
    have.add(ruleKey(r));
    copy.push(r);
  }
  return { copy, alreadyThere };
}
