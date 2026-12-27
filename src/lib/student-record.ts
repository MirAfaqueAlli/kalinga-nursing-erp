/** What the college's cumulative record (docbook) asks for and is typed by hand (change 73). */
import { and, asc, desc, eq, inArray, isNotNull, ne } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import { batch, calendarEvent, calendarEventBatch, enrollment, programme, student, studentRecord, studentRecordYear } from "@/db/schema";
import { STUDY_LEAVE_KIND } from "@/lib/academic-calendar-rules";
import { recordAudit } from "@/lib/audit";
import { orNone } from "@/lib/days-off";
import { isPendingMigration } from "@/lib/db-errors";
import { todayKolkataIso } from "@/lib/leave-rules";
import { utcNowSql } from "@/lib/notice-rules";
import { recordDateError, recordParts, registrationNoError, studyLeaveText, type RecordPart } from "@/lib/student-record-rules";

type Runner = Tx | typeof db;

export class RecordError extends Error {}
export const RECORD_PENDING = "The database change for the docbook (73) has not been run yet.";

export type StudyLeave = { yearNo: number; from: string; to: string };

/** The study leave of a student's years, from the academic calendar. */
export async function studyLeaveOf(studentId: number, runner: Runner = db): Promise<StudyLeave[]> {
  const years = await runner
    .select({ yearNo: enrollment.yearNo, ayId: enrollment.ayId, batchId: enrollment.batchId })
    .from(enrollment)
    .where(eq(enrollment.studentId, studentId));
  if (years.length === 0) return [];
  const events = await runner
    .select({ eventId: calendarEvent.eventId, ayId: calendarEvent.ayId, from: calendarEvent.startDate, to: calendarEvent.endDate })
    .from(calendarEvent)
    .where(
      and(
        eq(calendarEvent.eventType, STUDY_LEAVE_KIND),
        eq(calendarEvent.isActive, 1),
        isNotNull(calendarEvent.startDate),
        inArray(calendarEvent.ayId, [...new Set(years.map((y) => y.ayId))]),
      ),
    )
    .orderBy(asc(calendarEvent.startDate));
  if (events.length === 0) return [];
  const forBatches = await orNone(runner.select().from(calendarEventBatch).where(inArray(calendarEventBatch.eventId, events.map((e) => e.eventId))));
  return events.flatMap((e) => {
    const batches = forBatches.filter((b) => b.eventId === e.eventId).map((b) => b.batchId);
    const year = years.find((y) => y.ayId === e.ayId && (batches.length === 0 || batches.includes(y.batchId)));
    return year ? [{ yearNo: year.yearNo, from: e.from!, to: e.to ?? e.from! }] : [];
  });
}

export type DocbookDetails = {
  programme: { name: string; years: number } | null;
  parts: RecordPart[];
  monetaryHelp: string;
  activities: string;
  awards: string;
  completedOn: string | null;
  registeredOn: string | null;
  /** By year. */
  remarks: Record<number, string>;
  /** By year and part, "3:2". */
  ranks: Record<string, string>;
  studyLeave: StudyLeave[];
};

export async function getDocbookDetails(studentId: number, runner: Runner = db): Promise<DocbookDetails> {
  const [courses, [own], years, studyLeave] = await Promise.all([
    runner
      .select({ name: programme.name, years: programme.durationYears })
      .from(enrollment)
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .where(eq(enrollment.studentId, studentId))
      .orderBy(asc(enrollment.yearNo), asc(enrollment.enrollmentId)),
    orNone(runner.select().from(studentRecord).where(eq(studentRecord.studentId, studentId)).limit(1)),
    orNone(runner.select().from(studentRecordYear).where(eq(studentRecordYear.studentId, studentId))),
    studyLeaveOf(studentId, runner),
  ]);
  const course = courses[courses.length - 1] ?? null;
  return {
    programme: course,
    parts: course ? recordParts(course) : [],
    monetaryHelp: own?.monetaryHelp ?? "",
    activities: own?.activities ?? "",
    awards: own?.awards ?? "",
    completedOn: own?.completedOn ?? null,
    registeredOn: own?.registeredOn ?? null,
    remarks: Object.fromEntries(years.flatMap((y) => (y.leaveRemark ? [[y.yearNo, y.leaveRemark]] : []))),
    ranks: Object.fromEntries(
      years.flatMap((y) => [...(y.rank1 ? [[`${y.yearNo}:1`, y.rank1]] : []), ...(y.rank2 ? [[`${y.yearNo}:2`, y.rank2]] : [])]),
    ),
    studyLeave,
  };
}

/** The details year by year, as the form shows them. */
export function docbookYears(d: DocbookDetails) {
  return [...new Set(d.parts.map((p) => p.yearNo))].map((yearNo) => {
    const parts = d.parts.filter((p) => p.yearNo === yearNo);
    return {
      yearNo,
      label: parts[0].label.split(",")[0],
      studyLeave: d.studyLeave.filter((x) => x.yearNo === yearNo).map(studyLeaveText),
      remark: d.remarks[yearNo] ?? "",
      parts: parts.map((p) => ({ part: p.part, label: p.label.split(", ")[1] ?? "", rank: d.ranks[`${yearNo}:${p.part}`] ?? "" })),
    };
  });
}

export type DetailsInput = {
  studentId: number;
  registrationNo: string;
  registeredOn: string;
  completedOn: string;
  monetaryHelp: string;
  activities: string;
  awards: string;
  remarks: Record<number, string>;
  ranks: Record<string, string>;
};

const orNull = (text: string) => text.trim() || null;

/** Another student who has this registration number. */
async function registrationHolder(tx: Tx, no: string, studentId: number): Promise<string | null> {
  const [row] = await tx
    .select({ name: student.name })
    .from(student)
    .where(and(eq(student.councilEnrollmentNo, no), ne(student.studentId, studentId)))
    .limit(1);
  return row?.name ?? null;
}

export async function saveDocbookDetails(d: DetailsInput, userId: number): Promise<void> {
  await withTransaction(async (tx) => {
    const [who] = await tx
      .select({ admittedOn: student.admissionDate, registrationNo: student.councilEnrollmentNo })
      .from(student)
      .where(eq(student.studentId, d.studentId))
      .limit(1)
      .for("update");
    if (!who) throw new RecordError("Student not found.");
    const today = todayKolkataIso();
    for (const [label, value] of [
      ["Registration date", d.registeredOn],
      ["Completion date", d.completedOn],
    ] as const) {
      const wrong = recordDateError(value, { admittedOn: who.admittedOn, today });
      if (wrong) throw new RecordError(`${label}: ${wrong.charAt(0).toLowerCase()}${wrong.slice(1)}.`);
    }
    const no = orNull(d.registrationNo);
    if (no !== who.registrationNo && no) {
      const holder = await registrationHolder(tx, no, d.studentId);
      if (holder) throw new RecordError(`${holder} already has this registration no.`);
    }
    try {
      const before = await getDocbookDetails(d.studentId, tx);
      const now = utcNowSql();
      if (no !== who.registrationNo) await tx.update(student).set({ councilEnrollmentNo: no }).where(eq(student.studentId, d.studentId));
      const set = {
        monetaryHelp: orNull(d.monetaryHelp),
        activities: orNull(d.activities),
        awards: orNull(d.awards),
        completedOn: d.completedOn || null,
        registeredOn: d.registeredOn || null,
        updatedBy: userId,
        updatedAt: now,
      };
      await tx.insert(studentRecord).values({ studentId: d.studentId, ...set }).onDuplicateKeyUpdate({ set });
      for (const yearNo of new Set(before.parts.map((p) => p.yearNo))) {
        const year = {
          leaveRemark: orNull(d.remarks[yearNo] ?? ""),
          rank1: orNull(d.ranks[`${yearNo}:1`] ?? ""),
          rank2: orNull(d.ranks[`${yearNo}:2`] ?? ""),
          updatedBy: userId,
          updatedAt: now,
        };
        await tx.insert(studentRecordYear).values({ studentId: d.studentId, yearNo, ...year }).onDuplicateKeyUpdate({ set: year });
      }
      const { monetaryHelp, activities, awards, completedOn, registeredOn, remarks, ranks } = before;
      await recordAudit(
        {
          userId,
          action: "student.docbook.save",
          entityName: "student",
          entityId: d.studentId,
          oldValue: { registrationNo: who.registrationNo, monetaryHelp, activities, awards, completedOn, registeredOn, remarks, ranks },
          newValue: { ...d, registrationNo: no },
        },
        tx,
      );
    } catch (error) {
      if (isPendingMigration(error)) throw new RecordError(RECORD_PENDING);
      throw error;
    }
  });
}

// ---- A whole batch ---------------------------------------------------------------------

/** The batches with students, also those that finished; the newest first. */
export async function listRecordBatches(): Promise<Array<{ batchId: number; name: string; programme: string }>> {
  const rows = await db
    .selectDistinct({ batchId: batch.batchId, name: batch.name, programme: programme.name, startYear: batch.startYear })
    .from(batch)
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(enrollment, eq(enrollment.batchId, batch.batchId))
    .orderBy(desc(batch.startYear), asc(batch.name));
  return rows.map(({ batchId, name, programme }) => ({ batchId, name, programme }));
}

export type RecordRow = {
  studentId: number;
  name: string;
  rollNo: string | null;
  admissionNo: string;
  admittedOn: string | null;
  dropped: boolean;
  registrationNo: string;
  registeredOn: string;
  completedOn: string;
};

/** Everybody who studies or studied in the batch. */
export async function getBatchRecords(batchId: number, runner: Runner = db): Promise<RecordRow[]> {
  const rows = await runner
    .select({
      studentId: student.studentId,
      name: student.name,
      rollNo: enrollment.rollNo,
      admissionNo: student.admissionNo,
      admittedOn: student.admissionDate,
      status: student.status,
      registrationNo: student.councilEnrollmentNo,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(eq(enrollment.batchId, batchId))
    .orderBy(asc(enrollment.yearNo), asc(enrollment.enrollmentId));
  // The latest year of each student.
  const people = new Map(rows.map((r) => [r.studentId, r]));
  if (people.size === 0) return [];
  const records = await orNone(runner.select().from(studentRecord).where(inArray(studentRecord.studentId, [...people.keys()])));
  const own = new Map(records.map((r) => [r.studentId, r]));
  return [...people.values()]
    .map(({ status, registrationNo, ...r }) => ({
      ...r,
      dropped: status === "dropped",
      registrationNo: registrationNo ?? "",
      registeredOn: own.get(r.studentId)?.registeredOn ?? "",
      completedOn: own.get(r.studentId)?.completedOn ?? "",
    }))
    .sort((a, b) => (a.rollNo ?? "￿").localeCompare(b.rollNo ?? "￿", "en", { numeric: true }) || a.name.localeCompare(b.name));
}

export const RECORD_FIELDS = ["registrationNo", "registeredOn", "completedOn"] as const;
export type RecordField = (typeof RECORD_FIELDS)[number];
export type RecordChange = { studentId: number; field: RecordField; value: string; was: string };

/** Saves everything that was changed in the table, or nothing. */
export async function saveBatchRecords(d: { batchId: number; changes: RecordChange[] }, userId: number): Promise<number> {
  return withTransaction(async (tx) => {
    const ids = [...new Set(d.changes.map((c) => c.studentId))];
    if (ids.length === 0) return 0;
    await tx.select({ id: student.studentId }).from(student).where(inArray(student.studentId, ids)).for("update");
    const rows = new Map((await getBatchRecords(d.batchId, tx)).map((r) => [r.studentId, r]));
    const today = todayKolkataIso();
    for (const c of d.changes) {
      const r = rows.get(c.studentId);
      if (!r) throw new RecordError("A student is not in this batch any more. Reload the page.");
      if (r[c.field] !== c.was) throw new RecordError(`${r.name}: somebody else changed this meanwhile. Reload the page.`);
      const wrong = c.field === "registrationNo" ? registrationNoError(c.value) : recordDateError(c.value, { admittedOn: r.admittedOn, today });
      if (wrong) throw new RecordError(`${r.name}: ${wrong.charAt(0).toLowerCase()}${wrong.slice(1)}.`);
    }
    const nos = d.changes.filter((c) => c.field === "registrationNo");
    try {
      // Emptied first, so two students can swap their numbers.
      if (nos.length) await tx.update(student).set({ councilEnrollmentNo: null }).where(inArray(student.studentId, nos.map((c) => c.studentId)));
      for (const c of nos) {
        const no = orNull(c.value);
        if (!no) continue;
        const holder = await registrationHolder(tx, no, c.studentId);
        if (holder) throw new RecordError(`${rows.get(c.studentId)!.name}: ${holder} already has this registration no.`);
        await tx.update(student).set({ councilEnrollmentNo: no }).where(eq(student.studentId, c.studentId));
      }
      const now = utcNowSql();
      for (const studentId of ids) {
        const dates = d.changes.filter((c) => c.studentId === studentId && c.field !== "registrationNo");
        if (dates.length === 0) continue;
        const set = { ...Object.fromEntries(dates.map((c) => [c.field, c.value || null])), updatedBy: userId, updatedAt: now };
        await tx.insert(studentRecord).values({ studentId, ...set }).onDuplicateKeyUpdate({ set });
      }
    } catch (error) {
      if (isPendingMigration(error)) throw new RecordError(RECORD_PENDING);
      throw error;
    }
    await recordAudit({ userId, action: "student.docbook.batch_save", entityName: "batch", entityId: d.batchId, newValue: { changes: d.changes } }, tx);
    return ids.length;
  });
}
