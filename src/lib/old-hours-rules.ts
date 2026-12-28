/**
 * Old Hours (pure): hours done before the college used the ERP. What is typed already, from
 * which day the ERP counts by itself, and the Excel sheet: written, and read back.
 */
import { hoursText, readOldHours, round2 } from "@/lib/hours-sheet-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import type { XlsxCell, XlsxSheet } from "@/lib/xlsx-write";

/** `since`: the first day whose hours the ERP counts by itself; null: none counted. */
export type OldPart = { componentId: number; label: string; needed: number; since: string | null };
export type OldSubject = { ccId: number; title: string; parts: OldPart[] };
export type OldCell = {
  /** Hours typed. */
  typed: number;
  /** Hours counted from attendance and hospital duty. */
  counted: number;
  reason: string | null;
  by: string | null;
  on: string | null;
};
export type OldStudent = {
  studentId: number;
  name: string;
  rollNo: string | null;
  admissionNo: string;
  cells: Record<string, OldCell>;
};
/** One changed box: what is in it now, and what was in it when it was opened. */
export type OldEntry = { studentId: number; ccId: number; componentId: number; text: string; was: number };

const EMPTY: OldCell = { typed: 0, counted: 0, reason: null, by: null, on: null };

export const cellKey = (ccId: number, componentId: number) => `${ccId}:${componentId}`;
export const cellOf = (x: Pick<OldStudent, "cells">, ccId: number, componentId: number): OldCell => x.cells[cellKey(ccId, componentId)] ?? EMPTY;

/** How many students have old hours in this part. */
export const enteredFor = (students: readonly OldStudent[], ccId: number, componentId: number): number =>
  students.filter((x) => cellOf(x, ccId, componentId).typed > 0).length;

export type EnteredFrom = { reason: string | null; by: string | null; on: string | null; names: string[] };

/** Where the typed hours of a subject came from, the latest first. */
export function enteredFrom(subject: OldSubject, students: readonly OldStudent[]): EnteredFrom[] {
  const out = new Map<string, EnteredFrom>();
  for (const x of students) {
    // Two students may have the same name.
    const named = new Set<string>();
    for (const p of subject.parts) {
      const { typed, reason, by, on } = cellOf(x, subject.ccId, p.componentId);
      if (typed === 0) continue;
      const key = JSON.stringify([reason, by, on]);
      const own = out.get(key) ?? { reason, by, on, names: [] };
      if (!named.has(key)) own.names.push(x.name);
      named.add(key);
      out.set(key, own);
    }
  }
  return [...out.values()].sort((a, b) => (b.on ?? "").localeCompare(a.on ?? "") || b.names.length - a.names.length);
}

/** Hours of classes marked in the ERP must not be typed again; null when none are counted. */
export function sinceText(parts: readonly OldPart[]): string | null {
  const days = [...new Set(parts.flatMap((p) => (p.since ? [p.since] : [])))].sort();
  if (days.length === 0) return null;
  const everywhere = days.length === 1 && parts.every((p) => p.since);
  const when = days
    .map((d) => formatIndiaDate(d) + (everywhere ? "" : ` (${parts.filter((p) => p.since === d).map((p) => p.label).join(", ")})`))
    .join(" and ");
  return `Attendance in the ERP starts on ${when}. Type only the hours done before that day.`;
}

// ---- The Excel sheet -----------------------------------------------------------------

type Column = OldPart & { ccId: number; title: string; head: string };

/** Capitals, spaces and the hours in brackets don't matter. */
const headKey = (text: string) =>
  text
    .replace(/\([\d.,]+ h\)/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();

/** A column for each part of each subject; two of the same name are told apart by a number. */
export function oldHoursColumns(subjects: readonly OldSubject[]): Column[] {
  const seen = new Map<string, number>();
  return subjects.flatMap((s) =>
    s.parts.map((p) => {
      const name = `${s.title}: ${p.label}`;
      const nth = (seen.get(headKey(name)) ?? 0) + 1;
      seen.set(headKey(name), nth);
      return { ...p, ccId: s.ccId, title: s.title, head: `${name}${nth > 1 ? ` #${nth}` : ""} (${hoursText(p.needed)} h)` };
    }),
  );
}

const ROLL = "Roll no.";
/** Sheets downloaded before 28 Dec 2026 find the student by this one. */
const ADMISSION = "Admission no.";
const NAME = "Name";

export function oldHoursSheet(p: { title: string; subjects: readonly OldSubject[]; students: readonly OldStudent[] }): XlsxSheet {
  const columns = oldHoursColumns(p.subjects);
  const rows: XlsxCell[][] = [[p.title], ["Type only hours done before the ERP. An empty box changes nothing."]];
  if (columns.some((c) => c.since)) {
    rows.push([null, "Only hours before this day", ...columns.map((c) => (c.since ? formatIndiaDate(c.since) : null))]);
  }
  const head = rows.length;
  rows.push([ROLL, NAME, ...columns.map((c) => c.head)]);
  for (const x of p.students) {
    rows.push([x.rollNo ?? x.admissionNo, x.name, ...columns.map((c) => cellOf(x, c.ccId, c.componentId).typed || null)]);
  }
  return {
    name: "Old hours",
    rows,
    bold: [0],
    wrap: [head],
    widths: [20, 28, ...columns.map(() => 18)],
    freeze: { rows: head + 1, columns: 2 },
  };
}

export type ReadSheet =
  | { ok: false; error: string }
  | {
      ok: true;
      /** Boxes that differ from what is saved. */
      entries: OldEntry[];
      /** Anything here and nothing is saved. */
      problems: string[];
      /** Boxes that already hold the same hours. */
      same: number;
    };

/** Excel keeps 40.1 as 40.100000000000001. */
const tidy = (text: string) => {
  const n = Number(text);
  return /^\d+\.\d{3,}$/.test(text) && Math.abs(n - round2(n)) < 1e-6 ? String(round2(n)) : text;
};
const plain = (text: string) => text.replace(/\s+/g, " ").trim().toLowerCase();

/** Reads a filled-in sheet. `year`: "1st Year". */
export function readOldHoursSheet(
  rows: ReadonlyArray<readonly string[]>,
  p: { subjects: readonly OldSubject[]; students: readonly OldStudent[]; year: string },
): ReadSheet {
  const at = rows.findIndex((row) => row.some((c) => plain(c) === plain(ROLL) || plain(c) === plain(ADMISSION)));
  if (at < 0) return { ok: false, error: "This is not the Old Hours sheet. Download the sheet here, fill it in and upload that file." };
  const head = rows[at];
  const admissionAt = head.findIndex((c) => plain(c) === plain(ADMISSION));
  const numberAt = admissionAt >= 0 ? admissionAt : head.findIndex((c) => plain(c) === plain(ROLL));
  const nameAt = head.findIndex((c) => plain(c) === plain(NAME));
  const known = new Map(oldHoursColumns(p.subjects).map((c) => [headKey(c.head), c]));
  const byNumber = new Map(p.students.map((x) => [plain((admissionAt >= 0 ? null : x.rollNo) ?? x.admissionNo), x]));
  const data = rows.slice(at + 1).map((cells, i) => ({ cells, line: at + 2 + i }));

  const problems: string[] = [];
  const columns: Array<{ i: number; column: Column }> = [];
  const width = Math.max(...rows.slice(at).map((row) => row.length));
  for (let i = 0; i < width; i++) {
    const title = head[i] ?? "";
    if (i === numberAt || i === nameAt || plain(title) === plain(ROLL)) continue;
    const column = known.get(headKey(title));
    if (column && columns.some((c) => c.column === column)) problems.push(`The column “${title.trim()}” is there twice.`);
    else if (column) columns.push({ i, column });
    else if (data.some(({ cells }) => (cells[i] ?? "").trim() !== "")) {
      problems.push(title.trim() ? `The column “${title.trim()}” is not a subject of ${p.year}.` : `Column ${i + 1} has hours but no subject above it.`);
    }
  }
  if (columns.length === 0) return { ok: false, error: `No subject of ${p.year} is in this file. Check the batch and the year, or download the sheet again.` };

  const filled = data.filter(({ cells }) => cells.some((c, i) => i !== nameAt && (c ?? "").trim() !== ""));
  if (filled.length > 0 && !filled.some(({ cells }) => byNumber.has(plain(cells[numberAt] ?? "")))) {
    return { ok: false, error: `None of the students in this file is in ${p.year} of this batch. Check the batch and the year.` };
  }

  const entries: OldEntry[] = [];
  const seen = new Set<number>();
  let same = 0;
  for (const { cells, line } of filled) {
    const number = (cells[numberAt] ?? "").trim();
    const name = nameAt < 0 ? "" : (cells[nameAt] ?? "").trim();
    const student = byNumber.get(plain(number));
    if (!student) {
      problems.push(number ? `Row ${line}: ${number}${name ? ` (${name})` : ""} is not in ${p.year} of this batch.` : `Row ${line} has no roll no.`);
      continue;
    }
    // Only some columns were sorted: the hours would go to the wrong student.
    if (name && plain(name) !== plain(student.name)) {
      problems.push(`Row ${line}: ${number} is ${student.name}, but the sheet says ${name}.`);
      continue;
    }
    if (seen.has(student.studentId)) {
      problems.push(`Row ${line}: ${student.name} is there twice.`);
      continue;
    }
    seen.add(student.studentId);
    for (const { i, column } of columns) {
      const text = tidy((cells[i] ?? "").trim());
      if (text === "") continue;
      const read = readOldHours(text, column.needed, column.label);
      const was = cellOf(student, column.ccId, column.componentId).typed;
      if (!read.ok) problems.push(`Row ${line}, ${student.name}, ${column.title}: ${read.error}`);
      else if (read.hours === was) same += was > 0 ? 1 : 0;
      else entries.push({ studentId: student.studentId, ccId: column.ccId, componentId: column.componentId, text: String(read.hours), was });
    }
  }
  return { ok: true, entries, problems, same };
}
