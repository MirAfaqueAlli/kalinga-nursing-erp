/**
 * Preparing an exam: the subjects and marks to start from, saving the whole schedule at once as a
 * draft, and publishing it. The messages about it are in exam-tell.ts.
 */
import { and, asc, eq, gte, inArray, lte, ne, notInArray, or, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  assessmentComponent,
  batch,
  clinicalPosting,
  clinicalRotation,
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  exam,
  examOption,
  examPaperInternal,
  examSchedule,
  examType,
  hallTicket,
  mark,
  offeringFaculty,
  programme,
  staff,
} from "@/db/schema";
import { listYearSpans } from "@/lib/academic-calendar";
import { recordAudit } from "@/lib/audit";
import { closedBatchProblem, onlyOpen } from "@/lib/batch-states";
import { OCCUPYING_POSTING_STATUSES } from "@/lib/clinical-training-rules";
import { listOffSpans } from "@/lib/days-off";
import { isPendingMigration } from "@/lib/db-errors";
import { MARKS_BY } from "@/lib/exam-rules";
import {
  endOf,
  examDays,
  internalPartOf,
  paperClashes,
  paperError,
  paperId,
  paperMinutes,
  shortList,
  withInternalMarks,
  type BatchDays,
  type DraftPaper,
  type ExamDraft,
  type OtherPaper,
  type PlacedPaper,
} from "@/lib/exam-schedule-rules";
import { internalPartsOfPapers } from "@/lib/exam-rolls";
import { ExamError, getExamHeader, getExamPapers, type ExamHeader, type ExamPaper } from "@/lib/exams";
import { todayKolkataIso } from "@/lib/leave-rules";
import { utcNowSql } from "@/lib/notice-rules";
import { listSubjectBatches } from "@/lib/subjects";
import { addDaysIso, listIsoDatesBetween } from "@/lib/timetable-rules";

export const EXAMS_PENDING = "Exams need database change 68, which has not been run yet.";

export const BOARD_PENDING = "Totals with internal marks, exam roll numbers and the result date need database change 71, which has not been run yet.";

/** Whether change 68 is there: exams can't be made without it. */
export async function examsReady(): Promise<boolean> {
  try {
    await db.select({ marksBy: examOption.marksBy }).from(examOption).limit(1);
    await db.select({ typeId: examSchedule.examTypeId }).from(examSchedule).limit(1);
    return true;
  } catch (e) {
    if (isPendingMigration(e)) return false;
    throw e;
  }
}

export type ExamSubject = {
  offeringId: number;
  code: string;
  title: string;
  /** Teachers who will enter the marks. */
  teachers: number;
  /** Its parts in the Curriculum: full and pass marks by exam type, and together with the internal marks that belong to it. */
  parts: Array<{ examTypeId: number; max: number; pass: number; total: { internalTypeId: number; max: number; pass: number } | null }>;
};

/** A year of study of a batch, with its subjects. */
export type ExamTerm = {
  ayId: number;
  ayLabel: string;
  yearNo: number;
  current: boolean;
  subjects: ExamSubject[];
  /** Exam types that count in the year result through another exam already. */
  counted: Array<{ examTypeId: number; exam: string }>;
};

export type ExamBatch = { batchId: number; name: string; terms: ExamTerm[]; days: BatchDays };

/** Every type switched on in the Masters, and those an exam already has. */
export async function listExamTypes(also: readonly number[] = []) {
  return db
    .select({ examTypeId: examType.examTypeId, name: examType.name })
    .from(examType)
    .where(also.length ? or(eq(examType.isActive, 1), inArray(examType.examTypeId, [...also])) : eq(examType.isActive, 1))
    .orderBy(asc(examType.examTypeId));
}

async function listDuty(batchIds: readonly number[], from: string, to: string): Promise<Map<number, Record<string, number>>> {
  const out = new Map<number, Record<string, number>>();
  if (batchIds.length === 0) return out;
  const start = sql<string>`coalesce(${clinicalPosting.startDate}, ${clinicalRotation.startDate})`;
  const end = sql<string>`coalesce(${clinicalPosting.endDate}, ${clinicalRotation.endDate})`;
  const rows = await db
    .select({ batchId: enrollment.batchId, enrollmentId: clinicalPosting.enrollmentId, from: start, to: end })
    .from(clinicalPosting)
    .innerJoin(clinicalRotation, eq(clinicalPosting.rotationId, clinicalRotation.rotationId))
    .innerJoin(enrollment, eq(clinicalPosting.enrollmentId, enrollment.enrollmentId))
    .where(
      and(
        inArray(enrollment.batchId, [...batchIds]),
        eq(enrollment.status, "active"),
        eq(clinicalRotation.status, "active"),
        inArray(clinicalPosting.status, [...OCCUPYING_POSTING_STATUSES]),
        lte(start, to),
        gte(end, from),
      ),
    );
  const seen = new Set<string>();
  for (const x of rows) {
    const own = out.get(x.batchId) ?? {};
    for (const d of listIsoDatesBetween(x.from < from ? from : x.from, x.to > to ? to : x.to)) {
      const key = `${x.enrollmentId} ${d}`;
      if (seen.has(key)) continue;
      seen.add(key);
      own[d] = (own[d] ?? 0) + 1;
    }
    out.set(x.batchId, own);
  }
  return out;
}

/** Papers of the batches in other exams, drafts included: two exams are often prepared together. */
async function listOtherPapers(batchIds: readonly number[], notExam: number | null, exec: Tx | typeof db = db) {
  if (batchIds.length === 0) return [];
  const rows = await exec
    .select({
      batchId: exam.batchId,
      exam: exam.name,
      title: course.title,
      date: examSchedule.examDate,
      start: examSchedule.startTime,
      minutes: examSchedule.durationMin,
    })
    .from(examSchedule)
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(
      and(
        inArray(exam.batchId, [...batchIds]),
        ne(exam.status, "cancelled"),
        eq(examSchedule.isActive, 1),
        notExam ? ne(exam.examId, notExam) : undefined,
      ),
    );
  return rows.flatMap((x): Array<OtherPaper & { batchId: number }> => {
    const start = x.start?.slice(0, 5) ?? null;
    const end = endOf(start, x.minutes);
    return x.date && start && end ? [{ batchId: x.batchId, label: `${x.title}, ${x.exam}`, date: x.date, start, end }] : [];
  });
}

/** The batches an exam can be for, each with its years, subjects and the days that are taken. For one exam: only its own. */
export async function listExamBatches(only?: { examId: number; batchId: number; ayId: number; yearNo: number }): Promise<ExamBatch[]> {
  const years = await listYearSpans();
  const now = years.find((y) => y.isCurrent === 1) ?? years[0];
  if (!now) return [];
  const today = todayKolkataIso();
  const studying = await listSubjectBatches(now);
  const batches = only
    ? await db.select({ batchId: batch.batchId, name: batch.name }).from(batch).where(eq(batch.batchId, only.batchId))
    : await onlyOpen(
        await db
          .select({ batchId: batch.batchId, name: batch.name })
          .from(batch)
          .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
          .orderBy(asc(programme.name), asc(batch.startYear)),
      );
  const ids = batches.map((b) => b.batchId);
  if (ids.length === 0) return [];
  const until = addDaysIso(today, 400);
  const [offerings, off, duty, others, counting, active] = await Promise.all([
    db
      .select({
        offeringId: courseOffering.offeringId,
        batchId: courseOffering.batchId,
        ayId: courseOffering.ayId,
        ccId: courseOffering.ccId,
        yearNo: curriculumCourse.yearNo,
        code: course.code,
        title: course.title,
        coordinator: courseOffering.coordinatorStaffId,
      })
      .from(courseOffering)
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .where(
        and(
          inArray(courseOffering.batchId, ids),
          only
            ? and(
                eq(courseOffering.ayId, only.ayId),
                eq(curriculumCourse.yearNo, only.yearNo),
                // A subject switched off since keeps its paper.
                or(
                  eq(courseOffering.isActive, 1),
                  inArray(
                    courseOffering.offeringId,
                    db.select({ id: examSchedule.offeringId }).from(examSchedule).where(eq(examSchedule.examId, only.examId)),
                  ),
                ),
              )
            : eq(courseOffering.isActive, 1),
        ),
      )
      .orderBy(asc(curriculumCourse.sortOrder), asc(course.code)),
    listOffSpans(addDaysIso(today, -120), until),
    listDuty(ids, today, until),
    listOtherPapers(ids, only?.examId ?? null),
    db
      .selectDistinct({ batchId: exam.batchId, ayId: exam.ayId, yearNo: exam.yearNo, examTypeId: assessmentComponent.examTypeId, exam: exam.name })
      .from(examSchedule)
      .innerJoin(exam, eq(examSchedule.examId, exam.examId))
      .innerJoin(assessmentComponent, eq(examSchedule.componentId, assessmentComponent.componentId))
      .where(
        and(
          inArray(exam.batchId, ids),
          ne(exam.status, "cancelled"),
          ne(exam.kind, "supplementary"),
          eq(examSchedule.isActive, 1),
          only ? ne(exam.examId, only.examId) : undefined,
        ),
      ),
    db
      .select({ batchId: enrollment.batchId, n: sql<number>`count(*)` })
      .from(enrollment)
      .where(and(inArray(enrollment.batchId, ids), eq(enrollment.status, "active")))
      .groupBy(enrollment.batchId),
  ]);
  const ccIds = [...new Set(offerings.map((x) => x.ccId))];
  const offeringIds = offerings.map((x) => x.offeringId);
  const [parts, teachers] = await Promise.all([
    ccIds.length
      ? db
          .select({
            ccId: assessmentComponent.ccId,
            examTypeId: assessmentComponent.examTypeId,
            name: examType.name,
            max: assessmentComponent.maxMarks,
            pass: assessmentComponent.passMarks,
          })
          .from(assessmentComponent)
          .innerJoin(examType, eq(assessmentComponent.examTypeId, examType.examTypeId))
          .where(and(inArray(assessmentComponent.ccId, ccIds), eq(assessmentComponent.isActive, 1)))
          .orderBy(asc(assessmentComponent.sortOrder))
      : [],
    offeringIds.length
      ? db
          .selectDistinct({ offeringId: offeringFaculty.offeringId, staffId: offeringFaculty.staffId })
          .from(offeringFaculty)
          .innerJoin(staff, eq(offeringFaculty.staffId, staff.staffId))
          .where(and(inArray(offeringFaculty.offeringId, offeringIds), eq(offeringFaculty.isActive, 1), eq(staff.status, "active")))
      : [],
  ]);
  return batches.map((b) => {
    const own = offerings.filter((x) => x.batchId === b.batchId);
    const terms = new Map<string, ExamTerm>();
    const term = (ayId: number, yearNo: number) => {
      const key = `${ayId}:${yearNo}`;
      const known = terms.get(key);
      if (known) return known;
      const made: ExamTerm = {
        ayId,
        yearNo,
        ayLabel: years.find((y) => y.ayId === ayId)?.label ?? "",
        current: ayId === now.ayId,
        subjects: [],
        counted: counting.flatMap((x) =>
          x.batchId === b.batchId && x.ayId === ayId && x.yearNo === yearNo ? [{ examTypeId: x.examTypeId, exam: x.exam }] : [],
        ),
      };
      terms.set(key, made);
      return made;
    };
    const yearNow = studying.find((x) => x.batchId === b.batchId)?.yearNo;
    if (only) term(only.ayId, only.yearNo);
    else if (yearNow) term(now.ayId, yearNow);
    for (const x of own) {
      const ids = new Set(teachers.filter((t) => t.offeringId === x.offeringId).map((t) => t.staffId));
      if (x.coordinator) ids.add(x.coordinator);
      const mine = parts.filter((c) => c.ccId === x.ccId);
      term(x.ayId, x.yearNo).subjects.push({
        offeringId: x.offeringId,
        code: x.code,
        title: x.title,
        teachers: ids.size,
        parts: mine.map(({ examTypeId, max, pass }) => {
          const internal = internalPartOf(mine, examTypeId);
          return { examTypeId, max, pass, total: internal ? { internalTypeId: internal.examTypeId, ...withInternalMarks({ max, pass }, internal) } : null };
        }),
      });
    }
    const start = (t: ExamTerm) => years.find((y) => y.ayId === t.ayId)?.startDate ?? "";
    return {
      ...b,
      terms: [...terms.values()].sort((x, y) => Number(y.current) - Number(x.current) || start(y).localeCompare(start(x)) || y.yearNo - x.yearNo),
      days: {
        off: off
          .filter((x) => (x.batchIds === null || x.batchIds.includes(b.batchId)) && (!only || x.examId !== only.examId))
          .map(({ title, from, to }) => ({ title, from, to })),
        duty: duty.get(b.batchId) ?? {},
        students: Number(active.find((x) => x.batchId === b.batchId)?.n ?? 0),
        others: others.filter((x) => x.batchId === b.batchId).map(({ label, date, start, end }) => ({ label, date, start, end })),
      },
    };
  });
}

/** A saved paper as the schedule page shows it. */
export const toDraftPaper = (p: ExamPaper): DraftPaper => ({
  offeringId: p.offeringId,
  examTypeId: p.examTypeId ?? 0,
  date: p.examDate ?? "",
  start: p.startTime ?? "",
  end: endOf(p.startTime, p.durationMin),
  max: p.maxMarks ? String(p.maxMarks) : "",
  pass: p.maxMarks ? String(p.passMarks) : "",
});

export const paperLabel = (p: ExamPaper, papers: readonly ExamPaper[]) =>
  papers.some((x) => x.offeringId === p.offeringId && x.scheduleId !== p.scheduleId) ? `${p.courseTitle} (${p.componentLabel})` : p.courseTitle;

export const placed = (papers: readonly ExamPaper[]): PlacedPaper[] =>
  papers.map((p) => ({ key: String(p.scheduleId), label: paperLabel(p, papers), date: p.examDate, start: p.startTime, minutes: p.durationMin }));

export type SavedExam = { examId: number; before: PlacedPaper[]; published: boolean };

const CHANGED = "Somebody else changed this exam in the meantime. Reload the page and make your changes again.";

/** Saves the exam and all its papers together, or nothing. `publish` also refuses what is still empty. */
export async function saveExam(d: ExamDraft, p: { publish: boolean; userId: number }): Promise<SavedExam> {
  const name = d.name.trim().slice(0, 255);
  if (name.length < 3) throw new ExamError("Give the exam a name.");
  if (!MARKS_BY.includes(d.marksBy)) throw new ExamError("Choose who enters the marks.");
  if (d.papers.length === 0) throw new ExamError("Tick at least one subject.");
  if (new Set(d.papers.map(paperId)).size !== d.papers.length) throw new ExamError("A subject is there twice. Reload the page.");
  return withTransaction(async (tx) => {
    // One at a time for a batch, so two exams can't take the same hour together.
    const [b] = await tx.select({ programmeId: batch.programmeId }).from(batch).where(eq(batch.batchId, d.batchId)).limit(1).for("update");
    if (!b) throw new ExamError("Choose a batch.");
    const [cur] = d.examId ? await tx.select().from(exam).where(eq(exam.examId, d.examId)).limit(1).for("update") : [];
    if (d.examId && !cur) throw new ExamError("Exam not found.");
    if (cur) {
      if (cur.updatedAt !== d.was) throw new ExamError(CHANGED);
      if (cur.status === "published" || cur.status === "cancelled") throw new ExamError("This exam can't be changed any more.");
      if (cur.batchId !== d.batchId || cur.ayId !== d.ayId || cur.yearNo !== d.yearNo) throw new ExamError("The batch of an exam can't be changed.");
    } else {
      const closed = await closedBatchProblem(d.batchId, tx);
      if (closed) throw new ExamError(closed);
    }
    const kind = cur?.kind === "supplementary" ? "supplementary" : d.kind;
    const live = cur ? cur.status !== "draft" : false;

    const [subjects, types, others, saved] = await Promise.all([
      tx
        .select({ offeringId: courseOffering.offeringId, ccId: courseOffering.ccId, title: course.title, isActive: courseOffering.isActive })
        .from(courseOffering)
        .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
        .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
        .where(and(eq(courseOffering.batchId, d.batchId), eq(courseOffering.ayId, d.ayId), eq(curriculumCourse.yearNo, d.yearNo))),
      tx.select({ examTypeId: examType.examTypeId, name: examType.name, isActive: examType.isActive }).from(examType),
      listOtherPapers([d.batchId], d.examId, tx),
      cur ? tx.select().from(examSchedule).where(eq(examSchedule.examId, cur.examId)).for("update") : Promise.resolve([]),
    ]);
    const before = cur ? placed(await getExamPapers(cur.examId, { exec: tx })) : [];
    const kept = new Map(saved.map((x) => [paperId(x), x]));
    const parts = subjects.length
      ? await tx
          .select()
          .from(assessmentComponent)
          .where(and(inArray(assessmentComponent.ccId, subjects.map((x) => x.ccId)), eq(assessmentComponent.isActive, 1)))
          .orderBy(asc(assessmentComponent.sortOrder))
      : [];
    const several = new Set(d.papers.map((x) => x.examTypeId)).size > 1;
    const label = (x: DraftPaper) => {
      const title = subjects.find((k) => k.offeringId === x.offeringId)?.title ?? "A subject";
      return several ? `${title} (${types.find((t) => t.examTypeId === x.examTypeId)?.name ?? "type"})` : title;
    };

    const clashes = paperClashes(d.papers, others, label);
    const wrong = d.papers.flatMap((x) => {
      const why = paperError(x, p.publish || live) ?? clashes.get(paperId(x));
      return why ? [`${label(x)}: ${why.charAt(0).toLowerCase()}${why.slice(1)}`] : [];
    });
    if (wrong.length) throw new ExamError(`${shortList(wrong)}.`);

    const rows = d.papers.map((x) => {
      const subject = subjects.find((k) => k.offeringId === x.offeringId);
      const type = types.find((t) => t.examTypeId === x.examTypeId);
      const old = kept.get(paperId(x));
      if (!subject || !type || ((subject.isActive !== 1 || type.isActive !== 1) && !old)) {
        throw new ExamError("A subject or exam type is not there any more. Reload the page.");
      }
      if (kind === "supplementary" && !old) throw new ExamError("A supplementary exam has the papers of the original exam.");
      const mine = parts.flatMap((c) =>
        c.ccId === subject.ccId
          ? [{ componentId: c.componentId, examTypeId: c.examTypeId, name: types.find((t) => t.examTypeId === c.examTypeId)?.name ?? "", max: c.maxMarks, pass: c.passMarks }]
          : [],
      );
      const part = d.counts ? mine.find((c) => c.examTypeId === x.examTypeId && c.max > 0) : undefined;
      // One total with the internal marks, unless those are a paper of this exam themselves.
      const found = part && d.withInternal && d.marksBy === "office" ? internalPartOf(mine, x.examTypeId) : null;
      const internal = found && !d.papers.some((o) => o.examTypeId === found.examTypeId) ? found : null;
      const marks = part ? (internal ? withInternalMarks(part, internal) : part) : { max: Number(x.max || 0), pass: Number(x.pass || 0) };
      return {
        old,
        internalId: internal?.componentId ?? null,
        label: label(x),
        values: {
          offeringId: x.offeringId,
          examTypeId: x.examTypeId,
          // What counts in the year result has the marks of the Curriculum.
          componentId: kind === "supplementary" ? old!.componentId : (part?.componentId ?? null),
          maxMarks: kind === "supplementary" ? old!.maxMarks : marks.max,
          passMarks: kind === "supplementary" ? old!.passMarks : marks.pass,
          examDate: x.date || null,
          startTime: x.start ? `${x.start}:00` : null,
          durationMin: paperMinutes(x),
        },
      };
    });
    const wanted = new Set(d.papers.map(paperId));
    const removed = saved.filter((x) => x.isActive === 1 && !wanted.has(paperId(x)));
    if (kind === "supplementary" && removed.length) throw new ExamError("A supplementary exam has the papers of the original exam.");
    const touched = [...removed, ...rows.flatMap((x) => (x.old && (x.old.maxMarks !== x.values.maxMarks || x.old.passMarks !== x.values.passMarks) ? [x.old] : []))];
    if (touched.length) {
      const [has] = await tx
        .select({ title: course.title })
        .from(mark)
        .innerJoin(examSchedule, eq(mark.scheduleId, examSchedule.scheduleId))
        .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
        .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
        .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
        .where(
          and(
            inArray(mark.scheduleId, touched.map((x) => x.scheduleId)),
            or(sql`${mark.marksObtained} is not null`, eq(mark.isAbsent, 1)),
          ),
        )
        .limit(1);
      if (has) throw new ExamError(`${has.title} has marks already: it stays in the exam, with the same full and pass marks.`);
    }
    if (cur && !d.hallTicket) {
      const [given] = await tx.select({ id: hallTicket.ticketId }).from(hallTicket).where(eq(hallTicket.examId, cur.examId)).limit(1);
      if (given) throw new ExamError("Hall tickets were made for this exam already, so they stay.");
    }

    const now = utcNowSql();
    const head = {
      name,
      kind,
      examTypeId: cur && kind === "supplementary" ? cur.examTypeId : d.papers[0].examTypeId,
      ...examDays(rows.map((x) => x.values.examDate)),
      ...(p.publish && !live ? { status: "scheduled" } : {}),
    };
    let examId = cur?.examId ?? 0;
    if (cur) {
      // The time of the last change tells two people working on it apart, so it always moves on.
      const updatedAt = now > cur.updatedAt ? now : new Date(Date.parse(`${cur.updatedAt.replace(" ", "T")}Z`) + 1000).toISOString().slice(0, 19).replace("T", " ");
      await tx.update(exam).set({ ...head, updatedAt }).where(eq(exam.examId, examId));
    } else {
      const [res] = await tx.insert(exam).values({
        ...head,
        batchId: d.batchId,
        ayId: d.ayId,
        yearNo: d.yearNo,
        status: p.publish ? "scheduled" : "draft",
        createdAt: now,
        updatedAt: now,
        createdBy: p.userId,
      });
      examId = Number(res.insertId);
    }
    const option = { noClasses: d.noClasses && kind !== "supplementary" ? 1 : 0, hallTicket: d.hallTicket ? 1 : 0, marksBy: d.marksBy };
    await tx.insert(examOption).values({ examId, ...option }).onDuplicateKeyUpdate({ set: option });
    const totals = await internalPartsOfPapers(tx, saved.map((x) => x.scheduleId));
    for (const x of rows) {
      let scheduleId = x.old?.scheduleId ?? 0;
      if (x.old) await tx.update(examSchedule).set({ ...x.values, isActive: 1, updatedAt: now }).where(eq(examSchedule.scheduleId, scheduleId));
      else {
        const [res] = await tx.insert(examSchedule).values({ examId, ...x.values, createdAt: now, updatedAt: now, createdBy: p.userId });
        scheduleId = Number(res.insertId);
      }
      if (kind === "supplementary" || (totals.get(scheduleId)?.componentId ?? null) === x.internalId) continue;
      const internal = { componentId: x.internalId };
      try {
        await tx.insert(examPaperInternal).values({ scheduleId, ...internal }).onDuplicateKeyUpdate({ set: internal });
      } catch (e) {
        if (isPendingMigration(e)) throw new ExamError(BOARD_PENDING);
        throw e;
      }
    }
    if (removed.length) {
      await tx.update(examSchedule).set({ isActive: 0, updatedAt: now }).where(inArray(examSchedule.scheduleId, removed.map((x) => x.scheduleId)));
    }
    await recordAudit(
      {
        userId: p.userId,
        action: cur ? "exams.exam.update" : "exams.exam.create",
        entityName: "exam",
        entityId: examId,
        oldValue: cur
          ? { name: cur.name, kind: cur.kind, status: cur.status, papers: before.map((x) => `${x.label}: ${x.date ?? "no date"} ${x.start ?? ""} ${x.minutes} min`) }
          : null,
        newValue: {
          ...head,
          status: head.status ?? cur?.status ?? "draft",
          ...option,
          papers: rows.map((x) => `${x.label}: ${x.values.examDate ?? "no date"} ${x.values.startTime?.slice(0, 5) ?? ""} ${x.values.durationMin} min, ${x.values.maxMarks}/${x.values.passMarks}`),
        },
      },
      tx,
    );
    return { examId, before, published: p.publish && !live };
  });
}

/** Publishes a saved draft as it is. */
export async function publishSchedule(examId: number, userId: number): Promise<void> {
  const [e, papers] = await Promise.all([getExamHeader(examId), getExamPapers(examId)]);
  if (!e) throw new ExamError("Exam not found.");
  await saveExam(
    {
      examId,
      was: e.updatedAt,
      batchId: e.batchId,
      ayId: e.ayId,
      yearNo: e.yearNo ?? 0,
      name: e.name,
      kind: e.kind === "final" ? "final" : "internal",
      noClasses: e.noClasses,
      hallTicket: e.hallTickets,
      marksBy: e.marksBy,
      counts: papers.some((x) => x.componentId !== null),
      withInternal: papers.some((x) => x.internalPart !== null),
      papers: papers.map(toDraftPaper),
    },
    { publish: true, userId },
  );
}

/** Subjects of the year that have no paper in an exam, so none is left out unseen. */
export async function listSubjectsWithoutPaper(e: ExamHeader): Promise<string[]> {
  if (e.yearNo === null || e.kind === "supplementary") return [];
  const rows = await db
    .select({ title: course.title })
    .from(courseOffering)
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(
      and(
        eq(courseOffering.batchId, e.batchId),
        eq(courseOffering.ayId, e.ayId),
        eq(curriculumCourse.yearNo, e.yearNo),
        eq(courseOffering.isActive, 1),
        notInArray(
          courseOffering.offeringId,
          db.select({ id: examSchedule.offeringId }).from(examSchedule).where(and(eq(examSchedule.examId, e.examId), eq(examSchedule.isActive, 1))),
        ),
      ),
    )
    .orderBy(asc(curriculumCourse.sortOrder), asc(course.code));
  return rows.map((x) => x.title);
}
