/**
 * Hours of the course (pure): what a subject needs, how much of it was held, what a student
 * attended and missed, and what is still to do. Used by every Hours page and the docbook.
 */
import { formatIndiaDate } from "@/lib/leave-rules";
import type { XlsxCell, XlsxSheet } from "@/lib/xlsx-write";

/** Theory, practical, clinical… (master `hour_component`). */
export type HourPart = { valueId: number; code: string; label: string; sortOrder: number };

/** Hours of one student in one subject and part. */
export type HourTally = {
  enrollmentId: number;
  ccId: number;
  componentId: number;
  /** Classes and hospital duty that took place and count for this student. */
  held: number;
  attended: number;
  /** Typed in by hand: done before the college used the ERP. Always on top of the rest. */
  before: number;
  reason: string | null;
};

/** A class or a day of hospital duty that took place without the student. */
export type MissedItem = {
  enrollmentId: number;
  ccId: number;
  componentId: number;
  date: string;
  /** "10:00–11:00"; null for a day of hospital duty. */
  time: string | null;
  /** The ward and hospital of a duty. */
  place: string | null;
  /** "Absent", "Leave"… */
  status: string;
  hours: number;
};

export type HourSubject = {
  ccId: number;
  yearNo: number;
  title: string;
  /** Hours the syllabus asks for, by part. */
  needed: Readonly<Record<number, number>>;
};

export type Hours = {
  needed: number;
  held: number;
  attended: number;
  missed: number;
  before: number;
  /** Attended and before the ERP, as far as needed: done and left are always what is needed. */
  done: number;
  /** Done beyond what is needed. */
  extra: number;
  /** Needed and not done yet. Hours too many in one part never fill another. */
  left: number;
};

export const NO_HOURS: Hours = { needed: 0, held: 0, attended: 0, missed: 0, before: 0, done: 0, extra: 0, left: 0 };

export const round2 = (n: number) => Math.round(n * 100) / 100;

export function hoursOf(needed: number, x: { held: number; attended: number; before: number }): Hours {
  const all = x.attended + x.before;
  return {
    needed: round2(needed),
    held: round2(x.held),
    attended: round2(x.attended),
    missed: round2(Math.max(0, x.held - x.attended)),
    before: round2(x.before),
    done: round2(Math.min(needed, all)),
    extra: round2(Math.max(0, all - needed)),
    left: round2(Math.max(0, needed - all)),
  };
}

export function addHours(list: readonly Hours[]): Hours {
  const sum = (key: keyof Hours) => round2(list.reduce((n, x) => n + x[key], 0));
  return {
    needed: sum("needed"),
    held: sum("held"),
    attended: sum("attended"),
    missed: sum("missed"),
    before: sum("before"),
    done: sum("done"),
    extra: sum("extra"),
    left: sum("left"),
  };
}

/** How much of the needed hours is done, in whole percent; 100 only when nothing is left. */
export function donePct(x: Pick<Hours, "needed" | "left">): number | null {
  if (x.needed <= 0) return null;
  const pct = Math.round(((x.needed - x.left) / x.needed) * 100);
  return x.left > 0 ? Math.min(99, pct) : 100;
}

export type StudyYear = { enrollmentId: number; yearNo: number };

/**
 * Which saved rows count for a subject. Of a year studied twice only the last time counts
 * (or the one being looked at). Hours typed for a year before the student was in the ERP are
 * kept with a later year, so rows of another year of study always count.
 */
export function countingRows<T extends { enrollmentId: number }>(
  rows: readonly T[],
  subjectYear: number,
  /** In the order they were studied. */
  studied: readonly StudyYear[],
  lookingAt?: number,
): T[] {
  const same = studied.filter((x) => x.yearNo === subjectYear);
  const own = same.find((x) => x.enrollmentId === lookingAt) ?? same.at(-1);
  const others = new Set(studied.filter((x) => x.yearNo !== subjectYear).map((x) => x.enrollmentId));
  return rows.filter((x) => x.enrollmentId === own?.enrollmentId || others.has(x.enrollmentId));
}

export type SubjectHours = HourSubject & {
  parts: Array<{ part: HourPart; hours: Hours; reason: string | null }>;
  total: Hours;
};

/** One student's hours in these subjects. Parts neither needed nor done are left out. */
export function studentHours(p: {
  subjects: readonly HourSubject[];
  parts: readonly HourPart[];
  studied: readonly StudyYear[];
  tallies: readonly HourTally[];
  lookingAt?: number;
}): SubjectHours[] {
  const order = [...p.parts].sort((a, b) => a.sortOrder - b.sortOrder);
  return p.subjects.map((subject) => {
    const rows = countingRows(
      p.tallies.filter((x) => x.ccId === subject.ccId),
      subject.yearNo,
      p.studied,
      p.lookingAt,
    );
    const parts = order.flatMap((part) => {
      const own = rows.filter((x) => x.componentId === part.valueId);
      const sum = (key: "held" | "attended" | "before") => own.reduce((n, x) => n + x[key], 0);
      const hours = hoursOf(subject.needed[part.valueId] ?? 0, { held: sum("held"), attended: sum("attended"), before: sum("before") });
      if (hours.needed === 0 && hours.held === 0 && hours.done + hours.extra === 0) return [];
      return [{ part, hours, reason: own.find((x) => x.reason)?.reason ?? null }];
    });
    return { ...subject, parts, total: addHours(parts.map((x) => x.hours)) };
  });
}

/** The hours of these subjects together, by part, with the total. */
export function sumByPart(subjects: readonly SubjectHours[], parts: readonly HourPart[]) {
  const all = subjects.flatMap((x) => x.parts);
  const byPart = [...parts]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((part) => {
      const own = all.filter((x) => x.part.valueId === part.valueId);
      return own.length > 0 ? [{ part, hours: addHours(own.map((x) => x.hours)) }] : [];
    });
  return { byPart, total: addHours(subjects.map((x) => x.total)) };
}

// ---- What a batch was given ----------------------------------------------------------

export type BatchPart = {
  part: HourPart;
  needed: number;
  /** Classes, hospital duty and old hours so far, as far as needed. */
  held: number;
  extra: number;
  /** Needed and not held yet. */
  left: number;
};
export type BatchSubject = { ccId: number; yearNo: number; title: string; parts: BatchPart[] };

/** The one in the middle: a student who came later or was given old hours alone doesn't change it. */
const middle = (list: readonly number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? 0;

/** How far each subject is with its hours, from the hours of the batch's students. */
export function batchSubjects(students: ReadonlyArray<readonly SubjectHours[]>, parts: readonly HourPart[]): BatchSubject[] {
  const order = [...parts].sort((a, b) => a.sortOrder - b.sortOrder);
  const subjects = new Map(students.flatMap((list) => list.map((x) => [x.ccId, x] as const)));
  return [...subjects.values()].map((subject) => {
    const own = students.flatMap((list) => list.filter((x) => x.ccId === subject.ccId));
    return {
      ccId: subject.ccId,
      yearNo: subject.yearNo,
      title: subject.title,
      parts: order.flatMap((part) => {
        const needed = subject.needed[part.valueId] ?? 0;
        const given = round2(
          middle(
            own.map((x) => {
              const h = x.parts.find((y) => y.part.valueId === part.valueId)?.hours;
              return h ? h.held + h.before : 0;
            }),
          ),
        );
        if (needed === 0 && given === 0) return [];
        return [{ part, needed, held: Math.min(needed, given), extra: round2(Math.max(0, given - needed)), left: round2(Math.max(0, needed - given)) }];
      }),
    };
  });
}

/** The subjects of a batch together, by part and all. */
export function sumOfBatch(subjects: readonly BatchSubject[], parts: readonly HourPart[]) {
  const add = (list: readonly BatchPart[]) => {
    const sum = (key: "needed" | "held" | "extra" | "left") => round2(list.reduce((n, x) => n + x[key], 0));
    return { needed: sum("needed"), held: sum("held"), extra: sum("extra"), left: sum("left") };
  };
  const all = subjects.flatMap((x) => x.parts);
  return {
    byPart: [...parts]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .flatMap((part) => {
        const own = all.filter((x) => x.part.valueId === part.valueId);
        return own.length > 0 ? [{ part, ...add(own) }] : [];
      }),
    total: add(all),
  };
}

/** The year of study of most students; of two alike the higher one. */
export function mainYear(students: ReadonlyArray<{ yearNo: number }>): number {
  const count = (n: number) => students.filter((x) => x.yearNo === n).length;
  return [...new Set(students.map((x) => x.yearNo))].sort((a, b) => count(b) - count(a) || b - a)[0] ?? 1;
}

/** "1,350" or "4.5" */
export const hoursText = (n: number) => round2(n).toLocaleString("en-IN");

/** How much of the college year has passed on this day, in percent; null outside it. */
export function yearPassedPct(year: { startDate: string | null; endDate: string | null } | null, today: string): number | null {
  if (!year?.startDate || !year.endDate || today < year.startDate || today > year.endDate) return null;
  const day = (iso: string) => Date.parse(`${iso.slice(0, 10)}T00:00:00Z`);
  const length = day(year.endDate) - day(year.startDate);
  return length > 0 ? Math.round(((day(today) - day(year.startDate)) / length) * 100) : null;
}

// ---- A batch's sheet -----------------------------------------------------------------

export type SheetStudent = {
  studentId: number;
  yearNo: number;
  name: string;
  rollNo: string | null;
  admissionNo: string;
  regNo: string | null;
  byPart: Array<{ part: HourPart; hours: Hours }>;
  total: Hours;
};

/** A part with what the batch needs and was given so far. */
export type SheetPart = HourPart & { needed: number; held: number };

/** The parts somebody on the sheet needs or has hours in. */
export function sheetParts(
  students: ReadonlyArray<Pick<SheetStudent, "byPart">>,
  parts: readonly HourPart[],
  batch: ReadonlyArray<Pick<BatchPart, "part" | "needed" | "held">>,
): SheetPart[] {
  return [...parts]
    .sort((a, b) => a.sortOrder - b.sortOrder)
    .flatMap((part) => {
      const own = batch.find((x) => x.part.valueId === part.valueId);
      if (!own && !students.some((x) => x.byPart.some((y) => y.part.valueId === part.valueId))) return [];
      return [{ ...part, needed: own?.needed ?? 0, held: own?.held ?? 0 }];
    });
}

export const partOf = (x: Pick<SheetStudent, "byPart">, partId: number): Hours =>
  x.byPart.find((y) => y.part.valueId === partId)?.hours ?? NO_HOURS;

const byRoll = (a: SheetStudent, b: SheetStudent) =>
  (a.rollNo ?? "").localeCompare(b.rollNo ?? "", undefined, { numeric: true }) || a.name.localeCompare(b.name);

/** Everybody by roll number, or only those who missed something, the most missed first. */
export function chooseStudents(students: readonly SheetStudent[], show: "all" | "missed"): SheetStudent[] {
  const list = [...students].sort(byRoll);
  return show === "all" ? list : list.filter((x) => x.total.missed > 0).sort((a, b) => b.total.missed - a.total.missed || byRoll(a, b));
}

/** "3 classes are not marked yet, so their hours are missing here."; null when all are marked. */
export const unmarkedText = (n: number): string | null =>
  n > 0 ? `${n} ${n === 1 ? "class is" : "classes are"} not marked yet, so ${n === 1 ? "its" : "their"} hours are missing here.` : null;

/** What must be said beside the hours. */
export function sheetNotes(p: { today: string | null; unmarked: number; students: ReadonlyArray<Pick<SheetStudent, "total">> }): { upTo: string | null; unmarked: string | null; legend: string } {
  return {
    upTo: p.today ? `up to ${formatIndiaDate(p.today)}` : null,
    unmarked: unmarkedText(p.unmarked),
    legend: [
      p.students.some((x) => x.total.before > 0) ? "Done: hours attended, and hours from before the ERP." : "Done: hours attended.",
      ...(p.students.some((x) => x.total.extra > 0) ? ["Extra: more than needed, not counted in done."] : []),
      "Missed: held, but the student was not there.",
      "Still to do: needed and not done yet, also what is not held yet.",
    ].join(" "),
  };
}

/** The sheet for Excel; hours stay numbers. */
export function hoursSheet(p: {
  college: string;
  title: string;
  period: string;
  notes: readonly string[];
  parts: readonly SheetPart[];
  students: readonly SheetStudent[];
}): XlsxSheet {
  const about: XlsxCell[][] = [[p.college], [`Hours, ${p.title}, ${p.period}`], ...p.notes.map((x) => [x])];
  return {
    name: "Hours",
    rows: [
      ...about,
      [
        "Roll no.",
        "Admission no.",
        "Registration no.",
        "Student",
        ...p.parts.flatMap((x) => [`${x.label}, needed`, `${x.label}, done`, `${x.label}, missed`]),
        "All, needed",
        "All, held",
        "All, done",
        "Of these before the ERP",
        "Extra",
        "All, missed",
        "Still to do",
        "Done %",
      ],
      ...p.students.map((x) => [
        x.rollNo,
        x.admissionNo,
        x.regNo,
        x.name,
        ...p.parts.flatMap((part) => {
          const h = partOf(x, part.valueId);
          return [h.needed, h.done, h.missed];
        }),
        x.total.needed,
        x.total.held,
        x.total.done,
        x.total.before,
        x.total.extra,
        x.total.missed,
        x.total.left,
        donePct(x.total),
      ]),
    ],
    bold: [0, 1],
    wrap: [about.length],
    widths: [12, 16, 18, 30, ...p.parts.flatMap(() => [12, 12, 12]), 12, 12, 12, 14, 10, 12, 12, 10],
    freeze: { rows: about.length + 1, columns: 4 },
  };
}

/** The subjects of a batch for Excel, a row per subject and part. */
export function subjectsSheet(p: { college: string; title: string; period: string; notes: readonly string[]; subjects: readonly BatchSubject[] }): XlsxSheet {
  const about: XlsxCell[][] = [[p.college], [`Hours by subject, ${p.title}, ${p.period}`], ...p.notes.map((x) => [x])];
  return {
    name: "Subjects",
    rows: [
      ...about,
      ["Year", "Subject", "Part", "Needed", "Held so far", "Not held yet", "Extra", "Held %"],
      ...p.subjects.flatMap((x) => x.parts.map((y) => [x.yearNo, x.title, y.part.label, y.needed, y.held, y.left, y.extra, donePct(y)])),
    ],
    bold: [0, 1],
    wrap: [about.length],
    widths: [8, 48, 18, 12, 12, 12, 10, 10],
    freeze: { rows: about.length + 1, columns: 3 },
  };
}

// ---- Old hours -----------------------------------------------------------------------

/** What was typed in a box: a number of hours, or empty for none. */
export function readOldHours(text: string, needed: number, part: string): { ok: true; hours: number } | { ok: false; error: string } {
  const t = text.trim();
  if (t === "") return { ok: true, hours: 0 };
  if (!/^\d{1,5}(\.\d{1,2})?$/.test(t)) return { ok: false, error: `“${t}” is not a number of hours.` };
  const hours = Number(t);
  if (hours > needed) return { ok: false, error: `${part} has only ${hoursText(needed)} hours, not ${hoursText(hours)}.` };
  return { ok: true, hours };
}
