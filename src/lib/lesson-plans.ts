/**
 * Lesson plans: the topics planned for each subject of a batch, the classes they
 * were taught in and the dates of the others. Rules: `lesson-plan-rules.ts`.
 */
import { and, asc, eq, inArray, ne, or } from "drizzle-orm";

import { db, type Tx } from "@/db";
import {
  academicYear,
  attendanceSession,
  batch,
  classLesson,
  course,
  courseOffering,
  curriculumCourse,
  lessonPlan,
  masterValue,
  programme,
  staff,
  substitution,
  syllabusUnit,
  timetableSlot,
} from "@/db/schema";
import { getSlotsForDates, listIsoDatesBetween } from "@/lib/academics";
import { listNotTaken } from "@/lib/attendance-day";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { nowIndia } from "@/lib/class-cover";
import { isTaken } from "@/lib/class-cover-rules";
import { isPendingMigration } from "@/lib/db-errors";
import {
  followPlan,
  lengthOf,
  oneSection,
  readKind,
  standing,
  usualMinutes,
  type Lesson,
  type PlanKind,
  type PlannedClass,
  type PlannedTopic,
  type PlanStanding,
  type PlanTopic,
  type TopicState,
} from "@/lib/lesson-plan-rules";
import { roleForClass } from "@/lib/subject-rules";
import { unitNames } from "@/lib/syllabus-units";
import { canManageOfferingTeaching } from "@/lib/teaching-access";
import { formatTimeShort } from "@/lib/timetable-rules";
import { getClassLengths } from "@/lib/timetable";

type Exec = typeof db | Tx;

export const PLANS_PATH = "/academics/lesson-plans";
export const planPath = (offeringId: number) => `${PLANS_PATH}/${offeringId}`;

/** The kind of topic a class of this type can teach; null for hospital duty and free periods. */
export const planKind = (code: string | null | undefined): PlanKind | null => {
  const part = roleForClass(code);
  return part === "theory" || part === "practical" ? part : null;
};

// ---- The topics ----------------------------------------------------------------------

export type PlanRow = PlanTopic & {
  offeringId: number;
  sortOrder: number;
  /** Has at least one of the optional details of a written lesson plan. */
  hasDetails: boolean;
};

/** The planned topics of these subjects in teaching order; null while migration 65 has not been run. */
export async function listPlanRows(offeringIds: readonly number[], q: Exec = db): Promise<Map<number, PlanRow[]> | null> {
  try {
    const rows = await q
      .select({
        planId: lessonPlan.planId,
        offeringId: lessonPlan.offeringId,
        unitId: lessonPlan.unitId,
        topic: lessonPlan.topic,
        unitTitle: syllabusUnit.title,
        kind: lessonPlan.kind,
        classes: lessonPlan.classes,
        sortOrder: lessonPlan.sortOrder,
        taughtBefore: lessonPlan.deliveredOn,
        objectives: lessonPlan.objectives,
        method: lessonPlan.method,
        aids: lessonPlan.aids,
        evaluation: lessonPlan.evaluation,
        books: lessonPlan.books,
      })
      .from(lessonPlan)
      .innerJoin(syllabusUnit, eq(lessonPlan.unitId, syllabusUnit.unitId))
      .where(and(inArray(lessonPlan.offeringId, offeringIds.length > 0 ? [...new Set(offeringIds)] : [0]), eq(lessonPlan.isActive, 1)))
      .orderBy(
        asc(syllabusUnit.sortOrder),
        asc(syllabusUnit.unitNo),
        asc(syllabusUnit.unitId),
        asc(lessonPlan.sortOrder),
        asc(lessonPlan.planId),
      );
    const out = new Map<number, PlanRow[]>();
    for (const { objectives, method, aids, evaluation, books, unitTitle, ...x } of rows) {
      const own: PlanRow = {
        ...x,
        topic: x.topic ?? unitTitle,
        kind: readKind(x.kind),
        hasDetails: [objectives, method, aids, evaluation, books].some(Boolean),
      };
      out.set(x.offeringId, [...(out.get(x.offeringId) ?? []), own]);
    }
    return out;
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

// ---- The classes ---------------------------------------------------------------------

type Held = {
  sessionId: number;
  slotId: number | null;
  offeringId: number;
  sectionId: number | null;
  date: string;
  startTime: string | null;
  hours: number;
  kind: PlanKind | null;
  teacher: string | null;
};

/** Classes with attendance, with who took them: the substitute, else the class's own teacher, else who marked it. */
async function listHeld(offeringIds: readonly number[]): Promise<Held[]> {
  if (offeringIds.length === 0) return [];
  const rows = await db
    .select({
      sessionId: attendanceSession.sessionId,
      slotId: attendanceSession.slotId,
      offeringId: attendanceSession.offeringId,
      sectionId: attendanceSession.sectionId,
      date: attendanceSession.sessionDate,
      startTime: attendanceSession.startTime,
      hours: attendanceSession.durationHours,
      type: attendanceSession.sessionType,
      typeCode: masterValue.code,
      takenBy: attendanceSession.takenBy,
      ownStaffId: timetableSlot.staffId,
      coverStatus: substitution.status,
      coverStaffId: substitution.substituteStaffId,
    })
    .from(attendanceSession)
    .leftJoin(masterValue, eq(attendanceSession.sessionTypeId, masterValue.valueId))
    .leftJoin(timetableSlot, eq(attendanceSession.slotId, timetableSlot.slotId))
    .leftJoin(
      substitution,
      and(eq(substitution.slotId, attendanceSession.slotId), eq(substitution.subDate, attendanceSession.sessionDate)),
    )
    .where(and(inArray(attendanceSession.offeringId, [...offeringIds]), eq(attendanceSession.isActive, 1)));
  const whoTook = (x: (typeof rows)[number]) => (isTaken(x.coverStatus) ? x.coverStaffId : null) ?? x.ownStaffId ?? x.takenBy;
  const ids = [...new Set(rows.flatMap((x) => whoTook(x) ?? []))];
  const people = ids.length > 0 ? await db.select({ id: staff.staffId, name: staff.name }).from(staff).where(inArray(staff.staffId, ids)) : [];
  const name = new Map(people.map((x) => [x.id, x.name]));
  return rows.map((x) => ({
    sessionId: x.sessionId,
    slotId: x.slotId,
    offeringId: x.offeringId,
    sectionId: x.sectionId,
    date: x.date,
    startTime: x.startTime,
    hours: Number(x.hours) || 0,
    kind: planKind(x.typeCode ?? x.type ?? "theory"),
    teacher: name.get(whoTook(x) ?? 0) ?? null,
  }));
}

const toLesson = (planId: number, x: Held): Lesson => ({
  planId,
  sessionId: x.sessionId,
  date: x.date,
  startTime: x.startTime,
  sectionId: x.sectionId,
  teacher: x.teacher,
});

/** Which planned topics were taught in which class. */
async function listLinks(planIds: readonly number[], q: Exec = db): Promise<Array<{ planId: number; sessionId: number }>> {
  if (planIds.length === 0) return [];
  return q
    .select({ planId: classLesson.planId, sessionId: classLesson.sessionId })
    .from(classLesson)
    .innerJoin(attendanceSession, eq(classLesson.sessionId, attendanceSession.sessionId))
    .where(and(inArray(classLesson.planId, [...planIds]), eq(attendanceSession.isActive, 1)));
}

type Comes = PlannedClass & { offeringId: number };

/** Classes still to come in the year; today's while they are not over and have no attendance. */
async function listComing(p: {
  ay: { ayId: number; startDate: string | null; endDate: string | null };
  offeringIds: ReadonlySet<number>;
  batchId?: number;
  held: readonly Held[];
  now: { date: string; time: string };
}): Promise<Comes[]> {
  const { startDate, endDate } = p.ay;
  if (!startDate || !endDate || endDate < p.now.date) return [];
  const from = startDate > p.now.date ? startDate : p.now.date;
  const days = await getSlotsForDates({ ayId: p.ay.ayId, batchId: p.batchId }, listIsoDatesBetween(from, endDate));
  const done = new Set(p.held.map((x) => `${x.slotId} ${x.date}`));
  return days.flatMap((d) =>
    d.slots.flatMap((x): Comes[] => {
      const kind = planKind(x.slotType);
      if (!kind || x.isNotHeld || !p.offeringIds.has(x.offeringId) || done.has(`${x.slotId} ${d.date}`)) return [];
      if (d.date === p.now.date && formatTimeShort(x.endTime) <= p.now.time) return [];
      return [{ offeringId: x.offeringId, date: d.date, startTime: x.startTime, endTime: x.endTime, kind, sectionId: x.sectionId }];
    }),
  );
}

// ---- A subject's plan ----------------------------------------------------------------

export type SubjectPlan = {
  topics: Array<TopicState & Pick<PlanRow, "hasDetails" | "sortOrder">>;
  standing: PlanStanding;
  /** Classes over and to come, of one section. */
  past: Record<PlanKind, number>;
  coming: Record<PlanKind, number>;
  /** Classes that are over and have no attendance, so nobody knows what was taught in them. */
  withoutAttendance: number;
  /** Classes with attendance in which no topic of the plan was taught. */
  outsidePlan: number;
  /** Theory and practical hours held so far. */
  hoursHeld: number;
};

const perKind = (list: ReadonlyArray<{ kind: PlanKind; sectionId: number | null }>): Record<PlanKind, number> => {
  const own = oneSection(list);
  return { theory: own.filter((x) => x.kind === "theory").length, practical: own.filter((x) => x.kind === "practical").length };
};

/** How the plans of these subjects of one academic year stand; `ready` is false while migration 65 has not been run. */
export async function loadPlans(p: {
  ay: { ayId: number; startDate: string | null; endDate: string | null };
  offeringIds: readonly number[];
  batchId?: number;
}): Promise<{ plans: Map<number, SubjectPlan>; ready: boolean }> {
  const now = nowIndia();
  const ids = new Set(p.offeringIds);
  const [rows, held, notTaken] = await Promise.all([
    listPlanRows(p.offeringIds),
    listHeld(p.offeringIds),
    listNotTaken(now, (x) => ids.has(x.offeringId), p.batchId),
  ]);
  const slotIds = [...new Set(notTaken.map((x) => x.slotId))];
  const [coming, links, slots] = await Promise.all([
    listComing({ ay: p.ay, offeringIds: ids, batchId: p.batchId, held, now }),
    listLinks([...(rows?.values() ?? [])].flat().map((x) => x.planId)),
    slotIds.length > 0
      ? db
          .select({ slotId: timetableSlot.slotId, type: timetableSlot.slotType, code: masterValue.code })
          .from(timetableSlot)
          .leftJoin(masterValue, eq(timetableSlot.slotTypeId, masterValue.valueId))
          .where(inArray(timetableSlot.slotId, slotIds))
      : [],
  ]);
  const kindOfSlot = new Map(slots.map((x) => [x.slotId, planKind(x.code ?? x.type)]));
  const session = new Map(held.map((x) => [x.sessionId, x]));
  const isOver = !!p.ay.endDate && p.ay.endDate < now.date;

  const plans = new Map<number, SubjectPlan>();
  for (const offeringId of ids) {
    const topics = rows?.get(offeringId) ?? [];
    const mine = new Set(topics.map((x) => x.planId));
    const lessons = links.flatMap((x): Lesson[] => {
      const s = mine.has(x.planId) ? session.get(x.sessionId) : undefined;
      return s ? [toLesson(x.planId, s)] : [];
    });
    const toCome = coming.filter((x) => x.offeringId === offeringId);
    const open = notTaken.flatMap((x) => {
      const kind = x.offeringId === offeringId ? kindOfSlot.get(x.slotId) : null;
      return kind ? [{ kind, sectionId: x.sectionId }] : [];
    });
    const own = held.flatMap((x) => (x.offeringId === offeringId && x.kind ? [{ ...x, kind: x.kind }] : []));
    const past = perKind([...own, ...open]);
    const states = followPlan(topics, lessons, toCome);
    const extra = new Map(topics.map((x) => [x.planId, x]));
    const comingN = perKind(toCome);
    plans.set(offeringId, {
      topics: states.map((x) => ({ ...x, hasDetails: extra.get(x.planId)!.hasDetails, sortOrder: extra.get(x.planId)!.sortOrder })),
      standing: standing({ states, past, coming: comingN, isOver }),
      past,
      coming: comingN,
      withoutAttendance: open.length,
      outsidePlan: own.filter((x) => !lessons.some((l) => l.sessionId === x.sessionId)).length,
      hoursHeld: Math.round(oneSection(own).reduce((n, x) => n + x.hours, 0) * 10) / 10,
    });
  }
  return { plans, ready: rows !== null };
}

// ---- One subject ---------------------------------------------------------------------

/** A subject of a batch as the pages of its plan need it. */
export async function findPlanSubject(offeringId: number, q: Exec = db) {
  if (!Number.isInteger(offeringId) || offeringId <= 0) return null;
  const [row] = await q
    .select({
      offeringId: courseOffering.offeringId,
      isActive: courseOffering.isActive,
      batchId: courseOffering.batchId,
      batchName: batch.name,
      programmeId: batch.programmeId,
      programmeName: programme.name,
      ccId: courseOffering.ccId,
      courseId: curriculumCourse.courseId,
      yearNo: curriculumCourse.yearNo,
      code: course.code,
      title: course.title,
      ayId: courseOffering.ayId,
      ayLabel: academicYear.label,
      startDate: academicYear.startDate,
      endDate: academicYear.endDate,
    })
    .from(courseOffering)
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .where(eq(courseOffering.offeringId, offeringId))
    .limit(1);
  return row ? { ...row, isActive: row.isActive === 1 } : null;
}
export type PlanSubject = NonNullable<Awaited<ReturnType<typeof findPlanSubject>>>;

/** Whether someone may change the plan of a subject: its teachers, and who manages all teaching. */
export async function mayPlan(session: SessionUser, x: PlanSubject): Promise<boolean> {
  if (!x.isActive || (x.endDate && x.endDate < nowIndia().date) || !hasPermission(session, "assignments.lesson.edit")) return false;
  return canManageOfferingTeaching(session, x.offeringId);
}

/** Units the batch has in the plan of the same subject in another year of study, with that year. */
export async function listUnitsOfOtherYears(x: PlanSubject, q: Exec = db): Promise<Map<number, number>> {
  const rows = await q
    .selectDistinct({ unitId: lessonPlan.unitId, yearNo: curriculumCourse.yearNo })
    .from(lessonPlan)
    .innerJoin(courseOffering, eq(lessonPlan.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .where(
      and(
        eq(lessonPlan.isActive, 1),
        eq(courseOffering.batchId, x.batchId),
        eq(curriculumCourse.courseId, x.courseId),
        ne(courseOffering.offeringId, x.offeringId),
      ),
    );
  return new Map(rows.map((r) => [r.unitId, r.yearNo]));
}

/** The years of study in which a course of studies has this subject. */
export async function listYearsOfSubject(x: PlanSubject): Promise<number[]> {
  const rows = await db
    .selectDistinct({ yearNo: curriculumCourse.yearNo })
    .from(curriculumCourse)
    .where(
      and(
        eq(curriculumCourse.courseId, x.courseId),
        eq(curriculumCourse.programmeId, x.programmeId),
        or(eq(curriculumCourse.isActive, 1), eq(curriculumCourse.ccId, x.ccId)),
      ),
    )
    .orderBy(asc(curriculumCourse.yearNo));
  return rows.map((r) => r.yearNo);
}

/** Plans of the same subject made for other batches, the latest first, to copy from. */
export async function listPlansToCopy(x: PlanSubject): Promise<Array<{ offeringId: number; label: string; topics: number }>> {
  const others = await db
    .select({ offeringId: courseOffering.offeringId, batchName: batch.name, ayLabel: academicYear.label, startDate: academicYear.startDate })
    .from(courseOffering)
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .where(and(eq(curriculumCourse.courseId, x.courseId), ne(courseOffering.batchId, x.batchId)));
  const rows = await listPlanRows(others.map((o) => o.offeringId));
  return others
    .sort((a, b) => (b.startDate ?? "").localeCompare(a.startDate ?? ""))
    .flatMap((o) => {
      const topics = rows?.get(o.offeringId)?.length ?? 0;
      return topics > 0 ? [{ offeringId: o.offeringId, label: `${o.batchName}, ${o.ayLabel}`, topics }] : [];
    });
}

/** How long a class of the subject is: as on its timetable, else as entered for the course, else an hour. */
export async function classMinutes(x: PlanSubject): Promise<Record<PlanKind, number>> {
  const [slots, lengths] = await Promise.all([
    db
      .select({ startTime: timetableSlot.startTime, endTime: timetableSlot.endTime, type: timetableSlot.slotType, code: masterValue.code })
      .from(timetableSlot)
      .leftJoin(masterValue, eq(timetableSlot.slotTypeId, masterValue.valueId))
      .where(and(eq(timetableSlot.offeringId, x.offeringId), eq(timetableSlot.isActive, 1))),
    getClassLengths(x.programmeId),
  ]);
  const own = slots.flatMap((s) => {
    const kind = planKind(s.code ?? s.type);
    return kind && lengthOf(s) > 0 ? [{ kind, startTime: s.startTime, endTime: s.endTime }] : [];
  });
  const usual = usualMinutes(own);
  const entered = (kind: PlanKind) => Object.entries(lengths).find(([code]) => planKind(code) === kind)?.[1];
  const minutes = (kind: PlanKind) => (own.some((s) => s.kind === kind) ? usual[kind] : (entered(kind) ?? 60));
  return { theory: minutes("theory"), practical: minutes("practical") };
}

/** Topics that were taught in a class with attendance; these cannot be taken out of a plan. */
export async function listTaughtInClass(planIds: readonly number[], q: Exec = db): Promise<Set<number>> {
  return new Set((await listLinks(planIds, q)).map((x) => x.planId));
}

// ---- Taking attendance ---------------------------------------------------------------

/** The plans of these subjects as choices for what a class taught; none without a plan or before migration 65. */
export async function listPlannedTopics(offeringIds: readonly number[]): Promise<Map<number, PlannedTopic[]>> {
  const out = new Map<number, PlannedTopic[]>();
  const all = offeringIds.length > 0 ? await listPlanRows(offeringIds) : null;
  if (!all || all.size === 0) return out;
  const topics = [...all.values()].flat();
  const [held, links, units] = await Promise.all([
    listHeld([...all.keys()]),
    listLinks(topics.map((x) => x.planId)),
    unitNames(topics.map((x) => x.unitId)),
  ]);
  const session = new Map(held.map((x) => [x.sessionId, x]));
  const lessons = links.flatMap((x): Lesson[] => {
    const s = session.get(x.sessionId);
    return s ? [toLesson(x.planId, s)] : [];
  });
  for (const [offeringId, rows] of all) {
    const own = new Set(rows.map((x) => x.planId));
    const states = followPlan(rows, lessons.filter((x) => own.has(x.planId)), []);
    out.set(
      offeringId,
      states.map((x) => ({
        planId: x.planId,
        topic: x.topic,
        kind: x.kind,
        unit: units.get(x.unitId)!,
        classes: x.classes,
        had: x.had,
        taught: x.taught,
      })),
    );
  }
  return out;
}
