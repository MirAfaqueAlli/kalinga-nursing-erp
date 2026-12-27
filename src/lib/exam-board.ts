/**
 * The marks of an exam the office enters from the result of a board or university: every student and
 * paper in one table, with the exam roll numbers and the date the result came out.
 */
import { and, desc, eq, inArray } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import { exam, examBoard, examRoll, examSchedule, mark } from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { isPendingMigration } from "@/lib/db-errors";
import { passPercentOf } from "@/lib/exam-pass";
import { markEntryBlockReason, passMarksFor, sitsWithTicket } from "@/lib/exam-rules";
import { doubleRolls, examRollError, markText } from "@/lib/exam-marks-rules";
import { boardResultDate, examRolls } from "@/lib/exam-rolls";
import { BOARD_PENDING } from "@/lib/exam-schedule";
import {
  ExamError,
  examRoster,
  getExamHeader,
  getExamPapers,
  saveMarksIn,
  ticketStates,
  type ExamHeader,
  type ExamPaper,
  type MarkChange,
  type RosterStudent,
} from "@/lib/exams";
import { formatIndiaDate, isValidIsoDate, todayKolkataIso } from "@/lib/leave-rules";
import { utcNowSql } from "@/lib/notice-rules";

/** A student's box for one paper; there is none for a paper they don't write. */
export type BoardCell = { mark: string; note: string; internal: number | null; passMarks: number };
export type BoardRow = RosterStudent & {
  roll: string;
  /** Why the student may not write the exam; null when they may. */
  kept: string | null;
  cells: Record<number, BoardCell>;
};
export type BoardPaper = ExamPaper & { block: string | null };
export type BoardSheet = { header: ExamHeader; papers: BoardPaper[]; rows: BoardRow[]; resultDate: string | null };

export async function getBoardSheet(examId: number): Promise<BoardSheet | null> {
  const header = await getExamHeader(examId);
  if (!header) return null;
  const papers = await getExamPapers(examId);
  const ids = papers.map((p) => p.scheduleId);
  const again = header.kind === "supplementary";
  // Of a supplementary exam each paper has its own students.
  const [everybody, perPaper, marks, rolls, resultDate] = await Promise.all([
    examRoster(db, header, ids),
    again ? Promise.all(ids.map(async (id) => new Set((await examRoster(db, header, [id])).map((r) => r.enrollmentId)))) : null,
    ids.length ? db.select().from(mark).where(inArray(mark.scheduleId, ids)) : [],
    examRolls(examId),
    boardResultDate(examId),
  ]);
  const people = everybody.map((r) => r.enrollmentId);
  const [states, internal, passPct] = await Promise.all([
    header.hallTickets ? ticketStates(db, examId, people) : null,
    internalMarks(papers, people),
    passPercentOf(db, [examId], people),
  ]);
  const byBox = new Map(marks.map((m) => [`${m.enrollmentId}:${m.scheduleId}`, m]));
  const today = todayKolkataIso();
  return {
    header,
    resultDate,
    papers: papers.map((p) => ({
      ...p,
      block: markEntryBlockReason({ examStatus: header.status, examDate: p.examDate, today, paperLocked: p.lockedAt !== null, paperActive: p.isActive }),
    })),
    rows: everybody.map((r) => {
      const sits = sitsWithTicket({ hallTickets: states !== null, ticket: states?.get(r.enrollmentId) ?? "issued" });
      return {
        ...r,
        roll: rolls.get(r.enrollmentId) ?? "",
        kept: sits.permitted ? null : sits.reason,
        cells: Object.fromEntries(
          papers.flatMap((p, i) => {
            if (perPaper && !perPaper[i].has(r.enrollmentId)) return [];
            const m = byBox.get(`${r.enrollmentId}:${p.scheduleId}`);
            const cell: BoardCell = {
              mark: markText({ marks: m?.marksObtained == null ? null : Number(m.marksObtained), absent: m?.isAbsent === 1 }),
              note: m?.remarks ?? "",
              internal: p.internalPart ? (internal.get(`${r.enrollmentId}:${p.internalPart.componentId}`) ?? null) : null,
              passMarks: passMarksFor(p, passPct(examId, r.enrollmentId)),
            };
            return [[p.scheduleId, cell]];
          }),
        ),
      };
    }),
  };
}

/** The published internal marks that belong to papers with one total, by student and part: the latest ones. */
async function internalMarks(papers: readonly ExamPaper[], enrollmentIds: readonly number[]): Promise<Map<string, number>> {
  const parts = papers.flatMap((p) => (p.internalPart ? [p.internalPart.componentId] : []));
  if (parts.length === 0 || enrollmentIds.length === 0) return new Map();
  const rows = await db
    .select({ enrollmentId: mark.enrollmentId, componentId: examSchedule.componentId, marks: mark.marksObtained })
    .from(mark)
    .innerJoin(examSchedule, eq(mark.scheduleId, examSchedule.scheduleId))
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .where(and(inArray(mark.enrollmentId, [...enrollmentIds]), inArray(examSchedule.componentId, parts), eq(examSchedule.isActive, 1), eq(exam.status, "published")))
    .orderBy(desc(exam.publishedOn), desc(exam.examId));
  const out = new Map<string, number>();
  for (const r of rows) {
    const key = `${r.enrollmentId}:${r.componentId}`;
    if (r.marks !== null && !out.has(key)) out.set(key, Number(r.marks));
  }
  return out;
}

export type BoardChanges = {
  examId: number;
  resultDate: { value: string; was: string } | null;
  rolls: Array<{ enrollmentId: number; roll: string; was: string }>;
  papers: Array<{ scheduleId: number; entries: MarkChange[] }>;
};

/** Saves everything that was changed in the table, or nothing. */
export async function saveBoardSheet(d: BoardChanges, userId: number): Promise<{ marks: number }> {
  return withTransaction(async (tx) => {
    const [e] = await tx.select().from(exam).where(eq(exam.examId, d.examId)).limit(1).for("update");
    if (!e) throw new ExamError("Exam not found.");
    if (e.status === "draft") throw new ExamError("The exam schedule is not published yet.");
    if (e.status === "cancelled") throw new ExamError("The exam is cancelled.");
    const papers = await getExamPapers(d.examId, { exec: tx });
    const now = utcNowSql();
    const log: Record<string, unknown> = {};

    try {
      if (d.resultDate) {
        const { value, was } = d.resultDate;
        const current = (await boardResultDate(e.examId, tx)) ?? "";
        if (current !== was) throw new ExamError("Somebody else changed the result date meanwhile. Reload the page.");
        if (value) {
          if (!isValidIsoDate(value)) throw new ExamError("Result date: this is not a date.");
          if (value > todayKolkataIso()) throw new ExamError("Result date: this day is still to come.");
          if (e.startDate && value < e.startDate) throw new ExamError(`Result date: the exam began on ${formatIndiaDate(e.startDate)}.`);
        }
        const set = { resultDate: value || null, updatedBy: userId, updatedAt: now };
        await tx.insert(examBoard).values({ examId: e.examId, ...set }).onDuplicateKeyUpdate({ set });
        log.resultDate = { from: was || null, to: value || null };
      }
      if (d.rolls.length) {
        const roster = new Map((await examRoster(tx, e, papers.map((p) => p.scheduleId))).map((r) => [r.enrollmentId, r.name]));
        const rolls = await examRolls(e.examId, tx);
        for (const r of d.rolls) {
          const name = roster.get(r.enrollmentId);
          if (!name) throw new ExamError("A student does not write this exam any more. Reload the page.");
          if ((rolls.get(r.enrollmentId) ?? "") !== r.was) throw new ExamError(`${name}: somebody else changed the exam roll no. meanwhile. Reload the page.`);
          const wrong = examRollError(r.roll);
          if (wrong) throw new ExamError(`${name}, exam roll no.: ${wrong.charAt(0).toLowerCase()}${wrong.slice(1)}.`);
        }
        for (const r of d.rolls) rolls.set(r.enrollmentId, r.roll.trim());
        const twice = doubleRolls([...rolls].map(([enrollmentId, roll]) => ({ enrollmentId, roll })));
        if (twice.size) throw new ExamError(`The same exam roll no. stands twice: ${[...twice].slice(0, 4).map((id) => roster.get(id) ?? "a student").join(", ")}.`);
        // Emptied first, so two students can swap their numbers.
        await tx
          .update(examRoll)
          .set({ rollNo: null })
          .where(and(eq(examRoll.examId, e.examId), inArray(examRoll.enrollmentId, d.rolls.map((r) => r.enrollmentId))));
        for (const r of d.rolls) {
          const set = { rollNo: r.roll.trim() || null, updatedBy: userId, updatedAt: now };
          await tx.insert(examRoll).values({ examId: e.examId, enrollmentId: r.enrollmentId, ...set }).onDuplicateKeyUpdate({ set });
        }
        log.rolls = d.rolls.slice(0, 200).map((r) => ({ enrollmentId: r.enrollmentId, from: r.was || null, to: r.roll.trim() || null }));
      }
    } catch (error) {
      if (isPendingMigration(error)) throw new ExamError(BOARD_PENDING);
      throw error;
    }
    if (Object.keys(log).length) await recordAudit({ userId, action: "exams.board.save", entityName: "exam", entityId: e.examId, newValue: log }, tx);

    let marks = 0;
    for (const p of d.papers) {
      const paper = papers.find((x) => x.scheduleId === p.scheduleId);
      if (!paper) throw new ExamError("A paper is not in this exam any more. Reload the page.");
      marks += (await ofPaper(paper, () => saveMarksIn(tx, { ...p, actorUserId: userId }))).changed;
    }
    return { marks };
  });
}

/** Names the paper in what goes wrong with it. */
export async function ofPaper<T>(paper: Pick<ExamPaper, "courseTitle">, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof ExamError) throw new ExamError(`${paper.courseTitle}: ${e.message}`);
    throw e;
  }
}
