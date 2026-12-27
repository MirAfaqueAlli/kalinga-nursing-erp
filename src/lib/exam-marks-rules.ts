/** Entering the marks of a paper and reading a result, without the database. */
import { paperOutcome, parseMarkEntry, type PaperOutcome } from "@/lib/exam-rules";

export const ABSENT = "AB";

/** A saved mark as it stands in its box. */
export const markText = (m: { marks: number | null; absent: boolean }) => (m.absent ? ABSENT : m.marks === null ? "" : String(m.marks));

export type TypedMark = { outcome: PaperOutcome; error: string | null };

/** What a box says while it is typed. */
export function readMark(text: string, paper: { maxMarks: number; passMarks: number }): TypedMark {
  const m = parseMarkEntry({ raw: text, absent: false }, paper.maxMarks);
  if (m.kind === "error") return { outcome: "pending", error: m.message };
  return { outcome: paperOutcome({ marks: m.kind === "marks" ? m.marks : null, absent: m.kind === "absent", ...paper }), error: null };
}

/** Whether two texts of a box say the same: "7" and "07.0", "ab" and "AB". */
export function sameMark(a: string, b: string): boolean {
  const [x, y] = [a.trim().toUpperCase(), b.trim().toUpperCase()].map((t) => (t === "A" ? ABSENT : t));
  return x === y || (x !== "" && y !== "" && Number(x) === Number(y));
}

/** Marks copied from Excel, one under the other; null for a single one, which is pasted as usual. */
export function pastedMarks(text: string): string[] | null {
  const lines = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n");
  return lines.length > 1 ? lines.map((l) => l.split("\t")[0].trim()) : null;
}

/** A table copied from Excel, row by row; null for a single cell, which is pasted as usual. */
export function pastedTable(text: string): string[][] | null {
  const lines = text.replace(/\r/g, "").replace(/\n+$/, "").split("\n");
  return lines.length > 1 || lines[0].includes("\t") ? lines.map((l) => l.split("\t").map((c) => c.trim())) : null;
}

/** Why an exam roll number can't be right, or null. */
export function examRollError(roll: string): string | null {
  const t = roll.trim();
  if (t === "") return null;
  if (t.length > 40) return "Longer than 40 characters";
  return /^[\p{L}\p{N}][\p{L}\p{N} ./-]*$/u.test(t) ? null : "Only letters, numbers, / and -";
}

/** Exam roll numbers that stand with more than one student. */
export function doubleRolls(rolls: ReadonlyArray<{ enrollmentId: number; roll: string }>): Set<number> {
  const by = new Map<string, number[]>();
  for (const r of rolls) {
    const key = r.roll.trim().toUpperCase();
    if (key) by.set(key, [...(by.get(key) ?? []), r.enrollmentId]);
  }
  return new Set([...by.values()].filter((ids) => ids.length > 1).flat());
}

/** A total that can't be, seen next to the internal marks the college has; null when it can. */
export function totalDoubt(total: number | null, internal: number | null, paperMax: number): string | null {
  if (total === null || internal === null) return null;
  if (total < internal) return `Less than the internal marks, ${num(internal)}`;
  return total - internal > paperMax ? `Too much with internal marks ${num(internal)}` : null;
}

/** The subjects whose marks are late: the paper is over (or today) and they are not submitted. */
export const marksLate = <P extends { examDate: string | null; lockedAt: string | null }>(papers: readonly P[], today: string): P[] =>
  papers.filter((p) => p.lockedAt === null && p.examDate !== null && p.examDate <= today);

const num = (n: number) => String(Number(n.toFixed(2)));

/** A student's own result in one line, for the bell. */
export function resultLine(r: { status: string; total: number; max: number; pct: number; failedPapers: number; withheld: boolean }): string {
  if (r.withheld) return "Your result is on hold. Ask the exam office.";
  if (r.status === "not_permitted") return "You were not permitted to write this exam.";
  if (r.status === "absent") return "You were absent in every paper.";
  const failed = r.status === "fail" ? ` ${r.failedPapers} ${r.failedPapers === 1 ? "paper" : "papers"} not passed.` : " Passed.";
  return `${num(r.total)} of ${num(r.max)}, ${num(r.pct)}%.${failed}`;
}

export type ResultCell = { marks: number | null; absent: boolean; outcome: PaperOutcome };

/** Under each subject of the result: the average of those who wrote it, and how many did not pass. */
export function paperSummary(cells: ReadonlyArray<ResultCell | undefined>): { average: number | null; notPassed: number } {
  const written = cells.flatMap((c) => (c && c.marks !== null && !c.absent ? [c.marks] : []));
  return {
    average: written.length ? Math.round((written.reduce((a, b) => a + b, 0) / written.length) * 10) / 10 : null,
    notPassed: cells.filter((c) => c && (c.outcome === "fail" || c.outcome === "absent")).length,
  };
}
