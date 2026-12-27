/**
 * A batch's week as lists, one per day: classes and breaks one after another.
 * Times follow by themselves: a class ends after its length, the next one
 * starts where it ends. Nothing is assumed about lengths, breaks or times; the
 * college enters them all.
 */
import { formatIndiaDate } from "@/lib/leave-rules";
import { timesOverlap, validityRangesOverlap, WEEKDAYS } from "@/lib/timetable-rules";

export type DayRow = {
  key: string;
  day: number;
  isBreak: boolean;
  /** The name of a break. */
  name: string;
  /** Null for a class not saved yet. */
  slotId: number | null;
  offeringId: number | null;
  typeId: number | null;
  staffId: number | null;
  sectionId: number | null;
  /** "09:00", or "" when not entered yet. */
  start: string;
  end: string;
  validFrom: string | null;
  validTo: string | null;
};

export type Break = { day: number; name: string; start: string; end: string };
/** Minutes a class takes, by code of its kind ("theory"). */
export type ClassLengths = Record<string, number>;

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const DAY_END = 24 * 60 - 1;
export const minutesOf = (t: string) => Number(t.slice(0, 2)) * 60 + Number(t.slice(3, 5));
const clock = (n: number) => {
  const m = Math.max(0, Math.min(DAY_END, n));
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
};
export const later = (t: string, minutes: number) => clock(minutesOf(t) + minutes);

/** How long a row is; null while a time is missing. */
export function minutesLong(x: Pick<DayRow, "start" | "end">): number | null {
  return x.start && x.end ? minutesOf(x.end) - minutesOf(x.start) : null;
}

export const emptyRow = (key: string, day: number, more: Partial<DayRow> = {}): DayRow => ({
  key,
  day,
  isBreak: false,
  name: "",
  slotId: null,
  offeringId: null,
  typeId: null,
  staffId: null,
  sectionId: null,
  start: "",
  end: "",
  validFrom: null,
  validTo: null,
  ...more,
});

// ---- Order and numbers ----------------------------------------------------------------

/** By start; a row without one stays after the row it was added to. */
export function inOrder(rows: readonly DayRow[]): DayRow[] {
  let at = "";
  return rows
    .map((row, i) => ({ row, i, at: (at = row.start || at) }))
    .sort((a, b) => (a.at === b.at ? a.i - b.i : a.at < b.at ? -1 : 1))
    .map((x) => x.row);
}

/** The number of each class in the day. Sections taught at the same time share one; breaks have none. */
export function classNumbers(rows: readonly DayRow[]): Map<string, number> {
  const out = new Map<string, number>();
  let n = 0;
  let last: string | null = null;
  for (const x of inOrder(rows)) {
    if (x.isBreak) continue;
    if (!x.start || x.start !== last) n += 1;
    last = x.start || null;
    out.set(x.key, n);
  }
  return out;
}

// ---- Times that follow by themselves ------------------------------------------------------

const shift = (x: DayRow, by: number): DayRow =>
  by === 0 ? x : { ...x, start: later(x.start, by), end: x.end ? later(x.end, by) : "" };

const endOf = (rows: readonly DayRow[]) => rows.reduce((n, x) => Math.max(n, minutesOf(x.end || x.start)), 0);

/** Rows with a start, grouped by it. */
function byStart(rows: readonly DayRow[]): DayRow[][] {
  const groups = new Map<string, DayRow[]>();
  for (const x of rows) if (x.start) groups.set(x.start, [...(groups.get(x.start) ?? []), x]);
  return [...groups.entries()].sort(([a], [b]) => (a < b ? -1 : 1)).map(([, g]) => g);
}

/**
 * The rows from `from` on move after a row above them now ends at `to`. Down:
 * each is pushed only as far as needed, so a free hour takes up the change. Up:
 * those that touch each other move along, until the first free time.
 */
function follow(rows: readonly DayRow[], key: string, from: string, to: string, below?: ReadonlySet<string>): DayRow[] {
  const goes = (x: DayRow) => x.start >= from || below?.has(x.key);
  const next = rows.filter((x) => x.key !== key && x.start && goes(x));
  const stay = rows.filter((x) => x.key !== key && x.start && !goes(x) && x.end);
  const moved = new Map<string, DayRow>();
  if (to >= from) {
    let cursor = minutesOf(to);
    for (const group of byStart(next)) {
      const by = cursor - minutesOf(group[0].start);
      if (by <= 0) break;
      const now = group.map((x) => shift(x, by));
      for (const x of now) moved.set(x.key, x);
      cursor = endOf(now);
    }
  } else {
    // Another section may still be in class: nobody moves up into that.
    const until = Math.max(minutesOf(to), endOf(stay));
    const by = until - minutesOf(from);
    let touching = minutesOf(from);
    for (const group of byStart(next)) {
      if (by >= 0 || minutesOf(group[0].start) !== touching) break;
      for (const x of group) moved.set(x.key, shift(x, by));
      touching = endOf(group);
    }
  }
  return rows.map((x) => moved.get(x.key) ?? x);
}

const put = (rows: readonly DayRow[], row: DayRow) => rows.map((x) => (x.key === row.key ? row : x));

/** A new end: the rows below move along. */
export function changeEnd(rows: readonly DayRow[], key: string, end: string): DayRow[] {
  const cur = rows.find((x) => x.key === key);
  if (!cur) return [...rows];
  const next = put(rows, { ...cur, end });
  if (!end || !cur.start || end <= cur.start) return inOrder(next);
  if (cur.end > cur.start) return inOrder(follow(next, key, cur.end, end));
  // Just added and without an end until now: what stood in its place makes room.
  const below = rows
    .slice(rows.indexOf(cur) + 1)
    .filter((x) => x.start === cur.start && (x.isBreak || cur.isBreak || sameStudents(x.sectionId, cur.sectionId)));
  return inOrder(follow(next, key, later(cur.start, 1), end, new Set(below.map((x) => x.key))));
}

/** A new start: the row keeps its length (or takes `minutes`), and the rows below move along. */
export function changeStart(rows: readonly DayRow[], key: string, start: string, minutes: number | null): DayRow[] {
  const cur = rows.find((x) => x.key === key);
  if (!cur) return [...rows];
  if (!start) return inOrder(put(rows, { ...cur, start }));
  const own = minutesLong(cur);
  const length = own && own > 0 ? own : minutes;
  const end = length ? later(start, length) : cur.end > start ? cur.end : "";
  const next = put(rows, { ...cur, start, end });
  // Moved before a row above it: it left its place, so the others keep theirs.
  const passed = cur.start && rows.some((x) => x.key !== key && x.start && x.start < cur.start && (x.end || x.start) > start);
  if (passed || !end) return inOrder(next);
  return inOrder(follow(next, key, cur.start && own && own > 0 ? cur.end : later(start, 1), end));
}

export function changeMinutes(rows: readonly DayRow[], key: string, minutes: number): DayRow[] {
  const cur = rows.find((x) => x.key === key);
  return cur?.start ? changeEnd(rows, key, later(cur.start, minutes)) : [...rows];
}

/**
 * Adds a row below another, or at the end of the day, starting where that one
 * ends; the rows below make room. With a start of its own it goes there.
 */
export function addRow(rows: readonly DayRow[], row: DayRow, minutes: number | null, after?: string): DayRow[] {
  const above = after ? rows.find((x) => x.key === after) : undefined;
  const timed = rows.filter((x) => x.start);
  // Below a class: after every section taught at that time.
  const beside = above?.start ? timed.filter((x) => x.start === above.start) : timed;
  const start = row.start || (beside.length > 0 ? clock(endOf(beside)) : "");
  const end = row.end || (start && minutes ? later(start, minutes) : "");
  const i = above ? rows.findIndex((x) => x.key === (beside.at(-1) ?? above).key) + 1 : rows.length;
  const next = [...rows.slice(0, i), { ...row, start, end }, ...rows.slice(i)];
  if (!start || row.start) return inOrder(next);
  const pushed = end ? follow(next, row.key, start, end) : next;
  return inOrder(pushed);
}

/** Free times between the rows of a day. */
export function freeTimes(rows: readonly DayRow[]): Array<{ after: string; start: string; end: string }> {
  const out: Array<{ after: string; start: string; end: string }> = [];
  let last: DayRow | null = null;
  let until = "";
  for (const x of inOrder(rows)) {
    if (!x.start) continue;
    if (last && until && x.start > until) out.push({ after: last.key, start: until, end: x.start });
    last = x;
    const end = x.end || x.start;
    if (end > until) until = end;
  }
  return out;
}

/** The rows after a free time move up to close it. */
export function closeFree(rows: readonly DayRow[], free: { start: string; end: string }): DayRow[] {
  return inOrder(follow(rows, "", free.end, free.start));
}

/** Changes place with what is above (-1) or below (1); both keep their length. */
export function swapRow(rows: readonly DayRow[], key: string, by: -1 | 1): DayRow[] {
  const groups = byStart(rows);
  const i = groups.findIndex((g) => g.some((x) => x.key === key));
  const first = groups[by < 0 ? i - 1 : i];
  const second = groups[by < 0 ? i : i + 1];
  if (i < 0 || !first || !second || [...first, ...second].some((x) => !x.end)) return [...rows];
  const start = minutesOf(first[0].start);
  const free = minutesOf(second[0].start) - endOf(first);
  const up = start - minutesOf(second[0].start);
  const down = endOf(second) + up + free - start;
  const moved = new Map([...second.map((x) => shift(x, up)), ...first.map((x) => shift(x, down))].map((x) => [x.key, x]));
  return inOrder(rows.map((x) => moved.get(x.key) ?? x));
}

/** A day's rows for another day, as new ones. */
export function copyRows(rows: readonly DayRow[], day: number, newKey: () => string): DayRow[] {
  return inOrder(rows).map((x) => ({ ...x, key: newKey(), day, slotId: null, validFrom: null, validTo: null }));
}

/** A new length for a kind of class: classes that had the old one follow, and those without an end get one. */
export function changeLength(rows: readonly DayRow[], typeId: number, before: number | null, minutes: number): DayRow[] {
  let day = [...rows];
  for (const { key } of inOrder(rows)) {
    const x = day.find((y) => y.key === key);
    if (!x || x.isBreak || x.typeId !== typeId || !x.start) continue;
    const long = minutesLong(x);
    if (long === null || (before !== null && long === before)) day = changeMinutes(day, key, minutes);
  }
  return day;
}

// ---- What is in the way -----------------------------------------------------------------

/** A class that isn't on the lists: of another batch, or an extra class. */
export type OtherClass = {
  day: number;
  start: string;
  end: string;
  staffId: number | null;
  /** Of this batch: its students are busy too. */
  ofBatch: boolean;
  sectionId: number | null;
  /** "GNM 2026-29, 2nd year", or the subject of an extra class. */
  label: string;
  validFrom: string | null;
  validTo: string | null;
};

export type Names = {
  subject: (offeringId: number | null) => string;
  teacher: (staffId: number | null) => string;
  section: (sectionId: number | null) => string;
};

const sameStudents = (a: number | null, b: number | null) => a === null || b === null || a === b;
const hits = (a: DayRow, b: Pick<DayRow, "day" | "start" | "end" | "validFrom" | "validTo">) =>
  a.day === b.day &&
  !!(a.start && a.end && b.start && b.end) &&
  timesOverlap(a.start, a.end, b.start, b.end) &&
  validityRangesOverlap(a.validFrom, a.validTo, b.validFrom, b.validTo);

/** Everything in the way on the week, by row. Rows nobody touched are only named beside one that was. */
export function weekProblems(p: {
  rows: readonly DayRow[];
  isChanged: (row: DayRow) => boolean;
  others: readonly OtherClass[];
  names: Names;
}): Map<string, string[]> {
  const out = new Map<string, string[]>();
  const say = (row: DayRow, text: string) => {
    const mine = out.get(row.key) ?? [];
    if (!mine.includes(text)) out.set(row.key, [...mine, text]);
  };
  const time = (x: { start: string; end: string }) => `${x.start}–${x.end}`;
  const { names } = p;
  p.rows.forEach((x, i) => {
    const changed = p.isChanged(x);
    if (changed && x.start && x.end && x.end <= x.start) say(x, "Ends before it starts");
    for (const y of p.rows.slice(i + 1)) {
      if (!hits(x, y) || !(changed || p.isChanged(y))) continue;
      if (x.isBreak && y.isBreak) {
        say(x, `${y.name || "Another break"} is at this time too (${time(y)})`);
        say(y, `${x.name || "Another break"} is at this time too (${time(x)})`);
      } else if (x.isBreak || y.isBreak) {
        const [pause, cls] = x.isBreak ? [x, y] : [y, x];
        say(cls, `Runs into ${pause.name || "the break"} (${time(pause)})`);
      } else if (sameStudents(x.sectionId, y.sectionId)) {
        say(x, `${names.subject(y.offeringId)} is at this time too (${time(y)})`);
        say(y, `${names.subject(x.offeringId)} is at this time too (${time(x)})`);
      } else if (x.staffId !== null && x.staffId === y.staffId) {
        for (const [a, b] of [[x, y], [y, x]]) say(a, `${names.teacher(a.staffId)} is with Section ${names.section(b.sectionId)} at this time`);
      }
    }
    if (x.isBreak || !changed) return;
    for (const o of p.others) {
      if (!hits(x, o)) continue;
      const on = o.validFrom && o.validFrom === o.validTo ? ` on ${formatIndiaDate(o.validFrom)}` : "";
      if (o.ofBatch && sameStudents(x.sectionId, o.sectionId)) say(x, `Extra class of ${o.label}${on} at this time (${time(o)})`);
      else if (x.staffId !== null && x.staffId === o.staffId) say(x, `${names.teacher(x.staffId)} is teaching ${o.label}${on} at this time (${time(o)})`);
    }
  });
  return out;
}

export type Missing = "subject" | "type" | "teacher" | "start" | "end" | "name";

/** What still has to be filled in. */
export function missingIn(x: DayRow, p: { canTeach: (staffId: number) => boolean; needsTeacher: (typeId: number | null) => boolean }): Missing[] {
  const out: Missing[] = [];
  if (x.isBreak) {
    if (!x.name.trim()) out.push("name");
  } else {
    if (x.offeringId === null) out.push("subject");
    if (x.typeId === null) out.push("type");
    if (p.needsTeacher(x.typeId) && (x.staffId === null || !p.canTeach(x.staffId))) out.push("teacher");
  }
  if (!x.start) out.push("start");
  if (!x.end) out.push("end");
  return out;
}

// ---- Saving ---------------------------------------------------------------------------------

const FIELDS = ["day", "offeringId", "typeId", "staffId", "sectionId", "start", "end"] as const;
export const sameClass = (a: DayRow, b: DayRow) => FIELDS.every((f) => a[f] === b[f]);
const sameBreak = (a: Break, b: Break) => a.day === b.day && a.name.trim() === b.name.trim() && a.start === b.start && a.end === b.end;
/** Whether a row, class or break, is as it was. */
export const sameRow = (a: DayRow, b: DayRow) => (a.isBreak ? b.isBreak && sameBreak(a, b) : !b.isBreak && sameClass(a, b));

/**
 * What saving a week has to do. A class taken off and put back the same way is
 * not touched. Null when a class on the list is no longer there.
 */
export function weekChanges(before: readonly DayRow[], after: readonly DayRow[]) {
  const classes = after.filter((x) => !x.isBreak);
  const kept = new Set(classes.flatMap((x) => (x.slotId === null ? [] : [x.slotId])));
  if (classes.some((x) => x.slotId !== null && !before.some((y) => y.slotId === x.slotId))) return null;
  const removed = before.filter((x) => !x.isBreak && !kept.has(x.slotId as number));
  const added: DayRow[] = [];
  for (const x of classes) {
    if (x.slotId !== null) continue;
    // Not one that ends or starts during the year: the new one is held all along.
    const i = removed.findIndex((y) => y.validFrom === null && y.validTo === null && sameClass(x, y));
    if (i >= 0) removed.splice(i, 1);
    else added.push(x);
  }
  const changed = classes.flatMap((to) => {
    const from = before.find((y) => to.slotId !== null && y.slotId === to.slotId);
    return from && !sameClass(from, to) ? [{ from, to }] : [];
  });
  return { removed, changed, added };
}

/** Tells whether someone else changed the week since it was opened. */
export function weekStamp(rows: readonly DayRow[]): string {
  return JSON.stringify(
    [...rows]
      .map((x) => (x.isBreak ? ["b", x.day, x.name, x.start, x.end] : [x.slotId, ...FIELDS.map((f) => x[f]), x.validFrom, x.validTo]))
      .map((x) => JSON.stringify(x))
      .sort(),
  );
}

export const breaksOf = (rows: readonly DayRow[]): Break[] =>
  [...rows]
    .filter((x) => x.isBreak)
    .sort((a, b) => a.day - b.day || (a.start < b.start ? -1 : 1))
    .map(({ day, name, start, end }) => ({ day, name: name.trim(), start, end }));

export const LONGEST_NAME = 20;
const LONGEST_CLASS = 480;

/** Breaks as entered, or what is wrong with them. */
export function checkBreaks(raw: unknown): { error: string } | { breaks: Break[] } {
  if (!Array.isArray(raw) || raw.length > 100) return { error: "Reload the page and try again." };
  const breaks: Break[] = [];
  for (const x of raw as Array<Partial<Break> | null>) {
    const name = String(x?.name ?? "").trim();
    const day = WEEKDAYS.find((d) => d.day === x?.day);
    const start = String(x?.start ?? "");
    const end = String(x?.end ?? "");
    if (!day) return { error: "Choose a day for every break." };
    if (!name) return { error: `${day.label}: give the break a name.` };
    if (name.length > LONGEST_NAME) return { error: `"${name}" is too long. Keep names under ${LONGEST_NAME} letters.` };
    if (!TIME.test(start) || !TIME.test(end) || end <= start) return { error: `${day.label}: enter when ${name} starts and ends.` };
    breaks.push({ day: day.day, name, start, end });
  }
  return { breaks };
}

export function readBreaks(raw: unknown): Break[] {
  const res = checkBreaks(raw);
  return "error" in res ? [] : res.breaks;
}

/** Lengths as entered: whole minutes only, others are left out. */
export function readLengths(raw: unknown): ClassLengths {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  return Object.fromEntries(
    Object.entries(raw).filter(([, n]) => typeof n === "number" && Number.isInteger(n) && n > 0 && n <= LONGEST_CLASS),
  ) as ClassLengths;
}

/** The break a class runs into, if any. */
export function breakInTheWay(breaks: readonly Break[], c: { dayOfWeek: number; startTime: string; endTime: string }): Break | null {
  return breaks.find((b) => b.day === c.dayOfWeek && timesOverlap(b.start, b.end, c.startTime, c.endTime)) ?? null;
}

// ---- How many classes a subject needs -----------------------------------------------------

/** Classes a week that give the hours still needed; null when it can't be told or a weekly class no longer matters. */
export function classesWanted(p: { needed: number; held: number; weeks: number; minutes: number | null }): number | null {
  if (!p.minutes || p.weeks < 2) return null;
  return Math.max(0, Math.round(((p.needed - p.held) * 60) / (p.weeks * p.minutes)));
}
