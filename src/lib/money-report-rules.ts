/** The two fee reports (pure): the money of a period, and the fees of one academic year. */
import { yearLabel } from "@/lib/counter-rules";
import { differenceText, type DayRow } from "@/lib/day-close-rules";
import { addDaysIsoUtc } from "@/lib/fee-calc";
import { hasNoBill, rupees, type FeeRow } from "@/lib/fees-overview-rules";
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";
import { isVoidKind } from "@/lib/receipt-rules";
import { CREDIT_TRANSFER_MODE } from "@/lib/refund-rules";
import type { XlsxCell, XlsxSheet } from "@/lib/xlsx-write";

type Params = Record<string, string | string[] | undefined>;
const text = (sp: Params, name: string) => {
  const v = sp[name];
  return typeof v === "string" ? v.trim() : "";
};
const id = (raw: string) => (/^[1-9]\d{0,8}$/.test(raw) ? Number(raw) : null);

// ---- Money received: the period -----------------------------------------------------------

export type MoneyFilter = { from: string; to: string; course: number | null; year: number | null };

const monthStart = (iso: string) => `${iso.slice(0, 7)}-01`;

/** Without dates it is this month. A date that is none, or is still to come, never reaches the database. */
export function readMoneyFilter(sp: Params, today: string): MoneyFilter {
  const day = (name: string) => {
    const v = text(sp, name);
    return isValidIsoDate(v) ? (v > today ? today : v) : "";
  };
  let [from, to] = [day("from"), day("to")];
  if (!to) to = today;
  if (!from) from = monthStart(to);
  if (from > to) [from, to] = [to, from];
  const year = id(text(sp, "year"));
  return { from, to, course: id(text(sp, "course")), year: year !== null && year <= 9 ? year : null };
}

export function moneyQuery(f: MoneyFilter): string {
  const out = new URLSearchParams({ from: f.from, to: f.to });
  if (f.course) out.set("course", String(f.course));
  if (f.year) out.set("year", String(f.year));
  return out.toString();
}

/** The periods to choose with one click. */
export function quickPeriods(today: string, session: { startDate: string | null; endDate: string | null } | null) {
  const last = addDaysIsoUtc(monthStart(today), -1);
  return [
    { label: "Today", from: today, to: today },
    { label: "This month", from: monthStart(today), to: today },
    { label: "Last month", from: monthStart(last), to: last },
    ...(session?.startDate && session.startDate <= today
      ? [{ label: "This academic year", from: session.startDate, to: session.endDate && session.endDate < today ? session.endDate : today }]
      : []),
  ];
}

export function moneyPeriodText(f: Pick<MoneyFilter, "from" | "to">): string {
  return f.from === f.to ? formatIndiaDate(f.from) : `${formatIndiaDate(f.from)} to ${formatIndiaDate(f.to)}`;
}

// ---- Money received: the tables -------------------------------------------------------------

export type MoneyRow = {
  paymentId: number;
  reversedPaymentId: number | null;
  gatewayStatus: string | null;
  mode: string | null;
  modeLabel: string;
  day: string;
  amountPaise: number;
  programmeName: string;
  yearNo: number;
  /** Which fees it paid for. */
  parts: ReadonlyArray<{ bucket: string; paise: number }>;
};
/** `voided`: cheques that came back, and receipts cancelled on a later day. */
export type MoneyLine = { key: string; label: string; received: number; givenBack: number; voided: number; remains: number };
export type HeadName = { headId: number; name: string; isDeposit: boolean };
export type MoneyReport = {
  total: MoneyLine;
  modes: MoneyLine[];
  fees: MoneyLine[];
  feesTotal: MoneyLine;
  /** Caution deposits: the college gives this money back one day. */
  deposits: MoneyLine[];
  courses: MoneyLine[];
  /** By day, or by month when the period is long; the key is "2026-12-26" or "2026-12". */
  days: MoneyLine[];
  byMonth: boolean;
};

/** Moved money never came in, and a receipt cancelled the same day never was one. */
function realMoney(rows: readonly MoneyRow[]): MoneyRow[] {
  const dayOf = new Map(rows.map((r) => [r.paymentId, r.day]));
  const gone = new Set<number>();
  for (const r of rows) {
    if (r.gatewayStatus !== "receipt_cancelled" || r.reversedPaymentId === null || dayOf.get(r.reversedPaymentId) !== r.day) continue;
    gone.add(r.paymentId).add(r.reversedPaymentId);
  }
  return rows.filter((r) => !gone.has(r.paymentId) && r.mode !== CREDIT_TRANSFER_MODE && r.gatewayStatus !== "credit_transfer");
}

type Paise = { received: number; givenBack: number; voided: number };
class Sums {
  private rows = new Map<string, Paise & { label: string }>();
  add(key: string, label: string, paise: number, voided: boolean) {
    const x = this.rows.get(key) ?? { label, received: 0, givenBack: 0, voided: 0 };
    if (paise >= 0) x.received += paise;
    else if (voided) x.voided -= paise;
    else x.givenBack -= paise;
    this.rows.set(key, x);
  }
  lines(): MoneyLine[] {
    return [...this.rows].map(([key, x]) => line(key, x.label, x));
  }
}
const line = (key: string, label: string, x: Paise): MoneyLine => ({
  key,
  label,
  received: x.received / 100,
  givenBack: x.givenBack / 100,
  voided: x.voided / 100,
  remains: (x.received - x.givenBack - x.voided) / 100,
});
export function sumLines(label: string, lines: readonly MoneyLine[]): MoneyLine {
  const p = (pick: (l: MoneyLine) => number) => lines.reduce((n, l) => n + Math.round(pick(l) * 100), 0);
  return line("total", label, { received: p((l) => l.received), givenBack: p((l) => l.givenBack), voided: p((l) => l.voided) });
}

const MOST_DAYS = 62;
const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (key: string) => `${MONTHS[Number(key.slice(5, 7)) - 1]} ${key.slice(0, 4)}`;

export function buildMoneyReport(all: readonly MoneyRow[], heads: readonly HeadName[], period: Pick<MoneyFilter, "from" | "to">): MoneyReport {
  const byMonth = addDaysIsoUtc(period.from, MOST_DAYS) <= period.to;
  const headOf = new Map(heads.map((h) => [`head:${h.headId}`, h]));
  const [total, modes, fees, deposits, courses, days] = [new Sums(), new Sums(), new Sums(), new Sums(), new Sums(), new Sums()];
  for (const r of realMoney(all)) {
    const voided = isVoidKind(r.gatewayStatus);
    total.add("total", "Total", r.amountPaise, voided);
    modes.add(r.mode ?? "", r.modeLabel, r.amountPaise, voided);
    courses.add(`${r.programmeName}:${r.yearNo}`, `${r.programmeName}, ${yearLabel(r.yearNo)}`, r.amountPaise, voided);
    const key = byMonth ? r.day.slice(0, 7) : r.day;
    days.add(key, byMonth ? monthName(key) : formatIndiaDate(key), r.amountPaise, voided);
    for (const p of r.parts) {
      const head = headOf.get(p.bucket);
      (head?.isDeposit ? deposits : fees).add(p.bucket, head?.name ?? (p.bucket === "late_fine" ? "Late fine" : "Other charges"), p.paise, voided);
    }
  }
  const most = (a: MoneyLine, b: MoneyLine) => b.received - a.received || a.label.localeCompare(b.label);
  const feeLines = fees.lines().sort(most);
  return {
    total: total.lines()[0] ?? line("total", "Total", { received: 0, givenBack: 0, voided: 0 }),
    modes: modes.lines().sort(most),
    fees: feeLines,
    feesTotal: sumLines("Fees of the college", feeLines),
    deposits: deposits.lines().sort(most),
    courses: courses.lines().sort((a, b) => a.key.localeCompare(b.key)),
    days: days.lines().sort((a, b) => a.key.localeCompare(b.key)),
    byMonth,
  };
}

/** "−₹800" when more went back than came in. */
export const signedRupees = (n: number) => (n < 0 ? `−${rupees(-n)}` : rupees(n));

export type MoneyColumn = { key: "received" | "givenBack" | "voided" | "remains"; label: string };
/** A column of nothing but zeros is left out; without them "received" is all there is. */
export function moneyColumns(total: MoneyLine): MoneyColumn[] {
  const out: MoneyColumn[] = [{ key: "received", label: "Received" }];
  if (total.givenBack !== 0) out.push({ key: "givenBack", label: "Given back" });
  if (total.voided !== 0) out.push({ key: "voided", label: "Returned or cancelled" });
  if (out.length > 1) out.push({ key: "remains", label: "Remains" });
  return out;
}

/** Every table of the report in the order it is read, for the page, the paper and Excel. */
export type MoneyTable = { id: "modes" | "fees" | "courses" | "days"; title: string; first: string; groups: Array<{ lines: MoneyLine[]; sum: MoneyLine | null }>; total: MoneyLine };
export function moneyTables(r: MoneyReport): MoneyTable[] {
  const one = (lines: MoneyLine[]) => [{ lines, sum: null }];
  return [
    { id: "modes", title: "Cash, UPI and cheque", first: "Paid by", groups: one(r.modes), total: r.total },
    {
      id: "fees",
      title: "By fee",
      first: "Fee",
      groups: r.deposits.length > 0 ? [{ lines: r.fees, sum: r.feesTotal }, { lines: r.deposits, sum: null }] : one(r.fees),
      total: r.total,
    },
    { id: "courses", title: "By course and year", first: "Course and year", groups: one(r.courses), total: r.total },
    { id: "days", title: r.byMonth ? "Month by month" : "Day by day", first: r.byMonth ? "Month" : "Day", groups: one(r.days), total: r.total },
  ];
}

// ---- Money received: the cash, from Day Close --------------------------------------------------

export type CashLine = { userId: number; name: string; taken: number; givenBack: number; banked: number; difference: number; inHand: number };
export type CashPart = { people: CashLine[]; total: CashLine; notClosed: number };

/** What happened to the cash in the period, and what each person still holds today. */
export function buildCashPart(x: {
  days: ReadonlyArray<Pick<DayRow, "userId" | "name" | "day" | "status" | "taken" | "givenBack" | "difference">>;
  holders: ReadonlyArray<{ userId: number; name: string; inHand: number }>;
  /** Of the period, without the cancelled ones. */
  deposits: ReadonlyArray<{ userId: number; name: string; amount: number }>;
  from: string;
  to: string;
  today: string;
}): CashPart {
  const people = new Map<number, CashLine>();
  const of = (p: { userId: number; name: string }) => {
    let l = people.get(p.userId);
    if (!l) people.set(p.userId, (l = { userId: p.userId, name: p.name, taken: 0, givenBack: 0, banked: 0, difference: 0, inHand: 0 }));
    return l;
  };
  // Kept in paise while adding up.
  const p = (amount: number) => Math.round(amount * 100);
  let notClosed = 0;
  for (const d of x.days) {
    if (d.day < x.from || d.day > x.to) continue;
    const l = of(d);
    l.taken += p(d.taken);
    l.givenBack += p(d.givenBack);
    l.difference += p(d.difference ?? 0);
    if (d.status !== "closed" && d.day < x.today) notClosed += 1;
  }
  for (const d of x.deposits) of(d).banked += p(d.amount);
  for (const h of x.holders) if (h.inHand !== 0) of(h).inHand = p(h.inHand);
  const sum: CashLine = { userId: 0, name: "Total", taken: 0, givenBack: 0, banked: 0, difference: 0, inHand: 0 };
  const inRupees = (l: CashLine): CashLine => ({
    ...l,
    taken: l.taken / 100,
    givenBack: l.givenBack / 100,
    banked: l.banked / 100,
    difference: l.difference / 100,
    inHand: l.inHand / 100,
  });
  const list = [...people.values()].filter((l) => l.taken || l.givenBack || l.banked || l.difference || l.inHand);
  for (const l of list) {
    sum.taken += l.taken;
    sum.givenBack += l.givenBack;
    sum.banked += l.banked;
    sum.difference += l.difference;
    sum.inHand += l.inHand;
  }
  return { people: list.map(inRupees).sort((a, b) => a.name.localeCompare(b.name)), total: inRupees(sum), notClosed };
}

export const cashDifference = (n: number) => differenceText(n) ?? "None";

export function moneySheet(p: { college: string; filter: MoneyFilter; only: string | null; report: MoneyReport; cash: CashPart | null }): XlsxSheet {
  const rows: XlsxCell[][] = [[p.college], [`Money received, ${moneyPeriodText(p.filter)}${p.only ? `, ${p.only}` : ""}`]];
  const bold = [0, 1];
  const cols = moneyColumns(p.report.total);
  const add = (l: MoneyLine) => rows.push([l.label, ...cols.map((c) => l[c.key])]);
  const strong = () => bold.push(rows.length - 1);
  for (const t of moneyTables(p.report)) {
    rows.push([], [t.title]);
    strong();
    rows.push([t.first, ...cols.map((c) => `${c.label} (₹)`)]);
    strong();
    for (const g of t.groups) {
      g.lines.forEach(add);
      if (g.sum) {
        add(g.sum);
        strong();
      }
    }
    add(t.total);
    strong();
  }
  if (p.cash) {
    rows.push([], ["Cash with the staff"]);
    strong();
    rows.push(["Person", "Taken (₹)", "Given back (₹)", "Put in the bank (₹)", "Short (−) or extra (₹)", "Still in hand today (₹)"]);
    strong();
    for (const l of p.cash.people) rows.push([l.name, l.taken, l.givenBack, l.banked, l.difference, l.inHand]);
    rows.push(["Total", p.cash.total.taken, p.cash.total.givenBack, p.cash.total.banked, p.cash.total.difference, p.cash.total.inHand]);
    strong();
  }
  return { name: "Money received", rows, bold, widths: [38, 18, 18, 24, 24, 24] };
}

// ---- Fees of the year -------------------------------------------------------------------------

export type YearFilter = { ay: number | null; course: number | null; batch: number | null };

export function readYearFilter(sp: Params, sessions: ReadonlyArray<{ ayId: number; isCurrent: number }>): YearFilter {
  const asked = id(text(sp, "ay"));
  const ay = sessions.find((s) => s.ayId === asked) ?? sessions.find((s) => s.isCurrent === 1) ?? sessions[0];
  return { ay: ay?.ayId ?? null, course: id(text(sp, "course")), batch: id(text(sp, "batch")) };
}

export function yearQuery(f: YearFilter): string {
  const out = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) out.set(k, String(v));
  return out.toString();
}

export type YearSums = { students: number; noBill: number; total: number; paid: number; due: number; overdue: number };
export type YearBatch = YearSums & { batchId: number; name: string; programmeName: string; years: number[] };

export function sumFees(rows: readonly FeeRow[]): YearSums {
  const p = (pick: (r: FeeRow) => number) => rows.reduce((n, r) => n + Math.round(pick(r) * 100), 0) / 100;
  return {
    students: rows.length,
    noBill: rows.filter(hasNoBill).length,
    total: p((r) => r.netTotal),
    paid: p((r) => r.totalPaid),
    due: p((r) => r.totalDue),
    overdue: p((r) => r.overdue),
  };
}

export const ofYear = (rows: readonly FeeRow[], f: YearFilter) =>
  rows.filter((r) => r.ayId === f.ay && (f.course === null || r.programmeId === f.course) && (f.batch === null || r.batchId === f.batch));

export function yearBatches(rows: readonly FeeRow[]): YearBatch[] {
  const groups = new Map<number, FeeRow[]>();
  for (const r of rows) groups.set(r.batchId, [...(groups.get(r.batchId) ?? []), r]);
  return [...groups.values()]
    .map((g) => ({
      batchId: g[0].batchId,
      name: g[0].batchName,
      programmeName: g[0].programmeName,
      years: [...new Set(g.map((r) => r.yearNo))].sort((a, b) => a - b),
      ...sumFees(g),
    }))
    .sort((a, b) => a.programmeName.localeCompare(b.programmeName) || a.years[0] - b.years[0] || a.name.localeCompare(b.name));
}

/** Every student of the year, with the sum of the batches on top. */
export function yearSheet(p: { college: string; title: string; rows: readonly FeeRow[] }): XlsxSheet {
  const money = (s: YearSums) => [s.total, s.paid, s.due, s.overdue];
  const rows: XlsxCell[][] = [[p.college], [p.title], []];
  const bold = [0, 1];
  const strong = () => bold.push(rows.length - 1);
  rows.push(["Batch", "Course", "Year", "Students", "Total fees (₹)", "Paid (₹)", "Left (₹)", "Overdue (₹)"]);
  strong();
  for (const b of yearBatches(p.rows)) rows.push([b.name, b.programmeName, b.years.map(yearLabel).join(", "), b.students, ...money(b)]);
  const all = sumFees(p.rows);
  rows.push(["Total", "", "", all.students, ...money(all)]);
  strong();
  rows.push([], ["Student", "Admission no.", "Batch", "Year", "Total fees (₹)", "Paid (₹)", "Left (₹)", "Overdue (₹)", "Note"]);
  strong();
  for (const r of p.rows) {
    rows.push([r.name, r.admissionNo, r.batchName, yearLabel(r.yearNo), r.netTotal, r.totalPaid, r.totalDue, r.overdue, hasNoBill(r) ? "No bill yet" : ""]);
  }
  return { name: "Fees of the year", rows, bold, widths: [30, 26, 22, 14, 16, 16, 16, 16, 14] };
}

