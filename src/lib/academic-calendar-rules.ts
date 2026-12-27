/**
 * Academic calendar rules (pure).
 *
 * `is_holiday` on an event means "no classes on these days", for the whole
 * college or for the batches it is for. The staff are off too on a Holiday, and
 * on a Vacation when that was ticked, but never when only some batches are off.
 */
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";

/** The kind an exam shows as; exams are kept on the Exams pages. */
export const EXAMS_KIND = "exam_window";

/** Days off before the exams, for a batch; the docbook lists them for each year. */
export const STUDY_LEAVE_KIND = "study_leave";

/** How an entry is drawn on the calendar. */
export type EventTone = "holiday" | "vacation" | "exam" | "event";

export function eventTone(type: string | null | undefined): EventTone {
  if (type === "holiday") return "holiday";
  if (type === "vacation" || type === STUDY_LEAVE_KIND) return "vacation";
  if (type === EXAMS_KIND) return "exam";
  return "event";
}

/** Whether "No classes" starts ticked for a new entry of this kind. */
export function usuallyNoClasses(type: string | null | undefined): boolean {
  return type === "holiday" || type === "vacation" || type === STUDY_LEAVE_KIND;
}

/** A Holiday always stops classes; the other kinds only when ticked. */
export function stopsClasses(type: string | null | undefined, ticked: boolean): boolean {
  return type === "holiday" || ticked;
}

/** Whether the staff are off on the days of this entry. */
export function staffAreOff(e: {
  eventType: string | null;
  noClasses: boolean;
  /** The batches it is for; null for the whole college. */
  batchIds: readonly number[] | null;
  /** Ticked on a vacation. */
  staffOff: boolean;
}): boolean {
  if (!e.noClasses || e.batchIds) return false;
  // Entries from before kinds existed were all holidays.
  if (e.eventType == null || e.eventType === "holiday") return true;
  return e.eventType === "vacation" && e.staffOff;
}

/** Days without classes: for some batches, or (null) for the whole college. */
export type OffSpan = {
  title: string;
  from: string;
  to: string;
  batchIds: readonly number[] | null;
  staffOff: boolean;
  /** Set when it is an exam that stops classes. */
  examId?: number;
};

/** Why a batch has no classes on a day, or null. Without a batch: only what is for the whole college. */
export function offFor(
  spans: ReadonlyArray<Pick<OffSpan, "title" | "from" | "to" | "batchIds">>,
  date: string,
  batchId: number | null,
): string | null {
  const on = spans.filter((x) => x.from <= date && date <= x.to);
  const hit = on.find((x) => x.batchIds === null) ?? on.find((x) => batchId !== null && x.batchIds!.includes(batchId));
  return hit?.title ?? null;
}

/** The days an exam is on: its own dates, else those of its papers. Null while there are none. */
export function examSpan(
  e: { startDate: string | null; endDate: string | null },
  paperDates: readonly string[],
): { startDate: string; endDate: string } | null {
  const dates = [...paperDates].sort();
  const start = e.startDate ?? dates[0] ?? e.endDate;
  if (!start) return null;
  const end = e.endDate ?? dates[dates.length - 1] ?? start;
  return { startDate: start, endDate: end < start ? start : end };
}

export type MonthBar<T> = { item: T; lane: number; col: number; span: number; starts: boolean; ends: boolean };
export type MonthWeek<T> = { days: Array<string | null>; bars: MonthBar<T>[]; hidden: number[] };

/**
 * A month as weeks from Monday. An entry is one bar per week, in the first free
 * lane; `hidden` counts, per weekday, the entries that found no lane.
 */
export function monthWeeks<T extends { startDate: string; endDate: string }>(
  month: string,
  items: readonly T[],
  maxLanes: number,
): MonthWeek<T>[] {
  const [y, m] = month.split("-").map(Number);
  const count = new Date(Date.UTC(y, m, 0)).getUTCDate();
  const blanks = (new Date(Date.UTC(y, m - 1, 1)).getUTCDay() + 6) % 7;
  const cells: Array<string | null> = [
    ...Array.from({ length: blanks }, () => null),
    ...Array.from({ length: count }, (_, i) => `${month}-${String(i + 1).padStart(2, "0")}`),
  ];
  while (cells.length % 7 !== 0) cells.push(null);
  const sorted = [...items].sort((a, b) => a.startDate.localeCompare(b.startDate) || b.endDate.localeCompare(a.endDate));
  const weeks: MonthWeek<T>[] = [];
  for (let i = 0; i < cells.length; i += 7) {
    const days = cells.slice(i, i + 7);
    const first = days.find((d) => d !== null)!;
    const last = [...days].reverse().find((d) => d !== null)!;
    const lanes: boolean[][] = [];
    const bars: MonthBar<T>[] = [];
    const hidden = days.map(() => 0);
    for (const item of sorted) {
      if (item.startDate > last || item.endDate < first) continue;
      const from = days.indexOf(item.startDate > first ? item.startDate : first);
      const to = days.indexOf(item.endDate < last ? item.endDate : last);
      let lane = 0;
      while (lane < maxLanes && lanes[lane]?.slice(from, to + 1).some(Boolean)) lane += 1;
      if (lane >= maxLanes) {
        for (let d = from; d <= to; d += 1) hidden[d] += 1;
        continue;
      }
      lanes[lane] ??= days.map(() => false);
      for (let d = from; d <= to; d += 1) lanes[lane][d] = true;
      bars.push({
        item,
        lane,
        col: from,
        span: to - from + 1,
        starts: item.startDate >= first,
        ends: item.endDate <= last,
      });
    }
    weeks.push({ days, bars, hidden });
  }
  return weeks;
}

export type YearSpan = { ayId: number; label: string; startDate: string | null; endDate: string | null };

/** The academic year an entry belongs to, or why its dates can't be used. */
export function placeEvent(
  p: { startDate: string; endDate: string },
  years: readonly YearSpan[],
  today: string,
): { ayId: number; error?: undefined } | { error: string } {
  if (!isValidIsoDate(p.startDate)) return { error: "Enter a correct first day." };
  if (!isValidIsoDate(p.endDate)) return { error: "Enter a correct last day." };
  if (p.endDate < p.startDate) return { error: "The last day can't be before the first day." };
  const holds = (y: YearSpan, d: string) => !!y.startDate && !!y.endDate && y.startDate <= d && d <= y.endDate;
  const year = years.find((y) => holds(y, p.startDate) && holds(y, p.endDate));
  if (year) {
    if (year.endDate! < today) return { error: `${year.label} is over, so its calendar can't be changed.` };
    return { ayId: year.ayId };
  }
  const start = years.find((y) => holds(y, p.startDate));
  if (start) {
    return {
      error: `These dates run past the end of ${start.label} (${formatIndiaDate(start.endDate)}). Add the rest as a second entry in the next year.`,
    };
  }
  return { error: `${formatIndiaDate(p.startDate)} is not in any academic year. Check the year in the date.` };
}

/** Same title on the same days, whatever the capitals and spaces. */
export function isSameEvent(
  a: { title: string; startDate: string | null; endDate: string | null },
  b: { title: string; startDate: string | null; endDate: string | null },
): boolean {
  const t = (x: string) => x.trim().replace(/\s+/g, " ").toLowerCase();
  return (
    t(a.title) === t(b.title) &&
    a.startDate === b.startDate &&
    (a.endDate ?? a.startDate) === (b.endDate ?? b.startDate)
  );
}

/** The days on which classes were stopped before a change but no longer are, as one span. */
export function spanToReopen(
  before: { startDate: string | null; endDate: string | null; noClasses: boolean; isActive: boolean },
  today: string,
): { from: string; to: string } | null {
  if (!before.noClasses || !before.isActive || !before.startDate) return null;
  const to = before.endDate ?? before.startDate;
  if (to < today) return null;
  return { from: before.startDate > today ? before.startDate : today, to };
}

/** Holidays with the same date every year, as observed in Odisha (month-day). */
const FIXED_HOLIDAYS = [
  { title: "Netaji Jayanti", day: "01-23" },
  { title: "Republic Day", day: "01-26" },
  { title: "Utkal Divas", day: "04-01" },
  { title: "Maha Vishuba Sankranti", day: "04-14" },
  { title: "Independence Day", day: "08-15" },
  { title: "Gandhi Jayanti", day: "10-02" },
  { title: "Christmas", day: "12-25" },
] as const;

/** Holidays whose date changes: the office fills it in from the government list. */
const MOVING_HOLIDAYS = [
  "Ganesh Puja",
  "Durga Puja",
  "Kumar Purnima",
  "Diwali",
  "Maha Shivaratri",
  "Holi",
  "Id-ul-Fitr",
  "Good Friday",
  "Raja Sankranti",
  "Ratha Yatra",
] as const;

export type HolidayRow = { title: string; startDate: string; endDate: string };

/** The usual holidays for a year, leaving out those already on its calendar. */
export function usualHolidays(
  year: { startDate: string; endDate: string },
  existing: ReadonlyArray<{ title: string; startDate: string | null; endDate: string | null; isHoliday: boolean }>,
): { fixed: HolidayRow[]; moving: HolidayRow[] } {
  const has = (title: string) => existing.some((e) => e.title.trim().toLowerCase() === title.toLowerCase());
  const first = Number(year.startDate.slice(0, 4));
  const last = Number(year.endDate.slice(0, 4));
  const fixed: HolidayRow[] = [];
  for (let y = first; y <= last; y += 1) {
    for (const h of FIXED_HOLIDAYS) {
      const d = `${y}-${h.day}`;
      if (d < year.startDate || d > year.endDate || has(h.title)) continue;
      // Another name for a holiday already entered on that day.
      if (existing.some((e) => e.isHoliday && e.startDate && e.startDate <= d && d <= (e.endDate ?? e.startDate))) continue;
      if (!fixed.some((f) => f.title === h.title)) fixed.push({ title: h.title, startDate: d, endDate: d });
    }
  }
  fixed.sort((a, b) => a.startDate.localeCompare(b.startDate));
  return {
    fixed,
    moving: MOVING_HOLIDAYS.filter((t) => !has(t)).map((title) => ({ title, startDate: "", endDate: "" })),
  };
}

/** The months an academic year touches, as YYYY-MM. */
export function monthsOf(startDate: string, endDate: string): string[] {
  const out: string[] = [];
  let [y, m] = startDate.slice(0, 7).split("-").map(Number);
  const end = endDate.slice(0, 7);
  while (out.length < 60) {
    const month = `${y}-${String(m).padStart(2, "0")}`;
    if (month > end) break;
    out.push(month);
    m += 1;
    if (m > 12) {
      m = 1;
      y += 1;
    }
  }
  return out;
}
