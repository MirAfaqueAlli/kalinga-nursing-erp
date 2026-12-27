/**
 * Academic years: label checks, "get next year ready" list, the warnings shown
 * before switching the current year, and which leave rules to copy into a new
 * year. Pure (no database), so it can be unit tested.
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

// ---------------------------------------------------------------------------
// What a year needs
// ---------------------------------------------------------------------------

export type YearFacts = {
  ayId: number;
  /** Active enrollments in this year. */
  students: number;
  classOfferings: number;
  staffLeaveRules: number;
  studentLeaveRules: number;
  holidays: number;
  /** Active programmes with no fees in this year. */
  programmesWithoutFees: string[];
  /** Active programmes with no batch starting in this year's first calendar year. */
  programmesWithoutNewBatch: string[];
  /** Batches still with students in the year before, i.e. not promoted yet. */
  batchesToPromote: Array<{ batchId: number; name: string; students: number }>;
  /** The year before this one (where students are promoted from), if any. */
  previousYear: { ayId: number; label: string } | null;
};

export type ReadyStatus = "done" | "todo" | "warn";

export type ReadyItem = {
  id: string;
  title: string;
  status: ReadyStatus;
  detail: string;
  href: string;
  linkLabel: string;
};

function plural(n: number, one: string, many = `${one}s`): string {
  return `${n} ${n === 1 ? one : many}`;
}

function names(list: string[], max = 4): string {
  return list.length <= max ? list.join(", ") : `${list.slice(0, max).join(", ")} and ${list.length - max} more`;
}

/** The "get this year ready" list for a year that is not current yet. */
export function yearReadiness(year: YearSpan, f: YearFacts): ReadyItem[] {
  const items: ReadyItem[] = [];
  const from = f.previousYear;

  items.push({
    id: "fees",
    title: "Fees",
    status: f.programmesWithoutFees.length === 0 ? "done" : "todo",
    detail:
      f.programmesWithoutFees.length === 0
        ? "Every programme has fees for this year."
        : `Missing for ${names(f.programmesWithoutFees)}. Copy last year's fees and change the amounts.`,
    href: "/fees/setup",
    linkLabel: "Open Fee Setup",
  });

  const leaveMissing = [
    f.staffLeaveRules === 0 ? "staff" : null,
    f.studentLeaveRules === 0 ? "student" : null,
  ].filter((v): v is string => Boolean(v));
  items.push({
    id: "leave-rules",
    title: "Leave rules",
    status: leaveMissing.length === 0 ? "done" : "todo",
    detail:
      leaveMissing.length === 0
        ? `${plural(f.staffLeaveRules, "staff rule")} and ${plural(f.studentLeaveRules, "student rule")}.`
        : `No ${leaveMissing.join(" or ")} leave rules yet. Without them, people get 0 leave days. Use “Copy leave rules” below.`,
    href: "/staff/leave-rules",
    linkLabel: "Open Leave Rules",
  });

  items.push({
    id: "holidays",
    title: "Holidays",
    status: f.holidays > 0 ? "done" : "todo",
    detail: f.holidays > 0 ? `${plural(f.holidays, "holiday")} entered.` : "No holidays entered for this year.",
    href: "/academics/calendar",
    linkLabel: "Open Academic Calendar",
  });

  items.push({
    id: "intake",
    title: "Batch for new admissions",
    status: f.programmesWithoutNewBatch.length === 0 ? "done" : "warn",
    detail:
      f.programmesWithoutNewBatch.length === 0
        ? `Every programme has a batch starting in ${year.startDate?.slice(0, 4) ?? "this year"}.`
        : `No batch starting in ${year.startDate?.slice(0, 4) ?? "this year"} for ${names(f.programmesWithoutNewBatch)}. Needed only if that programme admits students this year.`,
    href: "/admissions/batches",
    linkLabel: "Open Batches",
  });

  items.push({
    id: "promotions",
    title: from ? `Students moved on from ${from.label}` : "Students moved on",
    status: !from ? "done" : f.batchesToPromote.length === 0 ? "done" : "todo",
    detail: !from
      ? "There is no earlier year to promote from."
      : f.batchesToPromote.length === 0
        ? `Every batch in ${from.label} has been promoted, detained or completed.`
        : `Still in ${from.label}: ${names(f.batchesToPromote.map((b) => `${b.name} (${b.students})`))}. Promote them once results are final.`,
    href: from && f.batchesToPromote[0]
      ? `/students/promotions?batchId=${f.batchesToPromote[0].batchId}&fromAyId=${from.ayId}`
      : "/students/promotions",
    linkLabel: "Open Promotions",
  });

  items.push({
    id: "classes",
    title: "Subjects and timetable",
    status: f.classOfferings > 0 ? "done" : "todo",
    detail:
      f.classOfferings > 0
        ? `${plural(f.classOfferings, "subject")} from the Curriculum. Check teachers and the timetable.`
        : "Subjects come from the Curriculum once you open the page. Choose teachers, then build the timetable.",
    href: "/academics/offerings",
    linkLabel: "Open Subjects & Teachers",
  });

  return items;
}

/**
 * Warnings shown before making `target` the current year. Nothing here blocks
 * the switch; it is the admin's call.
 */
export function switchWarnings(params: {
  target: YearSpan;
  current: YearSpan | null;
  today: string;
  facts: YearFacts;
}): string[] {
  const { target, current, today, facts } = params;
  const out: string[] = [];

  if (current?.startDate && target.startDate && target.startDate < current.startDate) {
    out.push(`${target.label} is earlier than ${current.label}. Switching back is usually only done to correct a mistake.`);
  }
  if (target.startDate && today < target.startDate) {
    out.push(`${target.label} has not started yet (it starts on ${formatDdMmYyyy(target.startDate)}).`);
  } else if (target.endDate && today > target.endDate) {
    out.push(`${target.label} has already ended (on ${formatDdMmYyyy(target.endDate)}).`);
  }
  if (facts.previousYear && facts.batchesToPromote.length > 0) {
    const n = facts.batchesToPromote.reduce((s, b) => s + b.students, 0);
    out.push(
      `${plural(n, "student")} in ${names(facts.batchesToPromote.map((b) => b.name))} ${n === 1 ? "is" : "are"} still in ${facts.previousYear.label}. Until they are promoted they won't appear in ${target.label}'s classes, attendance or fees.`,
    );
  }
  if (facts.students === 0) out.push(`No students are enrolled in ${target.label} yet.`);
  if (facts.staffLeaveRules === 0 || facts.studentLeaveRules === 0) {
    out.push("Leave rules for this year are missing, so leave balances would be 0.");
  }
  if (facts.programmesWithoutFees.length > 0) out.push(`No fees yet for ${names(facts.programmesWithoutFees)}.`);
  if (facts.classOfferings === 0) out.push("No classes are set up for this year, so timetable and attendance pages will be empty.");
  if (facts.holidays === 0) out.push("No holidays are entered for this year.");
  return out;
}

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
