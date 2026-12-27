/** Pure rules for the weekly timetable page: the grid, and hours the timetable gives. */
import type { Break } from "@/lib/day-list-rules";
import { roleForClass } from "@/lib/subject-rules";
import {
  addDaysIso,
  effectiveValidity,
  getIsoDayOfWeek,
  isDateWithinValidity,
  normalizeMysqlTime,
  timesOverlap,
  timeToMinutes,
} from "@/lib/timetable-rules";

// ---- The grid ------------------------------------------------------------------------

type Timed = { startTime: string; endTime: string };
/** `label`: the number of the class, or the name of the break. */
export type GridColumn = { label: string; start: string; end: string; isBreak: boolean };

/**
 * The columns of the week, from its own classes and breaks: the times used most
 * often, a long one split where shorter classes fill it. What fits none of them
 * gets a column of its own.
 */
export function weekColumns(classes: readonly Timed[], breaks: readonly Break[]): GridColumn[] {
  type Found = GridColumn & { n: number };
  const found = new Map<string, Found>();
  const count = (label: string, start: string, end: string, isBreak: boolean) => {
    const key = `${isBreak}${start}${end}`;
    const x = found.get(key) ?? { label, start, end, isBreak, n: 0 };
    x.n += 1;
    found.set(key, x);
  };
  for (const c of classes) count("", c.startTime.slice(0, 5), c.endTime.slice(0, 5), false);
  for (const b of breaks) count(b.name, b.start, b.end, true);
  const all = [...found.values()].sort(
    (a, b) => b.n - a.n || timeToMinutes(a.end) - timeToMinutes(a.start) - timeToMinutes(b.end) + timeToMinutes(b.start) || (a.start < b.start ? -1 : 1),
  );
  const parts = (start: string, end: string): Found[] | null => {
    if (start === end) return [];
    for (const x of all) {
      if (x.start !== start || x.end > end) continue;
      const rest = parts(x.end, end);
      if (rest) return [x, ...rest];
    }
    return null;
  };
  const columns: GridColumn[] = [];
  const free = (x: { start: string; end: string }) => !columns.some((k) => timesOverlap(k.start, k.end, x.start, x.end));
  for (const x of all) {
    if (!free(x)) continue;
    const shorter = all.filter((y) => y !== x && y.start === x.start && y.end < x.end);
    const split = shorter.map((y) => [y, parts(y.end, x.end)] as const).find(([, rest]) => rest);
    columns.push(...(split ? [split[0], ...(split[1] ?? [])] : [x]));
  }
  columns.sort((a, b) => (a.start < b.start ? -1 : 1));
  let n = 0;
  return columns.map(({ label, start, end, isBreak }) => ({ label: isBreak ? label : String((n += 1)), start, end, isBreak }));
}

/** The narrowest the week can be with its subjects still readable, in pixels. */
export const gridWidth = (columns: readonly GridColumn[]) => columns.reduce((n, c) => n + (c.isBreak ? 84 : 136), 64);

export type GridCell<T> = { from: number; span: number; items: T[] };

/**
 * The columns something stands in: those it fills at least half of, else the one
 * it is in most. So a day that runs a little early or late keeps its shape.
 * Classes go under classes and breaks under breaks where there is a choice.
 */
function columnsOf(columns: readonly GridColumn[], item: Timed & { isBreak?: boolean }): { first: number; last: number } | null {
  const over = columns.flatMap((c, i) => {
    if (!timesOverlap(c.start, c.end, item.startTime, item.endTime)) return [];
    const from = Math.max(timeToMinutes(c.start), timeToMinutes(item.startTime));
    const to = Math.min(timeToMinutes(c.end), timeToMinutes(item.endTime));
    return [{ i, isBreak: c.isBreak, minutes: to - from, half: (to - from) * 2 >= timeToMinutes(c.end) - timeToMinutes(c.start) }];
  });
  const alike = over.filter((x) => x.isBreak === (item.isBreak ?? false));
  const among = alike.length > 0 ? alike : over;
  if (among.length === 0) return null;
  const filled = among.filter((x) => x.half);
  if (filled.length > 0) return { first: filled[0].i, last: filled[filled.length - 1].i };
  const most = among.reduce((a, b) => (b.minutes > a.minutes ? b : a));
  return { first: most.i, last: most.i };
}

/** One day as cells from left to right. Classes sharing a column share a cell; a long class spans several. */
export function dayCells<T extends Timed & { isBreak?: boolean }>(columns: readonly GridColumn[], classes: readonly T[]): GridCell<T>[] {
  const busy: GridCell<T>[] = [];
  const placed = classes
    .flatMap((item) => {
      const at = columnsOf(columns, item);
      return at ? [{ item, ...at }] : [];
    })
    .sort((a, b) => a.first - b.first || (a.item.startTime < b.item.startTime ? -1 : 1));
  for (const p of placed) {
    const last = busy.at(-1);
    if (last && p.first < last.from + last.span) {
      last.span = Math.max(last.span, p.last - last.from + 1);
      last.items.push(p.item);
    } else {
      busy.push({ from: p.first, span: p.last - p.first + 1, items: [p.item] });
    }
  }
  const out: GridCell<T>[] = [];
  let i = 0;
  for (const cell of busy) {
    for (; i < cell.from; i += 1) out.push({ from: i, span: 1, items: [] });
    out.push(cell);
    i = cell.from + cell.span;
  }
  for (; i < columns.length; i += 1) out.push({ from: i, span: 1, items: [] });
  return out;
}

// ---- Which classes belong to the week ---------------------------------------------------

type Dated = { validFrom: string | null; validTo: string | null };

/** A class held on one date only: an extra or make-up class. */
export function isExtraClass(c: Dated): boolean {
  return c.validFrom !== null && c.validFrom === c.validTo;
}

/** On `day`: part of the week now, starting later, or over (an earlier version of a changed class). */
export function classState(
  c: Dated,
  year: { startDate: string | null; endDate: string | null },
  day: string,
): "now" | "coming" | "over" {
  const v = effectiveValidity(c.validFrom, c.validTo, year.startDate, year.endDate);
  if (isDateWithinValidity(day, v.validFrom, v.validTo)) return "now";
  return v.validFrom && v.validFrom > day ? "coming" : "over";
}

/** The day whose week is shown: today, or the year's first or last day outside it. */
export function dayInYear(today: string, year: { startDate: string | null; endDate: string | null }): string {
  if (year.startDate && today < year.startDate) return year.startDate;
  if (year.endDate && today > year.endDate) return year.endDate;
  return today;
}

// ---- Hours ----------------------------------------------------------------------------

export type HourClass = Timed &
  Dated & { slotId: number; offeringId: number; sectionId: number | null; dayOfWeek: number; slotType: string | null };

export type HeldSession = {
  slotId: number | null;
  offeringId: number;
  sectionId: number | null;
  date: string;
  hours: number;
  part: string | null;
};

const classHours = (c: Timed) =>
  Math.max(0, timeToMinutes(normalizeMysqlTime(c.endTime)) - timeToMinutes(normalizeMysqlTime(c.startTime))) / 60;

const round = (n: number) => Math.round(n * 10) / 10;

type Sum = { held: number; planned: number };

/**
 * Hours a student gets by the end of the year, per subject and part
 * ("14:theory") and per section (0 when the batch has none): classes with
 * attendance taken, and classes still to come on the timetable. Days without
 * classes are left out, also those of one section only (`isOff`).
 */
export function yearHours(p: {
  classes: readonly HourClass[];
  held: readonly HeldSession[];
  /** First and last day still to plan for. */
  from: string;
  to: string;
  isOff: (date: string, sectionId: number, item: HourClass) => boolean;
  sectionIds: readonly number[];
}): Map<string, Map<number, Sum>> {
  const everyone = p.sectionIds.length > 0 ? p.sectionIds : [0];
  // A class for the whole batch is a class of each section.
  const of = (sectionId: number | null) =>
    sectionId === null || p.sectionIds.length === 0 ? everyone : everyone.filter((s) => s === sectionId);
  const sums = new Map<string, Map<number, Sum>>();
  const add = (key: string, section: number, what: keyof Sum, hours: number) => {
    const bySection = sums.get(key) ?? new Map<number, Sum>();
    const cur = bySection.get(section) ?? { held: 0, planned: 0 };
    cur[what] = round(cur[what] + hours);
    bySection.set(section, cur);
    sums.set(key, bySection);
  };
  const done = new Set<string>();
  for (const h of p.held) {
    if (h.slotId !== null) done.add(`${h.slotId}:${h.date}`);
    if (h.part) for (const s of of(h.sectionId)) add(`${h.offeringId}:${h.part}`, s, "held", h.hours);
  }
  for (const c of p.classes) {
    const part = roleForClass(c.slotType);
    if (!part) continue;
    const start = c.validFrom && c.validFrom > p.from ? c.validFrom : p.from;
    const end = c.validTo && c.validTo < p.to ? c.validTo : p.to;
    const dates: string[] = [];
    let date = addDaysIso(start, (c.dayOfWeek - getIsoDayOfWeek(start) + 7) % 7);
    for (; date <= end; date = addDaysIso(date, 7)) if (!done.has(`${c.slotId}:${date}`)) dates.push(date);
    for (const s of of(c.sectionId)) {
      const n = dates.filter((d) => !p.isOff(d, s, c)).length;
      if (n > 0) add(`${c.offeringId}:${part}`, s, "planned", n * classHours(c));
    }
  }
  return sums;
}

/** Weeks of classes left: the class days still to come over the class days of a week. */
export function weeksLeft(p: { days: readonly number[]; from: string; to: string; isOff: (date: string) => boolean }): number {
  if (p.days.length === 0) return 0;
  let n = 0;
  for (let d = p.from; d <= p.to; d = addDaysIso(d, 1)) if (p.days.includes(getIsoDayOfWeek(d)) && !p.isOff(d)) n += 1;
  return n / p.days.length;
}

/** What to do about the hours of a subject: classes a week to add or drop, or a few hours left for extra classes. */
export type HoursAdvice = { kind: "enough" } | { kind: "add" | "drop"; classes: number } | { kind: "short"; hours: number };

export function hoursAdvice(p: { needed: number; got: number; weeks: number; classHours: number | null }): HoursAdvice {
  const short = round(p.needed - p.got);
  const perWeek = p.classHours ? p.classHours * p.weeks : 0;
  // In the last week or two a weekly class no longer makes the difference.
  const n = p.weeks >= 2 && perWeek > 0 ? Math.round(short / perWeek) : 0;
  if (n > 0) return { kind: "add", classes: n };
  if (n < 0) return { kind: "drop", classes: -n };
  return short >= 1 ? { kind: "short", hours: short } : { kind: "enough" };
}

/** Hours of the classes in a normal week. */
export function weekHours(classes: readonly Timed[]): number {
  return round(classes.reduce((n, c) => n + classHours(c), 0));
}

/** A student's week: with sections, only the classes of one's own section count. Lowest and highest differ when sections do. */
export function studentWeek(
  classes: ReadonlyArray<Timed & { sectionId: number | null }>,
  sectionIds: readonly number[],
): { least: number; most: number } {
  const all = (sectionIds.length > 0 ? sectionIds : [null]).map((id) =>
    weekHours(id === null ? classes : classes.filter((c) => c.sectionId === null || c.sectionId === id)),
  );
  return { least: Math.min(...all), most: Math.max(...all) };
}
