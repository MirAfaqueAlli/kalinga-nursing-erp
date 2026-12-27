import { and, asc, desc, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import {
  assessmentComponent,
  course,
  curriculumCourse,
  curriculumHours,
  department,
  divisionRule,
  examType,
  gradeScale,
  institution,
  masterValue,
  programme,
  syllabusUnit,
} from "@/db/schema";
import {
  buildProgrammeCurriculumSummary,
  enrichCurriculumCourseRow,
  resolveDivisionRule,
  resolveGradeBand,
  sortDivisionRules,
  validateDivisionRules,
  validateGradeScale,
  type AssessmentComponentDTO,
  type CurriculumCourseRowDTO,
  type HourComponentDTO,
  type ProgrammeCurriculumSummaryDTO,
} from "@/lib/curriculum-calc";
import { getMaster } from "@/lib/masters";
import { listSyllabusUnits, type Unit } from "@/lib/syllabus-units";

export * from "@/lib/curriculum-calc";

export type CourseListItem = {
  courseId: number;
  code: string;
  title: string;
  courseTypeId: number | null;
  courseTypeLabel: string | null;
  courseTypeCode: string | null;
  legacyCourseType: string | null;
  credits: number | null;
  isActive: boolean;
  unitCount: number;
};

export type ProgrammeOptionDTO = {
  programmeId: number;
  name: string;
  deptId: number;
  deptName: string;
  durationYears: number;
  totalSemesters: number;
  isActive: boolean;
};

export type CurriculumResultDTO = ProgrammeCurriculumSummaryDTO & {
  programme: ProgrammeOptionDTO;
  institution: {
    institutionId: number;
    name: string;
    councilRegNo: string | null;
    universityAffiliation: string | null;
    address: string | null;
    phone: string | null;
    email: string | null;
    website: string | null;
    logoUrl: string | null;
  } | null;
};

export async function listProgrammesForCurriculum(options?: {
  includeInactive?: boolean;
}): Promise<ProgrammeOptionDTO[]> {
  const rows = await db
    .select({
      programmeId: programme.programmeId,
      name: programme.name,
      deptId: programme.deptId,
      deptName: department.name,
      durationYears: programme.durationYears,
      totalSemesters: programme.totalSemesters,
      isActive: programme.isActive,
    })
    .from(programme)
    .innerJoin(department, eq(programme.deptId, department.deptId))
    .where(options?.includeInactive ? undefined : eq(programme.isActive, 1))
    .orderBy(asc(programme.name));

  return rows.map((r) => ({
    ...r,
    isActive: r.isActive === 1,
  }));
}

/** For each course used in a curriculum, the departments of the programmes that teach it. */
export async function courseDepartments(): Promise<Map<number, number[]>> {
  const rows = await db
    .selectDistinct({ courseId: curriculumCourse.courseId, deptId: programme.deptId })
    .from(curriculumCourse)
    .innerJoin(programme, eq(curriculumCourse.programmeId, programme.programmeId));
  const map = new Map<number, number[]>();
  for (const r of rows) map.set(r.courseId, [...(map.get(r.courseId) ?? []), r.deptId]);
  return map;
}

export async function listCourses(options?: {
  includeInactive?: boolean;
}): Promise<CourseListItem[]> {
  const [courseRows, units] = await Promise.all([
    db
      .select({
        courseId: course.courseId,
        code: course.code,
        title: course.title,
        courseTypeId: course.courseTypeId,
        courseTypeLabel: masterValue.label,
        courseTypeCode: masterValue.code,
        legacyCourseType: course.courseType,
        credits: course.credits,
        isActive: course.isActive,
      })
      .from(course)
      .leftJoin(masterValue, eq(course.courseTypeId, masterValue.valueId))
      .where(options?.includeInactive ? undefined : eq(course.isActive, 1))
      .orderBy(asc(course.code), asc(course.title)),
    db
      .select({
        courseId: syllabusUnit.courseId,
        isActive: syllabusUnit.isActive,
      })
      .from(syllabusUnit)
      .where(eq(syllabusUnit.isActive, 1)),
  ]);

  const unitCounts = new Map<number, number>();
  for (const u of units) {
    unitCounts.set(u.courseId, (unitCounts.get(u.courseId) ?? 0) + 1);
  }

  return courseRows.map((r) => ({
    courseId: r.courseId,
    code: r.code,
    title: r.title,
    courseTypeId: r.courseTypeId,
    courseTypeLabel: r.courseTypeLabel ?? r.legacyCourseType ?? null,
    courseTypeCode: r.courseTypeCode ?? null,
    legacyCourseType: r.legacyCourseType,
    credits: r.credits != null ? Number(r.credits) : null,
    isActive: r.isActive === 1,
    unitCount: unitCounts.get(r.courseId) ?? 0,
  }));
}

export async function getCourseWithUnits(
  courseId: number,
  options?: { includeInactiveUnits?: boolean },
): Promise<{
  course: CourseListItem;
  units: Unit[];
  /** False while migration 65 has not been run: no parts, topics and practical hours. */
  ready: boolean;
} | null> {
  const rows = await db
    .select({
      courseId: course.courseId,
      code: course.code,
      title: course.title,
      courseTypeId: course.courseTypeId,
      courseTypeLabel: masterValue.label,
      courseTypeCode: masterValue.code,
      legacyCourseType: course.courseType,
      credits: course.credits,
      isActive: course.isActive,
    })
    .from(course)
    .leftJoin(masterValue, eq(course.courseTypeId, masterValue.valueId))
    .where(eq(course.courseId, courseId))
    .limit(1);

  if (rows.length === 0) return null;
  const r = rows[0];

  const { units, ready } = await listSyllabusUnits([courseId], { includeInactive: options?.includeInactiveUnits });

  return {
    course: {
      courseId: r.courseId,
      code: r.code,
      title: r.title,
      courseTypeId: r.courseTypeId,
      courseTypeLabel: r.courseTypeLabel ?? r.legacyCourseType ?? null,
      courseTypeCode: r.courseTypeCode ?? null,
      legacyCourseType: r.legacyCourseType,
      credits: r.credits != null ? Number(r.credits) : null,
      isActive: r.isActive === 1,
      unitCount: units.filter((u) => u.isActive).length,
    },
    units,
    ready,
  };
}

/**
 * Exported service function: returns placed courses, dynamic `hour_component`
 * recommended hours, assessment components, year totals, and programme grand
 * totals for a programme (optionally filtered to a single `yearNo`).
 */
export async function getCurriculum(
  programmeId: number,
  yearNo?: number,
  options?: { includeInactive?: boolean },
): Promise<CurriculumResultDTO | null> {
  const [progRows, instRows, rawHourComponents] = await Promise.all([
    db
      .select({
        programmeId: programme.programmeId,
        name: programme.name,
        deptId: programme.deptId,
        deptName: department.name,
        durationYears: programme.durationYears,
        totalSemesters: programme.totalSemesters,
        isActive: programme.isActive,
      })
      .from(programme)
      .innerJoin(department, eq(programme.deptId, department.deptId))
      .where(eq(programme.programmeId, programmeId))
      .limit(1),
    db.select().from(institution).limit(1),
    getMaster("hour_component"),
  ]);

  if (progRows.length === 0) return null;
  const prog = progRows[0];

  const hourComponents: HourComponentDTO[] = rawHourComponents.map((mv) => ({
    valueId: mv.valueId,
    code: mv.code,
    label: mv.label,
    sortOrder: mv.sortOrder,
  }));

  const conds = [eq(curriculumCourse.programmeId, programmeId)];
  if (yearNo != null && yearNo > 0) {
    conds.push(eq(curriculumCourse.yearNo, yearNo));
  }
  if (!options?.includeInactive) {
    conds.push(eq(curriculumCourse.isActive, 1));
  }

  const ccRows = await db
    .select({
      ccId: curriculumCourse.ccId,
      programmeId: curriculumCourse.programmeId,
      courseId: curriculumCourse.courseId,
      courseCode: course.code,
      courseTitle: course.title,
      courseTypeId: course.courseTypeId,
      courseTypeLabel: masterValue.label,
      legacyCourseType: course.courseType,
      credits: course.credits,
      yearNo: curriculumCourse.yearNo,
      semesterNo: curriculumCourse.semesterNo,
      isElective: curriculumCourse.isElective,
      sortOrder: curriculumCourse.sortOrder,
      isActive: curriculumCourse.isActive,
    })
    .from(curriculumCourse)
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .leftJoin(masterValue, eq(course.courseTypeId, masterValue.valueId))
    .where(and(...conds))
    .orderBy(
      asc(curriculumCourse.yearNo),
      asc(curriculumCourse.sortOrder),
      asc(course.code),
    );

  const ccIds = ccRows.map((r) => r.ccId);

  const [hoursRows, assessmentRows] =
    ccIds.length > 0
      ? await Promise.all([
          db
            .select()
            .from(curriculumHours)
            .where(inArray(curriculumHours.ccId, ccIds)),
          db
            .select({
              componentId: assessmentComponent.componentId,
              ccId: assessmentComponent.ccId,
              examTypeId: assessmentComponent.examTypeId,
              name: examType.name,
              maxMarks: assessmentComponent.maxMarks,
              passMarks: assessmentComponent.passMarks,
              sortOrder: assessmentComponent.sortOrder,
              isActive: assessmentComponent.isActive,
            })
            .from(assessmentComponent)
            .innerJoin(examType, eq(assessmentComponent.examTypeId, examType.examTypeId))
            .where(
              options?.includeInactive
                ? inArray(assessmentComponent.ccId, ccIds)
                : and(
                    inArray(assessmentComponent.ccId, ccIds),
                    eq(assessmentComponent.isActive, 1),
                  ),
            )
            .orderBy(asc(assessmentComponent.sortOrder), asc(assessmentComponent.componentId)),
        ])
      : [[], []];

  const hoursMap = new Map<number, Record<number, number>>();
  for (const h of hoursRows) {
    const existing = hoursMap.get(h.ccId) ?? {};
    existing[h.componentId] = h.recommendedHours;
    hoursMap.set(h.ccId, existing);
  }

  const assessMap = new Map<number, AssessmentComponentDTO[]>();
  for (const a of assessmentRows) {
    const list = assessMap.get(a.ccId) ?? [];
    list.push({
      componentId: a.componentId,
      ccId: a.ccId,
      examTypeId: a.examTypeId,
      name: a.name,
      maxMarks: a.maxMarks,
      passMarks: a.passMarks,
      sortOrder: a.sortOrder,
      isActive: a.isActive === 1,
    });
    assessMap.set(a.ccId, list);
  }

  const enrichedRows: CurriculumCourseRowDTO[] = ccRows.map((r) =>
    enrichCurriculumCourseRow(
      {
        ccId: r.ccId,
        programmeId: r.programmeId,
        courseId: r.courseId,
        courseCode: r.courseCode,
        courseTitle: r.courseTitle,
        courseTypeId: r.courseTypeId,
        courseTypeLabel: r.courseTypeLabel ?? r.legacyCourseType ?? null,
        credits: r.credits != null ? Number(r.credits) : 0,
        yearNo: r.yearNo,
        semesterNo: r.semesterNo ?? null,
        isElective: r.isElective === 1,
        sortOrder: r.sortOrder,
        isActive: r.isActive === 1,
        hoursByComponentId: hoursMap.get(r.ccId) ?? {},
        assessmentComponents: assessMap.get(r.ccId) ?? [],
      },
      hourComponents,
    ),
  );

  const expectedYears: number[] =
    yearNo != null && yearNo > 0
      ? [yearNo]
      : Array.from(
          { length: Math.max(1, prog.durationYears || 1) },
          (_, idx) => idx + 1,
        );

  const summary = buildProgrammeCurriculumSummary(
    enrichedRows,
    hourComponents,
    expectedYears,
  );

  const inst = instRows[0];

  return {
    ...summary,
    programme: {
      programmeId: prog.programmeId,
      name: prog.name,
      deptId: prog.deptId,
      deptName: prog.deptName,
      durationYears: prog.durationYears,
      totalSemesters: prog.totalSemesters,
      isActive: prog.isActive === 1,
    },
    institution: inst
      ? {
          institutionId: inst.institutionId,
          name: inst.name,
          councilRegNo: inst.councilRegNo,
          universityAffiliation: inst.universityAffiliation,
          address: inst.address,
          phone: inst.phone,
          email: inst.email,
          website: inst.website,
          logoUrl: inst.logoUrl,
        }
      : null,
  };
}

export async function getExamTypes(options?: { includeInactive?: boolean }) {
  const rows = await db
    .select()
    .from(examType)
    .where(options?.includeInactive ? undefined : eq(examType.isActive, 1))
    .orderBy(desc(examType.isActive), asc(examType.name));

  return rows.map((r) => ({
    examTypeId: r.examTypeId,
    name: r.name,
    weightage: r.weightage != null ? Number(r.weightage) : null,
    isActive: r.isActive === 1,
  }));
}

export async function getGradeScale(options?: { includeInactive?: boolean }) {
  const rows = await db
    .select()
    .from(gradeScale)
    .where(options?.includeInactive ? undefined : eq(gradeScale.isActive, 1))
    .orderBy(desc(gradeScale.isActive), desc(gradeScale.minPct), desc(gradeScale.maxPct));

  const items = rows.map((r) => ({
    gradeId: r.gradeId,
    minPct: Number(r.minPct),
    maxPct: Number(r.maxPct),
    grade: r.grade,
    gradePoint: r.gradePoint != null ? Number(r.gradePoint) : null,
    isActive: r.isActive === 1,
  }));

  const validation = validateGradeScale(items);
  return { items, validation };
}

export async function getDivisionRules(options?: { includeInactive?: boolean }) {
  const rows = await db
    .select()
    .from(divisionRule)
    .where(options?.includeInactive ? undefined : eq(divisionRule.isActive, 1))
    .orderBy(
      desc(divisionRule.isActive),
      desc(divisionRule.minPct),
    );

  const items = sortDivisionRules(
    rows.map((r) => ({
      ruleId: r.ruleId,
      minPct: Number(r.minPct),
      label: r.label,
      isActive: r.isActive === 1,
    })),
  );

  const validation = validateDivisionRules(items);
  return { items, validation };
}

export async function resolveGradeForPct(pct: number) {
  const { items } = await getGradeScale();
  return resolveGradeBand(pct, items);
}

export async function resolveDivisionForPct(pct: number) {
  const { items } = await getDivisionRules();
  return resolveDivisionRule(pct, items);
}
