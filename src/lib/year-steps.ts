/** What every step of getting an academic year ready stands on. */
import { and, count, eq, isNotNull, notExists, sql } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import { academicYear, batch, courseOffering, designation, enrollment, feeStructure, leaveEntitlement, programme, staff } from "@/db/schema";
import { batchStanding, needsClasses } from "@/lib/academics-overview-rules";
import { previousYear, type YearFacts, type YearSpan } from "@/lib/academic-year-rules";
import { isFeeSet } from "@/lib/fee-set";
import { getMaster } from "@/lib/masters";
import { getSetting, setSettingIn } from "@/lib/settings";
import { listCurriculumSubjects, listHours, listSubjectBatches, listSubjects } from "@/lib/subjects";
import { listTimetable } from "@/lib/timetable";
import { canSkip, type StepFacts, type StepId } from "@/lib/year-steps-rules";

const NOT_NEEDED = "academic_year.not_needed.";
/** Chosen on the Academic Years page itself, so not shown under Settings. */
export const isYearStepSetting = (key: string) => key.startsWith(NOT_NEEDED);

async function readNotNeeded(ayId: number): Promise<string[]> {
  const raw = await getSetting<unknown>(`${NOT_NEEDED}${ayId}`, []);
  return Array.isArray(raw) ? raw.filter((x): x is string => typeof x === "string" && canSkip(x)) : [];
}

export async function saveNotNeeded(p: { ayId: number; step: StepId; notNeeded: boolean; userId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    // One at a time, so two steps put aside at once are both kept.
    await tx.select({ id: academicYear.ayId }).from(academicYear).where(eq(academicYear.ayId, p.ayId)).for("update");
    const now = await readNotNeeded(p.ayId);
    if (now.includes(p.step) === p.notNeeded) return;
    await setSettingIn(tx, {
      key: `${NOT_NEEDED}${p.ayId}`,
      value: p.notNeeded ? [...now, p.step] : now.filter((x) => x !== p.step),
      description: "Steps of getting an academic year ready that the college doesn't need",
      module: "core",
      actorUserId: p.userId,
    });
  });
}

export async function loadStepFacts(year: YearSpan, years: readonly YearSpan[], facts: ReadonlyMap<number, YearFacts>, today: string): Promise<StepFacts> {
  const { ayId } = year;
  const prev = previousYear(years, ayId);
  const [programmes, allBatches, starting, students, fees, studentRules, staffWithoutRules, toPromote, there, master, timetable, notNeeded] = await Promise.all([
    db.select({ programmeId: programme.programmeId, name: programme.name, isActive: programme.isActive }).from(programme).orderBy(programme.name),
    listSubjectBatches(year),
    db.select({ programmeId: batch.programmeId, startYear: batch.startYear }).from(batch).where(eq(batch.isActive, 1)),
    db
      .selectDistinct({ programmeId: batch.programmeId, yearNo: enrollment.yearNo })
      .from(enrollment)
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .where(and(eq(enrollment.ayId, ayId), eq(enrollment.status, "active"))),
    db
      .selectDistinct({ programmeId: feeStructure.programmeId, yearNo: feeStructure.yearNo })
      .from(feeStructure)
      .where(and(eq(feeStructure.ayId, ayId), isFeeSet())),
    db
      .selectDistinct({ programmeId: leaveEntitlement.programmeId, yearNo: leaveEntitlement.yearNo })
      .from(leaveEntitlement)
      .where(
        and(eq(leaveEntitlement.ayId, ayId), eq(leaveEntitlement.isActive, 1), isNotNull(leaveEntitlement.programmeId), isNotNull(leaveEntitlement.yearNo)),
      ),
    db
      .selectDistinct({ title: designation.title })
      .from(staff)
      .innerJoin(designation, eq(staff.designationId, designation.designationId))
      .where(
        and(
          eq(staff.status, "active"),
          notExists(
            db
              .select({ x: sql`1` })
              .from(leaveEntitlement)
              .where(and(eq(leaveEntitlement.designationId, designation.designationId), eq(leaveEntitlement.ayId, ayId), eq(leaveEntitlement.isActive, 1))),
          ),
        ),
      )
      .orderBy(designation.title),
    prev
      ? db
          .select({ batchId: batch.batchId, name: batch.name, students: count() })
          .from(enrollment)
          .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
          .where(and(eq(enrollment.ayId, prev.ayId), eq(enrollment.status, "active")))
          .groupBy(batch.batchId, batch.name)
          .orderBy(batch.name)
      : Promise.resolve([]),
    db.select({ batchId: courseOffering.batchId, ccId: courseOffering.ccId }).from(courseOffering).where(eq(courseOffering.ayId, ayId)),
    getMaster("offering_faculty_role"),
    listTimetable(ayId),
    readNotNeeded(ayId),
  ]);

  const batches = allBatches.flatMap((b) => (b.isActive && b.yearNo !== null ? [{ ...b, yearNo: b.yearNo }] : []));
  const [subjects, curriculum] = await Promise.all([
    listSubjects({ ayId, batchIds: batches.map((b) => b.batchId), today }),
    listCurriculumSubjects(batches.map((b) => b.programmeId)),
  ]);
  // Subjects & Teachers takes these over from the Curriculum when it is opened next.
  const has = new Set(there.map((x) => `${x.batchId}:${x.ccId}`));
  const toCome = (b: (typeof batches)[number]) =>
    curriculum.filter((x) => x.programmeId === b.programmeId && x.yearNo === b.yearNo && !has.has(`${b.batchId}:${x.ccId}`)).map((x) => x.ccId);
  const hours = await listHours(batches.flatMap(toCome));

  const nameOf = (id: number) => programmes.find((p) => p.programmeId === id)?.name ?? "";
  const classes = timetable.map((x) => ({ ...x, kind: x.typeCode ?? x.slotType }));
  const parts = master.map((m) => m.code);
  const startYear = Number(year.startDate?.slice(0, 4));
  const before = prev ? facts.get(prev.ayId) : undefined;
  return {
    courses: programmes.filter((p) => p.isActive === 1),
    batches: batches.map((b) => {
      const now = batchStanding({ batchId: b.batchId, subjects, classes, parts, year, today });
      const more = toCome(b);
      const needClasses = more.filter((ccId) => needsClasses(hours.get(ccId) ?? new Map())).length;
      return {
        batchId: b.batchId,
        programmeId: b.programmeId,
        yearNo: b.yearNo,
        course: nameOf(b.programmeId),
        subjects: now.subjects + more.length,
        teachersMissing: now.teachersMissing + more.length,
        noTimetable: now.noTimetable || (now.weekly === 0 && now.withoutClasses === 0 && now.subjects === 0 && needClasses > 0),
        withoutClasses: now.withoutClasses + needClasses,
        withoutTeacher: now.withoutTeacher,
      };
    }),
    studying: students.map((x) => ({ ...x, course: nameOf(x.programmeId) })),
    newBatches: [...new Set(starting.filter((b) => Number(b.startYear) === startYear).map((b) => b.programmeId))],
    fees,
    staffRules: facts.get(ayId)?.staffLeaveRules ?? 0,
    staffWithoutRules: staffWithoutRules.map((x) => x.title),
    studentRules: studentRules.map((x) => ({ programmeId: x.programmeId!, yearNo: x.yearNo! })),
    holidays: facts.get(ayId)?.holidays ?? 0,
    previous: prev ? { ayId: prev.ayId, label: prev.label, leaveRules: before ? before.staffLeaveRules + before.studentLeaveRules : 0 } : null,
    toPromote,
    notNeeded,
  };
}
