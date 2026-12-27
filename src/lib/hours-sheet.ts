/**
 * Hours pages: how each batch stands, one batch's sheet, one student, and typing in hours
 * from before the ERP. Every number comes from `loadHourTallies`. Rules: `hours-sheet-rules.ts`.
 */
import { and, asc, eq, inArray, ne } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import {
  academicYear,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  curriculumHours,
  enrollment,
  programme,
  staff,
  student,
} from "@/db/schema";
import { listAttendanceFilterOptions } from "@/lib/attendance";
import { listNotTaken, loadStudentPlace } from "@/lib/attendance-day";
import { firstWithStudents } from "@/lib/attendance-records";
import { findsStudent } from "@/lib/attendance-records-rules";
import type { SessionUser } from "@/lib/auth";
import { batchInScope, getBatchScope, notYourBatchMessage, type BatchScope } from "@/lib/batch-coordination";
import { ordinalYear, titleYear } from "@/lib/batch-rules";
import { closedBatchProblem, getBatchStates, reportStatuses, STUDIED } from "@/lib/batch-states";
import { HOURS_EDIT_DEPARTMENT } from "@/lib/department-scope";
import { listCountedSince, listMissedHours, listOldHoursEntered, loadHourTallies, OLD_HOURS_CHANGED, saveOldHours } from "@/lib/hours";
import {
  addHours,
  batchSubjects,
  countingRows,
  donePct,
  mainYear,
  readOldHours,
  round2,
  sheetParts,
  studentHours,
  sumByPart,
  sumOfBatch,
  yearPassedPct,
  type HourPart,
  type HourSubject,
  type HourTally,
  type Hours,
  type SheetStudent,
  type SubjectHours,
} from "@/lib/hours-sheet-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getReportScope } from "@/lib/low-attendance";
import { cellKey, type OldEntry, type OldStudent, type OldSubject } from "@/lib/old-hours-rules";
import { listOpenClasses } from "@/lib/student-attendance";
import { ATTENDANCE_EDIT_LOCKED } from "@/lib/teaching-access";

export const HOURS_PATH = "/hours";
export const BATCH_HOURS_PATH = "/hours/batch";
export const SUBJECT_HOURS_PATH = "/hours/batch/subjects";
export const OLD_HOURS_PATH = "/hours/old";
/** Who opens the Hours pages; a teacher then sees only the batches they teach or coordinate. */
export const HOURS_REPORT = "hours.record.view";

export const studentHoursPath = (studentId: number) => `/hours/students/${studentId}`;

type Actor = Pick<SessionUser, "userId" | "isSuper" | "permissions">;

/** "Whole course" in the year filter; else a year of study. */
export const WHOLE_COURSE = "course";

/** "1st Year" */
export const yearTitle = (n: number) => ordinalYear(n).replace("year", "Year");

// ---- Who may type in old hours -------------------------------------------------------

/**
 * The batches somebody may type in hours for: every batch for those who may correct any
 * attendance (Principal, Vice-Principal, admin), else the batches they coordinate or whose
 * department they head. Teaching a batch does not count.
 */
export function oldHoursScope(actor: Actor): Promise<BatchScope> {
  return getBatchScope(actor, { any: ATTENDANCE_EDIT_LOCKED, own: "hours.record.edit", department: HOURS_EDIT_DEPARTMENT });
}

// ---- Loading -------------------------------------------------------------------------

type Person = {
  enrollmentId: number;
  studentId: number;
  batchId: number;
  programmeId: number;
  yearNo: number;
  ayId: number;
  name: string;
  rollNo: string | null;
  admissionNo: string;
  regNo: string | null;
  yearLabel: string;
  isCurrent: number;
  startDate: string | null;
  endDate: string | null;
};

async function loadPeople(where: Parameters<typeof and>): Promise<Person[]> {
  return db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: enrollment.studentId,
      batchId: enrollment.batchId,
      programmeId: batch.programmeId,
      yearNo: enrollment.yearNo,
      ayId: enrollment.ayId,
      name: student.name,
      rollNo: enrollment.rollNo,
      admissionNo: student.admissionNo,
      regNo: student.councilEnrollmentNo,
      yearLabel: academicYear.label,
      isCurrent: academicYear.isCurrent,
      startDate: academicYear.startDate,
      endDate: academicYear.endDate,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(and(...where))
    .orderBy(asc(academicYear.startDate), asc(enrollment.enrollmentId));
}

/** The subjects of these programmes with the hours they need, in the order of the syllabus. */
async function listSubjects(programmeIds: number[], withHours: ReadonlySet<number>): Promise<Array<HourSubject & { programmeId: number }>> {
  if (programmeIds.length === 0) return [];
  const rows = (
    await db
      .select({
        ccId: curriculumCourse.ccId,
        programmeId: curriculumCourse.programmeId,
        yearNo: curriculumCourse.yearNo,
        isActive: curriculumCourse.isActive,
        title: course.title,
      })
      .from(curriculumCourse)
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .where(inArray(curriculumCourse.programmeId, programmeIds))
      .orderBy(asc(curriculumCourse.yearNo), asc(curriculumCourse.semesterNo), asc(curriculumCourse.sortOrder), asc(course.title))
  ).filter((x) => x.isActive === 1 || withHours.has(x.ccId));
  if (rows.length === 0) return [];
  const hours = await db
    .select({ ccId: curriculumHours.ccId, componentId: curriculumHours.componentId, hours: curriculumHours.recommendedHours })
    .from(curriculumHours)
    .where(inArray(curriculumHours.ccId, rows.map((x) => x.ccId)));
  return rows.map(({ isActive, ...x }) => ({
    ...x,
    // A subject taken out of the syllabus needs nothing any more; its hours stay seen.
    needed: isActive === 1 ? Object.fromEntries(hours.filter((h) => h.ccId === x.ccId).map((h) => [h.componentId, h.hours])) : {},
  }));
}

type Loaded = {
  parts: HourPart[];
  subjects: Array<HourSubject & { programmeId: number }>;
  /** Everything a student studied, in order. */
  studied: Map<number, Person[]>;
  tallies: Map<number, HourTally[]>;
};

async function loadHours(people: readonly Person[]): Promise<Loaded> {
  const studentIds = [...new Set(people.map((x) => x.studentId))];
  const all = studentIds.length > 0 ? await loadPeople([inArray(enrollment.studentId, studentIds), inArray(enrollment.status, [...STUDIED])]) : [];
  const { parts, tallies } = await loadHourTallies(all.map((x) => x.enrollmentId));
  const subjects = await listSubjects([...new Set(all.map((x) => x.programmeId))], new Set(tallies.map((x) => x.ccId)));
  const studied = new Map<number, Person[]>();
  const owner = new Map<number, number>();
  for (const x of all) {
    studied.set(x.studentId, [...(studied.get(x.studentId) ?? []), x]);
    owner.set(x.enrollmentId, x.studentId);
  }
  const byStudent = new Map<number, HourTally[]>();
  for (const x of tallies) {
    const id = owner.get(x.enrollmentId)!;
    const list = byStudent.get(id);
    if (list) list.push(x);
    else byStudent.set(id, [x]);
  }
  return { parts, subjects, studied, tallies: byStudent };
}

/** One student's hours: of the year they are listed for, or of the whole course. */
function hoursFor(data: Loaded, x: Person, year: number | typeof WHOLE_COURSE, ccId: number | null = null) {
  return studentHours({
    subjects: data.subjects.filter(
      (s) => s.programmeId === x.programmeId && (year === WHOLE_COURSE || s.yearNo === year) && (ccId === null || s.ccId === ccId),
    ),
    parts: data.parts,
    studied: data.studied.get(x.studentId) ?? [x],
    tallies: data.tallies.get(x.studentId) ?? [],
    lookingAt: x.enrollmentId,
  });
}

/** Every subject of the course with the hours of these students, for the docbook. */
export async function wholeCourseHours(studentIds: readonly number[]): Promise<Map<number, SubjectHours[]>> {
  const people = studentIds.length > 0 ? await loadPeople([inArray(enrollment.studentId, [...studentIds])]) : [];
  const last = new Map(people.map((x) => [x.studentId, x]));
  const data = await loadHours([...last.values()]);
  return new Map(
    [...last].map(([id, x]) => {
      // The latest year counts, as everywhere else.
      const now = data.studied.get(id)?.at(-1) ?? x;
      return [id, hoursFor(data, now, WHOLE_COURSE)];
    }),
  );
}

type NotMarked = {
  classes: number;
  /** The earliest day. */
  since: string;
  bySubject: Map<number, number>;
};

/** Classes that are over and not marked, by batch: their hours are missing everywhere. */
async function countNotMarked(batchId?: number): Promise<Map<number, NotMarked>> {
  const open = await listNotTaken(undefined, undefined, batchId);
  if (open.length === 0) return new Map();
  const rows = await db
    .select({ offeringId: courseOffering.offeringId, batchId: courseOffering.batchId, ccId: courseOffering.ccId })
    .from(courseOffering)
    .where(inArray(courseOffering.offeringId, [...new Set(open.map((x) => x.offeringId))]));
  const of = new Map(rows.map((x) => [x.offeringId, x]));
  const out = new Map<number, NotMarked>();
  // The latest day comes first, so the last one seen is the earliest.
  for (const x of open) {
    const { batchId: id, ccId } = of.get(x.offeringId)!;
    const own = out.get(id) ?? { classes: 0, since: x.date, bySubject: new Map() };
    own.classes += 1;
    own.since = x.date;
    own.bySubject.set(ccId, (own.bySubject.get(ccId) ?? 0) + 1);
    out.set(id, own);
  }
  return out;
}

// ---- Overview ------------------------------------------------------------------------

const average = (list: readonly Hours[]): Hours => {
  const sum = addHours(list);
  const of = (n: number) => round2(n / Math.max(1, list.length));
  return {
    needed: of(sum.needed),
    held: of(sum.held),
    attended: of(sum.attended),
    missed: of(sum.missed),
    before: of(sum.before),
    done: of(sum.done),
    extra: of(sum.extra),
    left: of(sum.left),
  };
};

/** Every running batch this person sees, with the hours of the year it studies in. */
export async function loadHoursOverview(session: Actor) {
  const [options, scope, states, may, programmes] = await Promise.all([
    listAttendanceFilterOptions(),
    getReportScope(session),
    getBatchStates(),
    oldHoursScope(session),
    db.select({ programmeId: programme.programmeId, name: programme.name }).from(programme).where(eq(programme.isActive, 1)).orderBy(asc(programme.name)),
  ]);
  const batches = options.batches.filter((b) => scope.sees(b.batchId) && !b.passedOut);
  const people =
    batches.length > 0 ? await loadPeople([inArray(enrollment.batchId, batches.map((b) => b.batchId)), eq(enrollment.status, "active")]) : [];
  const [data, notMarked] = await Promise.all([loadHours(people), countNotMarked()]);
  const today = todayKolkataIso();
  return {
    mayAdd: batches.some((b) => batchInScope(may, b.batchId)),
    /** Of all batches this person could see; somebody with only their own is not told about others. */
    withoutBatch: scope.batchIds === null ? programmes.filter((p) => !options.batches.some((b) => b.programmeId === p.programmeId && states.get(b.batchId)?.state !== "passed_out")).map((p) => p.name) : [],
    batches: batches.map((b) => {
      const own = people.filter((x) => x.batchId === b.batchId);
      const year = mainYear(own);
      const hours = own.map((x) => hoursFor(data, x, x.yearNo));
      const sums = hours.map((x) => sumByPart(x, data.parts));
      const held = sumOfBatch(batchSubjects(hours.filter((_, i) => own[i].yearNo === year), data.parts), data.parts);
      const total = average(sums.map((x) => x.total));
      return {
        batchId: b.batchId,
        name: b.name,
        yearTitle: titleYear(own.map((x) => x.yearNo)),
        students: own.length,
        parts: held.byPart,
        donePct: donePct(total),
        missed: sums.filter((x) => x.total.missed > 0).length,
        notMarked: notMarked.get(b.batchId) ?? null,
        yearPassed: own.length > 0 ? yearPassedPct(own[own.length - 1], today) : null,
      };
    }),
  };
}
export type BatchHoursCard = Awaited<ReturnType<typeof loadHoursOverview>>["batches"][number];

// ---- One batch -----------------------------------------------------------------------

export type SheetQuery = { batchId?: string | null; year?: string | null; ccId?: string | null };

/** The sheet somebody asked for, as far as they may see it. */
export async function openBatchHours(session: Actor, q: SheetQuery) {
  const [options, scope, may] = await Promise.all([listAttendanceFilterOptions(), getReportScope(session), oldHoursScope(session)]);
  const batches = options.batches.filter((b) => scope.sees(b.batchId));
  const chosen = batches.find((b) => b.batchId === Number(q.batchId));
  const first = chosen ? null : await firstWithStudents(batches.map((b) => b.batchId));
  const own = chosen ?? batches.find((b) => b.batchId === first) ?? batches[0] ?? null;
  if (!own) return { batches, open: null };

  const [[about], people] = await Promise.all([
    db
      .select({ programme: programme.name, coordinator: staff.name })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .leftJoin(staff, eq(batch.coordinatorStaffId, staff.staffId))
      .where(eq(batch.batchId, own.batchId)),
    loadPeople([eq(enrollment.batchId, own.batchId), inArray(enrollment.status, await reportStatuses({ batchId: own.batchId }))]),
  ]);
  const data = await loadHours(people);
  const now = mainYear(people);
  const yearNos = Array.from({ length: Math.max(1, ...people.map((x) => x.yearNo)) }, (_, i) => i + 1);
  const whole = q.year === WHOLE_COURSE;
  const yearNo = yearNos.find((n) => n === Number(q.year)) ?? now;
  // Somebody who repeats an earlier year has no hours in a later one; the page says so.
  const listed = whole ? people : people.filter((x) => x.yearNo >= yearNo);
  const behind = whole ? [] : people.filter((x) => x.yearNo < yearNo);

  const detail = listed.map((x) => hoursFor(data, x, whole ? WHOLE_COURSE : yearNo));
  const subjects = batchSubjects(detail, data.parts);
  const subject = subjects.find((s) => s.ccId === Number(q.ccId)) ?? null;
  const isOwn = (s: { ccId: number }) => !subject || s.ccId === subject.ccId;
  const batchSum = sumOfBatch(subjects.filter(isOwn), data.parts);

  const isRunning = !own.passedOut && (whole || yearNo === now) && people.some((x) => x.isCurrent === 1);
  const notMarked = isRunning ? ((await countNotMarked(own.batchId)).get(own.batchId) ?? null) : null;
  const labels = listed.flatMap((x) => (data.studied.get(x.studentId) ?? []).filter((y) => y.yearNo === yearNo).slice(-1).map((y) => y.yearLabel));
  // Only what holds for most of them: one who repeats studies the year later than the rest.
  const collegeYear = [...new Set(labels)].find((x) => labels.filter((y) => y === x).length * 2 > listed.length) ?? null;
  const year = listed.find((x) => x.yearNo === yearNo && x.isCurrent === 1) ?? null;

  const students: SheetStudent[] = listed.map((x, i) => ({
    studentId: x.studentId,
    yearNo: x.yearNo,
    name: x.name,
    rollNo: x.rollNo,
    admissionNo: x.admissionNo,
    regNo: x.regNo?.trim() || null,
    ...sumByPart(detail[i].filter(isOwn), data.parts),
  }));
  return {
    batches,
    open: {
      batch: own,
      yearNos,
      /** The year the batch studies in now, or studied in last. */
      now,
      yearNo,
      whole,
      /** "2nd Year, 2026-27" or "Whole course"; without the college year when that was before the ERP. */
      period: whole ? "Whole course" : [yearTitle(yearNo), collegeYear].filter(Boolean).join(", "),
      programme: about.programme,
      coordinator: about.coordinator,
      isRunning,
      yearPassed: !whole && isRunning && year ? yearPassedPct(year, todayKolkataIso()) : null,
      subjects,
      subject,
      batchSum,
      parts: sheetParts(students, data.parts, batchSum.byPart),
      students,
      behind: behind.length,
      notMarked,
      mayAdd: !own.passedOut && batchInScope(may, own.batchId),
    },
  };
}
export type OpenBatchHours = NonNullable<Awaited<ReturnType<typeof openBatchHours>>["open"]>;

/** Students of the batches this person sees, by name, admission or roll number. */
export async function findForHours(session: Actor, q: string) {
  const scope = await getReportScope(session);
  if (scope.batchIds?.length === 0) return [];
  const rows = await db
    .select({
      studentId: student.studentId,
      name: student.name,
      admissionNo: student.admissionNo,
      rollNo: enrollment.rollNo,
      regNo: student.councilEnrollmentNo,
      batchName: batch.name,
      batchId: batch.batchId,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .where(
      and(
        inArray(enrollment.status, ["active", "passed_out"]),
        ne(batch.isActive, 0),
        scope.batchIds ? inArray(enrollment.batchId, scope.batchIds) : undefined,
      ),
    )
    .orderBy(asc(student.name));
  const found = rows.filter((x) => findsStudent(q, { name: x.name, numbers: [x.rollNo, x.admissionNo, x.regNo] }));
  return [...new Map(found.map((x) => [x.studentId, x])).values()];
}

// ---- One student ---------------------------------------------------------------------

/**
 * One student's hours, of a year of study or the whole course; null when they may not be
 * seen. Without `session`: the student's own page.
 */
export async function loadOneStudentHours(session: Actor | null, studentId: number, year: string | null | undefined) {
  if (!Number.isInteger(studentId) || studentId <= 0) return null;
  const all = await loadPeople([eq(enrollment.studentId, studentId), inArray(enrollment.status, [...STUDIED])]);
  const now = all.at(-1);
  if (!now) return null;
  if (session) {
    const scope = await getReportScope(session);
    if (!all.some((x) => scope.sees(x.batchId))) return null;
  }
  const [data, items, place, [about]] = await Promise.all([
    loadHours([now]),
    listMissedHours(all.map((x) => x.enrollmentId)),
    loadStudentPlace(now.enrollmentId),
    db.select({ batchName: batch.name, programme: programme.name }).from(batch).innerJoin(programme, eq(batch.programmeId, programme.programmeId)).where(eq(batch.batchId, now.batchId)),
  ]);
  const yearNos = Array.from({ length: now.yearNo }, (_, i) => i + 1);
  const whole = year === WHOLE_COURSE;
  const yearNo = yearNos.find((n) => n === Number(year)) ?? now.yearNo;
  const own = [...all].reverse().find((x) => x.yearNo === yearNo) ?? null;
  const subjects = hoursFor(data, own ?? now, whole ? WHOLE_COURSE : yearNo);

  // Each subject's own attendance page shows the classes behind its hours.
  const offerings =
    own && !whole && subjects.length > 0
      ? await db
          .select({ offeringId: courseOffering.offeringId, ccId: courseOffering.ccId })
          .from(courseOffering)
          .where(
            and(
              eq(courseOffering.batchId, own.batchId),
              eq(courseOffering.ayId, own.ayId),
              inArray(courseOffering.ccId, subjects.map((s) => s.ccId)),
            ),
          )
      : [];
  // Classes nobody marked yet: only the running year has them.
  const notMarked = place && (whole || own === now) ? await listOpenClasses(place) : [];
  const missed = subjects.flatMap((x) =>
    countingRows(items.filter((y) => y.ccId === x.ccId), x.yearNo, data.studied.get(studentId) ?? [now], (own ?? now).enrollmentId).map((y) => ({
      ...y,
      title: x.title,
      yearNo: x.yearNo,
    })),
  );
  return {
    student: { ...now, ...about, regNo: now.regNo?.trim() || null },
    yearNos,
    whole,
    yearNo,
    /** "2026-27"; null: before the student was in the ERP. */
    yearLabel: own?.yearLabel ?? null,
    enrollmentId: own?.enrollmentId ?? null,
    parts: data.parts,
    subjects: subjects
      .filter((x) => x.parts.length > 0)
      .map((x) => {
        const own = offerings.filter((o) => o.ccId === x.ccId).map((o) => o.offeringId);
        return { ...x, offeringId: own[0] ?? null, notMarked: notMarked.filter((y) => own.includes(y.offeringId)).length };
      }),
    /** The classes and hospital days behind the missed hours, the latest first within a subject. */
    missed,
    notMarked: notMarked.length,
    yearPassed: !whole && own === now && now.isCurrent === 1 ? yearPassedPct(now, todayKolkataIso()) : null,
    /** Subjects the Curriculum has no hours for, and nothing was done in. */
    without: subjects.filter((x) => x.parts.length === 0).map((x) => x.title),
    sum: sumByPart(subjects, data.parts),
    /** Every year of the course, for "Whole course". */
    byYear: whole
      ? [...new Set(subjects.map((x) => x.yearNo))].map((n) => ({ yearNo: n, ...sumByPart(subjects.filter((x) => x.yearNo === n), data.parts) }))
      : [],
  };
}
export type OneStudentHours = NonNullable<Awaited<ReturnType<typeof loadOneStudentHours>>>;

// ---- Hours from before the ERP -------------------------------------------------------

/** Where a student's typed hours of a year of study are kept: in that year, or in the present one. */
const keptIn = (studied: readonly Person[], yearNo: number) =>
  [...studied].reverse().find((x) => x.yearNo === yearNo) ?? studied[studied.length - 1];

export type OldHoursQuery = { batchId?: string | null; year?: string | null; ccId?: string | null };

/**
 * The old hours of a batch in a year of study: its subjects and, for each student, what was
 * typed and what attendance counts. `subject`: the one asked for, null for the list of subjects.
 */
export async function openOldHours(session: Actor, q: OldHoursQuery) {
  const [options, may] = await Promise.all([listAttendanceFilterOptions(), oldHoursScope(session)]);
  const batches = options.batches.filter((b) => !b.passedOut && batchInScope(may, b.batchId));
  const chosen = batches.find((b) => b.batchId === Number(q.batchId));
  const first = chosen ? null : await firstWithStudents(batches.map((b) => b.batchId));
  const own = chosen ?? batches.find((b) => b.batchId === first) ?? batches[0] ?? null;
  if (!own) return { batches, open: null };

  const people = await loadPeople([eq(enrollment.batchId, own.batchId), eq(enrollment.status, "active")]);
  const data = await loadHours(people);
  const last = Math.max(1, ...people.map((x) => x.yearNo));
  const yearNos = Array.from({ length: last }, (_, i) => i + 1);
  const yearNo = yearNos.find((n) => n === Number(q.year)) ?? last;
  const listed = people.filter((x) => x.yearNo >= yearNo);
  const studiedBy = (x: Person) => data.studied.get(x.studentId) ?? [x];
  const [since, entered] = await Promise.all([
    listCountedSince(listed.flatMap((x) => studiedBy(x).map((y) => y.enrollmentId))),
    listOldHoursEntered(listed.map((x) => keptIn(studiedBy(x), yearNo).enrollmentId)),
  ]);
  const subjects: OldSubject[] = data.subjects
    .filter((s) => s.programmeId === own.programmeId && s.yearNo === yearNo && Object.values(s.needed).some((n) => n > 0))
    .map((s) => ({
      ccId: s.ccId,
      title: s.title,
      parts: data.parts
        .filter((x) => (s.needed[x.valueId] ?? 0) > 0)
        .sort((a, b) => a.sortOrder - b.sortOrder)
        .map((x) => ({
          componentId: x.valueId,
          label: x.label,
          needed: s.needed[x.valueId],
          since: since.find((y) => y.ccId === s.ccId && y.componentId === x.valueId)?.date ?? null,
        })),
    }));
  const students: OldStudent[] = listed
    .map((x) => {
      const kept = keptIn(studiedBy(x), yearNo);
      const cells: OldStudent["cells"] = {};
      for (const s of subjects) {
        const rows = countingRows((data.tallies.get(x.studentId) ?? []).filter((r) => r.ccId === s.ccId), yearNo, studiedBy(x));
        for (const p of s.parts) {
          const of = rows.filter((r) => r.componentId === p.componentId);
          if (of.length === 0) continue;
          const by = entered.find((r) => r.enrollmentId === kept.enrollmentId && r.ccId === s.ccId && r.componentId === p.componentId);
          cells[cellKey(s.ccId, p.componentId)] = {
            typed: round2(of.filter((r) => r.enrollmentId === kept.enrollmentId).reduce((n, r) => n + r.before, 0)),
            counted: round2(of.reduce((n, r) => n + r.attended, 0)),
            reason: by?.reason ?? null,
            by: by?.by ?? null,
            on: by?.on ?? null,
          };
        }
      }
      return { studentId: x.studentId, name: x.name, rollNo: x.rollNo, admissionNo: x.admissionNo, regNo: x.regNo, cells };
    })
    .sort((a, b) => (a.rollNo ?? a.admissionNo).localeCompare(b.rollNo ?? b.admissionNo, undefined, { numeric: true }) || a.name.localeCompare(b.name));
  return {
    batches,
    open: { batch: own, yearNos, yearNo, subjects, subject: subjects.find((s) => s.ccId === Number(q.ccId)) ?? null, students },
  };
}

export type OldHoursInput = { batchId: number; yearNo: number; reason: string; entries: OldEntry[] };

/** Saves the boxes that were changed; all of them, or none. */
export async function saveOldHoursOfBatch(session: Actor, p: OldHoursInput): Promise<{ ok: true; changed: number } | { ok: false; error: string }> {
  const may = await oldHoursScope(session);
  if (!batchInScope(may, p.batchId)) return { ok: false, error: notYourBatchMessage(may) };
  const closed = await closedBatchProblem(p.batchId);
  if (closed) return { ok: false, error: closed };
  if (p.reason.trim().length < 3) return { ok: false, error: "Write where these hours come from." };

  const { open } = await openOldHours(session, { batchId: String(p.batchId), year: String(p.yearNo), ccId: null });
  if (!open || open.batch.batchId !== p.batchId || open.yearNo !== p.yearNo) {
    return { ok: false, error: "The batch has changed. Open the page again." };
  }
  const people = await loadPeople([
    inArray(enrollment.studentId, open.students.map((x) => x.studentId)),
    inArray(enrollment.status, [...STUDIED]),
  ]);
  const entries: Array<{ enrollmentId: number; ccId: number; componentId: number; hours: number; was: number }> = [];
  for (const x of p.entries) {
    const who = open.students.find((s) => s.studentId === x.studentId);
    const part = open.subjects.find((s) => s.ccId === x.ccId)?.parts.find((s) => s.componentId === x.componentId);
    if (!who || !part) return { ok: false, error: "The list has changed. Open the page again." };
    const read = readOldHours(x.text, part.needed, part.label);
    if (!read.ok) return { ok: false, error: `${who.name}: ${read.error}` };
    const kept = keptIn(people.filter((s) => s.studentId === x.studentId), p.yearNo);
    entries.push({ enrollmentId: kept.enrollmentId, ccId: x.ccId, componentId: x.componentId, hours: read.hours, was: x.was });
  }
  try {
    const { changed } = await withTransaction((tx) => saveOldHours({ entries, reason: p.reason, actorUserId: session.userId }, tx));
    return { ok: true, changed };
  } catch (e) {
    if (e instanceof Error && e.message === OLD_HOURS_CHANGED) return { ok: false, error: e.message };
    console.error("old hours not saved", e);
    return { ok: false, error: "The hours could not be saved. Try again." };
  }
}
