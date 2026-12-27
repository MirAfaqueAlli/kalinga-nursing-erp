/**
 * The full-year sheet: a batch's students against theory and practical of every subject.
 * The numbers are those of Attendance Records (`getShortageList`). Rules: `attendance-year-rules.ts`.
 */
import { and, asc, eq, gt, inArray } from "drizzle-orm";

import { db } from "@/db";
import {
  academicYear,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  curriculumHours,
  enrollment,
  masterValue,
  programme,
  staff,
  student,
} from "@/db/schema";
import { getShortageList, listAttendanceFilterOptions } from "@/lib/attendance";
import { listNotTaken } from "@/lib/attendance-day";
import { firstWithStudents, listEarlierYears, RECORDS_PATH } from "@/lib/attendance-records";
import { yearCell, yearColumns, type Part } from "@/lib/attendance-year-rules";
import type { SessionUser } from "@/lib/auth";
import { titleYear } from "@/lib/batch-rules";
import { getReportScope } from "@/lib/low-attendance";
import { isOverallLow } from "@/lib/low-attendance-rules";

export const YEAR_PATH = `${RECORDS_PATH}/year`;

/** The sheet somebody asked for, as far as they may see it: their batches, and what is open. */
export async function openYear(session: SessionUser, sp: { batchId?: string | null; ayId?: string | null }) {
  const [options, scope] = await Promise.all([listAttendanceFilterOptions(), getReportScope(session)]);
  const batches = options.batches.filter((b) => scope.sees(b.batchId));
  const chosen = batches.find((b) => b.batchId === Number(sp.batchId));
  const first = chosen ? null : await firstWithStudents(batches.map((b) => b.batchId));
  const own = chosen ?? batches.find((b) => b.batchId === first) ?? batches[0] ?? null;
  if (!own) return { batches, open: null };

  const years = await listEarlierYears(own.batchId);
  const earlier = years.find((y) => y.ayId === Number(sp.ayId)) ?? null;
  const { config, students } = await getShortageList({
    batchId: own.batchId,
    ayId: earlier?.ayId,
    earlierYear: earlier !== null,
    includeAll: true,
    withParts: true,
  });
  const ids = students.map((x) => x.enrollmentId);
  const [people, [about]] = await Promise.all([
    ids.length > 0
      ? db
          .select({
            enrollmentId: enrollment.enrollmentId,
            ayId: enrollment.ayId,
            yearNo: enrollment.yearNo,
            regNo: student.councilEnrollmentNo,
            label: academicYear.label,
            isCurrent: academicYear.isCurrent,
          })
          .from(enrollment)
          .innerJoin(student, eq(enrollment.studentId, student.studentId))
          .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
          .where(inArray(enrollment.enrollmentId, ids))
          .orderBy(asc(academicYear.startDate))
      : [],
    db
      .select({ programme: programme.name, coordinator: staff.name })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .leftJoin(staff, eq(batch.coordinatorStaffId, staff.staffId))
      .where(eq(batch.batchId, own.batchId)),
  ]);
  // Between two years some may not be promoted yet: the subjects of every year someone is in.
  const ayIds = [...new Set(people.map((x) => x.ayId))];
  const isRunning = earlier === null && !own.passedOut && people.some((x) => x.isCurrent === 1);
  const [subjects, notTaken] = await Promise.all([
    listSubjects(own.batchId, ayIds, new Set(students.flatMap((x) => (x.parts ?? []).map((p) => p.offeringId)))),
    isRunning ? listNotTaken(undefined, undefined, own.batchId) : [],
  ]);

  const min = { theory: config.minTheoryPct, practical: config.minPracticalPct };
  const columns = yearColumns(
    subjects.map((x) => ({ ...x, open: notTaken.filter((n) => n.offeringId === x.offeringId).length })),
    students.map((x) => ({ parts: x.parts ?? [] })),
  );
  const person = new Map(people.map((x) => [x.enrollmentId, x]));
  return {
    batches,
    open: {
      batch: own,
      years,
      earlier,
      /** "2026-27" */
      yearLabel: people.at(-1)?.label ?? earlier?.label ?? "",
      isRunning,
      /** "BSc Nursing, 2nd Year" */
      courseTitle: [about.programme, titleYear(people.map((x) => x.yearNo))].filter(Boolean).join(", "),
      coordinator: about.coordinator,
      min,
      lowAfter: config.lowAfterClasses,
      columns,
      notTaken: { classes: notTaken.length, since: notTaken.at(-1)?.date ?? null },
      students: students
        .map((x) => ({
          enrollmentId: x.enrollmentId,
          name: x.studentName,
          rollNo: x.rollNo,
          admissionNo: x.admissionNo,
          regNo: person.get(x.enrollmentId)?.regNo?.trim() || null,
          cells: columns.map((c) => yearCell(x.parts ?? [], c, min, config.lowAfterClasses)),
          overall: x.overallPercentage,
          overallLow:
            x.classesHeld >= config.lowAfterClasses &&
            isOverallLow({ overall: x.overallPercentage, theory: x.theoryPercentage, practical: x.practicalPercentage }, min),
          lowSubjects: x.lowSubjects,
        }))
        .sort((a, b) => (a.rollNo ?? "").localeCompare(b.rollNo ?? "", undefined, { numeric: true }) || a.name.localeCompare(b.name)),
    },
  };
}

/** The batch's subjects of these years in the order of the syllabus; one switched off only if it had a class. */
async function listSubjects(batchId: number, ayIds: number[], withClass: ReadonlySet<number>) {
  if (ayIds.length === 0) return [];
  const rows = (
    await db
      .select({ offeringId: courseOffering.offeringId, ccId: courseOffering.ccId, isActive: courseOffering.isActive, title: course.title })
      .from(courseOffering)
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .where(and(eq(courseOffering.batchId, batchId), inArray(courseOffering.ayId, ayIds)))
      .orderBy(asc(curriculumCourse.semesterNo), asc(curriculumCourse.sortOrder), asc(course.title))
  ).filter((x) => x.isActive === 1 || withClass.has(x.offeringId));
  if (rows.length === 0) return [];
  // Clinical hours are done at the hospital and have no classes here.
  const hours = await db
    .select({ ccId: curriculumHours.ccId, code: masterValue.code })
    .from(curriculumHours)
    .innerJoin(masterValue, eq(curriculumHours.componentId, masterValue.valueId))
    .where(
      and(
        inArray(curriculumHours.ccId, rows.map((x) => x.ccId)),
        inArray(masterValue.code, ["theory", "practical"]),
        gt(curriculumHours.recommendedHours, 0),
      ),
    );
  return rows.map((x) => ({
    offeringId: x.offeringId,
    title: x.title,
    planned: hours.filter((h) => h.ccId === x.ccId).map((h) => h.code as Part),
  }));
}
