/** Fee Setup without the database: reading the forms, totals, and what a change does to the bills. */
import { computeFeePlanBreakdown, doesFeeHeadApply, paiseToRupees, toPaise, type FeeAppliesTo, type FirstDueRule } from "./fee-calc";
import { readRupees, rupees } from "./fees-overview-rules";

export type FeeType = { headId: number; name: string; appliesTo: FeeAppliesTo };
/** One amount of a year's fee. `first`: all of it with the first instalment, not split. */
export type FeeLine = { headId: number; amount: number; first: boolean };

export const WHO_PAYS: Record<FeeAppliesTo, string> = {
  all: "All students",
  hostellers: "Hostel students",
  day_scholars: "Day students",
};
export const isWhoPays = (x: string): x is FeeAppliesTo => Object.hasOwn(WHO_PAYS, x);

export type Totals = { day: number; hostel: number };

export function feeTotals(lines: readonly FeeLine[], types: readonly FeeType[]): Totals {
  const who = new Map(types.map((t) => [t.headId, t.appliesTo]));
  const sum = (hostel: boolean) =>
    paiseToRupees(lines.reduce((n, l) => n + (doesFeeHeadApply(who.get(l.headId) ?? "all", hostel) ? toPaise(l.amount) : 0), 0));
  return { day: sum(false), hostel: sum(true) };
}

/** Reads `amount-<key><headId>` and `first-<key><headId>`; empty or 0 means this fee type is not in the fee. */
export function readFeeLines(get: (name: string) => string, types: readonly FeeType[], key = ""): { lines: FeeLine[] } | { error: string } {
  const lines: FeeLine[] = [];
  for (const t of types) {
    const raw = get(`amount-${key}${t.headId}`).trim();
    if (raw === "" || /^0+(\.0+)?$/.test(raw)) continue;
    const amount = readRupees(raw);
    if (amount === null) return { error: `Check the amount of ${t.name}.` };
    lines.push({ headId: t.headId, amount, first: get(`first-${key}${t.headId}`) === "1" });
  }
  if (lines.length === 0) return { error: "Enter at least one amount." };
  const { day, hostel } = feeTotals(lines, types);
  if (day === 0 || hostel === 0) return { error: `${day === 0 ? "Day" : "Hostel"} students would have nothing to pay. Enter an amount that they pay too.` };
  return { lines };
}

const lineKey = (lines: readonly FeeLine[]) =>
  lines
    .map((l) => `${l.headId}:${toPaise(l.amount)}:${l.first ? 1 : 0}`)
    .sort()
    .join("|");
export const sameFee = (a: readonly FeeLine[], b: readonly FeeLine[]) => lineKey(a) === lineKey(b);

/** "₹75,000", or "Day student ₹62,000, hostel student ₹82,000". */
export function totalsText(t: Totals): string {
  return t.day === t.hostel ? rupees(t.day) : `Day student ${rupees(t.day)}, hostel student ${rupees(t.hostel)}`;
}

/** A bill of this fee: the year's fees on it, all that is on it, and what was paid. */
export type FeeBill = { hostel: boolean; fees: number; total: number; paid: number };
export type BillChange = {
  students: number;
  groups: Array<{ label: string; students: number; from: number; to: number; next: number }>;
  /** Students who have paid more already than their new bill. */
  over: number;
};

/** What would happen to the bills if everybody got the new amounts. */
export function billChange(bills: readonly FeeBill[], next: Totals): BillChange {
  const groups = [false, true].flatMap((hostel) => {
    const mine = bills.filter((b) => b.hostel === hostel);
    if (mine.length === 0) return [];
    const now = mine.map((b) => b.fees);
    return [{ label: hostel ? "Hostel students" : "Day students", students: mine.length, from: Math.min(...now), to: Math.max(...now), next: hostel ? next.hostel : next.day }];
  });
  const over = bills.filter((b) => toPaise(b.paid) > toPaise(b.total - b.fees + (b.hostel ? next.hostel : next.day))).length;
  return { students: bills.length, groups, over };
}

export type DueSettings = { rule: FirstDueRule; day: number };

/** The instalments of a fee, as a student would get them today (or on the first day, when the year has not begun). */
export function showInstalments(p: {
  lines: readonly FeeLine[];
  types: readonly FeeType[];
  hostel: boolean;
  plan: { name: string; count: number; months: number };
  due: DueSettings;
  year: { startDate: string | null; endDate: string | null };
  today: string;
}): Array<{ due: string; amount: number }> {
  const type = new Map(p.types.map((t) => [t.headId, t]));
  return computeFeePlanBreakdown({
    items: p.lines.map((l) => ({
      itemId: l.headId,
      headId: l.headId,
      headName: "",
      appliesTo: type.get(l.headId)?.appliesTo ?? "all",
      isRefundable: false,
      amount: l.amount,
      isOneTime: l.first,
    })),
    isHosteller: p.hostel,
    plan: { planId: 0, name: p.plan.name, monthsPerInstallment: p.plan.months, installmentsPerYear: p.plan.count },
    startDate: p.year.startDate && p.year.startDate > p.today ? p.year.startDate : p.today,
    academicYearStartDate: p.year.startDate,
    academicYearEndDate: p.year.endDate,
    firstDueRule: p.due.rule,
    dueDayOfMonth: p.due.day,
  }).installments.map((i) => ({ due: i.dueDate, amount: i.amount }));
}

const whole = (raw: string, min: number, max: number): number | null => {
  const n = /^\d{1,4}$/.test(raw.trim()) ? Number(raw) : NaN;
  return n >= min && n <= max ? n : null;
};

export function readPlan(raw: { name: string; count: string; months: string }): { name: string; count: number; months: number } | { error: string } {
  const name = raw.name.trim().replace(/\s+/g, " ");
  if (name.length < 2 || name.length > 100) return { error: "Enter a name." };
  const count = whole(raw.count, 1, 12);
  if (count === null) return { error: "Enter the number of instalments, from 1 to 12." };
  if (count === 1) return { name, count, months: 12 };
  const months = whole(raw.months, 1, 11);
  if (months === null) return { error: "Enter how many months lie between two instalments." };
  if ((count - 1) * months > 11) return { error: `${count} instalments, ${months} months apart, are longer than one year.` };
  return { name, count, months };
}

export function readDueSettings(raw: { days: string; from: string; day: string }): DueSettings | { error: string } {
  const days = whole(raw.days, 0, 365);
  if (days === null) return { error: "Enter the number of days for the first instalment." };
  if (raw.from !== "admission_plus_days" && raw.from !== "academic_year_start") return { error: "Choose from when the days are counted." };
  const day = whole(raw.day, 1, 31);
  if (day === null) return { error: "Enter a day of the month, from 1 to 31." };
  return { rule: { mode: raw.from, offsetDays: days }, day };
}

const daysText = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
export function firstDueText(rule: FirstDueRule): string {
  const from = rule.mode === "academic_year_start" ? "the academic year begins" : "the student gets the bill";
  return rule.offsetDays === 0 ? `On the day ${from}` : `${daysText(rule.offsetDays)} after ${from}`;
}

export function readFine(raw: { after: string; perDay: string; most: string }): { afterDays: number; perDay: number; most: number } | { error: string } {
  const afterDays = whole(raw.after, 0, 365);
  if (afterDays === null) return { error: "Enter after how many days the fine begins." };
  const perDay = readRupees(raw.perDay);
  if (perDay === null) return { error: "Enter how much is added each day." };
  const most = readRupees(raw.most);
  if (most === null) return { error: "Enter the most a student can be fined for one instalment." };
  if (most < perDay) return { error: "The most can't be less than one day's fine." };
  return { afterDays, perDay, most };
}

export function fineText(r: { afterDays: number; perDay: number; most: number }): string {
  const begins = r.afterDays === 0 ? "From the day after the last date" : `When an instalment is more than ${daysText(r.afterDays)} late`;
  return `${begins}: ${rupees(r.perDay)} a day, at most ${rupees(r.most)}`;
}
