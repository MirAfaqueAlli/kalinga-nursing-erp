"use server";

import { and, asc, eq, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction, type Tx } from "@/db";
import {
  assessmentComponent,
  course,
  curriculumCourse,
  curriculumHours,
  curriculumWeeks,
  curriculumYearWeeks,
  divisionRule,
  examType,
  gradeScale,
  programme,
  syllabusUnit,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission, requirePermission, type SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  validateDivisionRules,
  validateGradeScale,
} from "@/lib/curriculum-calc";
import { isDuplicate, isPendingMigration } from "@/lib/db-errors";
import {
  COURSE_DEPARTMENT,
  CURRICULUM_DEPARTMENT,
  deptInScope,
  getDepartmentScope,
  NOT_YOUR_DEPARTMENT,
} from "@/lib/department-scope";
import { getProgrammeWeeks } from "@/lib/curriculum-weeks";
import { getMaster } from "@/lib/masters";
import { listSyllabusUnits } from "@/lib/syllabus-units";

function sanitizeReturnTo(raw: FormDataEntryValue | null, fallback = "/curriculum"): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (s.startsWith("/curriculum")) return s;
  return fallback;
}

function redirectWith(path: string, kind: "error" | "notice", message: string): never {
  const clean = path
    .replace(/[?&](error|notice)=[^&]*/g, "")
    .replace(/\?&/, "?")
    .replace(/\?$/, "");
  const sep = clean.includes("?") ? "&" : "?";
  redirect(`${clean}${sep}${kind}=${encodeURIComponent(message)}`);
}

function err(path: string, message: string): never {
  redirectWith(path, "error", message);
}

function ok(path: string, message: string): never {
  redirectWith(path, "notice", message);
}

function emptyToNull(value: FormDataEntryValue | null): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function revalidateCurriculumPaths() {
  revalidatePath("/curriculum");
  revalidatePath("/curriculum/courses");
  revalidatePath("/curriculum/builder");
  revalidatePath("/curriculum/grading");
  revalidatePath("/curriculum/print");
  revalidatePath("/academics/lesson-plans", "layout");
}

// =============================================================================
// 1. COURSES & SYLLABUS UNITS
// =============================================================================

const courseSchema = z.object({
  code: z
    .string()
    .trim()
    .min(1, "Course code is required")
    .max(50, "Course code must be at most 50 characters"),
  title: z
    .string()
    .trim()
    .min(1, "Course title is required")
    .max(255, "Course title must be at most 255 characters"),
  courseTypeId: z.coerce.number().int().positive("Select a valid course type"),
  credits: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? Number(v) : null))
    .refine(
      (v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 999.99),
      "Credits must be between 0 and 999.99",
    ),
});

// ---- Who may change courses and curricula -------------------------------------
//
// Courses are one college-wide catalog. A department head (".department") adds
// courses, and changes a course or its units only while every programme that
// teaches it belongs to a department they head. Curricula belong to a
// programme, so its department decides.

const COURSE_SHARED =
  "This course is also taught in a department you don't head, so only staff who edit every course can change it.";

/** Departments of the programmes whose curricula use this course. */
async function courseDeptIds(courseId: number): Promise<number[]> {
  const rows = await db
    .selectDistinct({ deptId: programme.deptId })
    .from(curriculumCourse)
    .innerJoin(programme, eq(curriculumCourse.programmeId, programme.programmeId))
    .where(eq(curriculumCourse.courseId, courseId));
  return rows.map((r) => r.deptId);
}

async function requireCourseTask(anyCode: string) {
  return requireAnyPermission([anyCode, COURSE_DEPARTMENT]);
}

/** `anyCode` holders change any course; department heads only courses no other department teaches. */
async function assertCourseInScope(session: SessionUser, anyCode: string, courseIds: number[], returnTo: string) {
  if (hasPermission(session, anyCode)) return;
  const scope = await getDepartmentScope(session, { any: anyCode, own: COURSE_DEPARTMENT });
  for (const courseId of new Set(courseIds)) {
    if ((await courseDeptIds(courseId)).some((d) => !deptInScope(scope, d))) err(returnTo, COURSE_SHARED);
  }
}

async function requireCurriculumTask(anyCode: string) {
  return requireAnyPermission([anyCode, CURRICULUM_DEPARTMENT]);
}

/** The programme's department must be one the user may act for. */
async function assertProgrammeInScope(session: SessionUser, anyCode: string, programmeId: number, returnTo: string) {
  if (hasPermission(session, anyCode)) return;
  const scope = await getDepartmentScope(session, { any: anyCode, own: CURRICULUM_DEPARTMENT });
  const [p] = await db
    .select({ deptId: programme.deptId })
    .from(programme)
    .where(eq(programme.programmeId, programmeId))
    .limit(1);
  if (!p || !deptInScope(scope, p.deptId)) err(returnTo, NOT_YOUR_DEPARTMENT);
}

async function assertCurriculumEntryInScope(session: SessionUser, anyCode: string, ccId: number, returnTo: string) {
  if (hasPermission(session, anyCode)) return;
  const [cc] = await db
    .select({ programmeId: curriculumCourse.programmeId })
    .from(curriculumCourse)
    .where(eq(curriculumCourse.ccId, ccId))
    .limit(1);
  if (!cc) err(returnTo, "Curriculum entry not found.");
  await assertProgrammeInScope(session, anyCode, cc.programmeId, returnTo);
}

export async function createCourse(formData: FormData) {
  // A new course is used nowhere yet, so a department head may add one.
  const session = await requireCourseTask("curriculum.course.add");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/courses");

  const parsed = courseSchema.safeParse({
    code: String(formData.get("code") ?? "").toUpperCase(),
    title: formData.get("title"),
    courseTypeId: formData.get("courseTypeId"),
    credits: emptyToNull(formData.get("credits")) ?? "",
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid course input");
  }

  const courseTypes = await getMaster("course_type");
  const matchedType = courseTypes.find((t) => t.valueId === parsed.data.courseTypeId);
  if (!matchedType) {
    err(returnTo, "Selected course type does not exist or is inactive.");
  }

  try {
    await withTransaction(async (tx) => {
      const [res] = await tx.insert(course).values({
        code: parsed.data.code,
        title: parsed.data.title,
        courseTypeId: matchedType.valueId,
        courseType: matchedType.code,
        credits:
          parsed.data.credits != null ? parsed.data.credits.toFixed(2) : null,
        isActive: 1,
        createdBy: session.userId,
      });

      await recordAudit(
        {
          userId: session.userId,
          action: "create",
          entityName: "course",
          entityId: Number(res.insertId),
          newValue: {
            code: parsed.data.code,
            title: parsed.data.title,
            courseTypeId: matchedType.valueId,
            credits: parsed.data.credits,
          },
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err(returnTo, `Course code '${parsed.data.code}' already exists.`);
    }
    throw error;
  }

  revalidateCurriculumPaths();
  ok(returnTo, `Course '${parsed.data.code} — ${parsed.data.title}' created.`);
}

export async function updateCourse(formData: FormData) {
  const session = await requireCourseTask("curriculum.course.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/courses");
  const courseId = Number(formData.get("courseId"));
  if (!Number.isInteger(courseId) || courseId <= 0) {
    err(returnTo, "Invalid course identifier.");
  }
  await assertCourseInScope(session, "curriculum.course.edit", [courseId], returnTo);

  const parsed = courseSchema.safeParse({
    code: String(formData.get("code") ?? "").toUpperCase(),
    title: formData.get("title"),
    courseTypeId: formData.get("courseTypeId"),
    credits: emptyToNull(formData.get("credits")) ?? "",
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid course input");
  }

  const [courseTypes, existingRows] = await Promise.all([
    getMaster("course_type", { includeInactive: true }),
    db.select().from(course).where(eq(course.courseId, courseId)).limit(1),
  ]);
  if (existingRows.length === 0) err(returnTo, "Course not found.");
  const oldRow = existingRows[0];

  const matchedType = courseTypes.find((t) => t.valueId === parsed.data.courseTypeId);
  if (!matchedType) err(returnTo, "Selected course type does not exist.");

  try {
    await withTransaction(async (tx) => {
      await tx
        .update(course)
        .set({
          code: parsed.data.code,
          title: parsed.data.title,
          courseTypeId: matchedType.valueId,
          courseType: matchedType.code,
          credits:
            parsed.data.credits != null ? parsed.data.credits.toFixed(2) : null,
        })
        .where(eq(course.courseId, courseId));

      await recordAudit(
        {
          userId: session.userId,
          action: "update",
          entityName: "course",
          entityId: courseId,
          oldValue: {
            code: oldRow.code,
            title: oldRow.title,
            courseTypeId: oldRow.courseTypeId,
            credits: oldRow.credits,
          },
          newValue: {
            code: parsed.data.code,
            title: parsed.data.title,
            courseTypeId: matchedType.valueId,
            credits: parsed.data.credits,
          },
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err(returnTo, `Another course already uses code '${parsed.data.code}'.`);
    }
    throw error;
  }

  revalidateCurriculumPaths();
  ok(returnTo, `Course '${parsed.data.code}' updated.`);
}

export async function toggleCourseActive(formData: FormData) {
  const session = await requirePermission("curriculum.course.deactivate");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/courses");
  const courseId = Number(formData.get("courseId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;

  if (!Number.isInteger(courseId) || courseId <= 0) {
    err(returnTo, "Invalid course identifier.");
  }

  const rows = await db.select().from(course).where(eq(course.courseId, courseId)).limit(1);
  if (rows.length === 0) err(returnTo, "Course not found.");
  const oldRow = rows[0];

  await withTransaction(async (tx) => {
    await tx
      .update(course)
      .set({ isActive: nextActive })
      .where(eq(course.courseId, courseId));

    await recordAudit(
      {
        userId: session.userId,
        action: nextActive === 1 ? "reactivate" : "deactivate",
        entityName: "course",
        entityId: courseId,
        oldValue: { isActive: oldRow.isActive === 1 },
        newValue: { isActive: nextActive === 1 },
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(
    returnTo,
    `Course '${oldRow.code}' ${nextActive === 1 ? "reactivated" : "deactivated"}.`,
  );
}

const syllabusUnitSchema = z
  .object({
    courseId: z.coerce.number().int().positive("Course is required"),
    part: z.string().trim().max(80, "The part is too long (80 letters at most).").optional(),
    unitNo: z.coerce.number().int().min(1, "Unit number must be >= 1").max(500),
    title: z.string().trim().min(1, "Unit title is required").max(255),
    hours: z.coerce.number().int().min(0, "Hours cannot be negative").max(5000),
    practicalHours: z.coerce.number().int().min(0, "Hours cannot be negative").max(5000),
    learningOutcome: z.string().trim().max(4000).optional(),
    content: z.string().trim().max(15000, "The topics are too long.").optional(),
  })
  .refine((x) => x.practicalHours <= x.hours, "The practical hours are more than the hours of the unit.");

/** What the form of a unit asks for, ready to save. */
function readUnit(formData: FormData, returnTo: string) {
  const text = (name: string) => emptyToNull(formData.get(name)) ?? undefined;
  const parsed = syllabusUnitSchema.safeParse({
    courseId: formData.get("courseId"),
    part: text("part"),
    unitNo: formData.get("unitNo"),
    title: formData.get("title"),
    hours: formData.get("hours") ?? 0,
    practicalHours: formData.get("practicalHours") || 0,
    learningOutcome: text("learningOutcome"),
    content: text("content"),
  });
  if (!parsed.success) err(returnTo, parsed.error.issues[0]?.message ?? "Invalid syllabus unit");
  const { courseId, ...x } = parsed.data;
  const content = (x.content ?? "")
    .split("\n")
    .map((line) => line.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .join("\n");
  return {
    courseId,
    values: { ...x, part: x.part ?? null, learningOutcome: x.learningOutcome ?? null, content: content || null },
  };
}

/** Where the units of a part come: with the others of that part, or after all parts. */
async function placeOfPart(tx: Tx, courseId: number, part: string | null): Promise<number> {
  if (part === null) return 0;
  const { units } = await listSyllabusUnits([courseId], { includeInactive: true }, tx);
  const same = units.find((x) => x.isActive && x.part === part) ?? units.find((x) => x.part === part);
  return same?.sortOrder ?? Math.max(0, ...units.map((x) => x.sortOrder)) + 1;
}

/** Runs a change of units; says so in plain words while migration 65 has not been run. */
async function changeUnits(returnTo: string, change: (tx: Tx) => Promise<void>) {
  try {
    await withTransaction(change);
  } catch (e) {
    if (isPendingMigration(e)) err(returnTo, "Units can be changed after database change 65 has been run.");
    throw e;
  }
}

export async function createSyllabusUnit(formData: FormData) {
  const session = await requireCourseTask("curriculum.course.add");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/courses");
  const { courseId, values } = readUnit(formData, returnTo);
  await assertCourseInScope(session, "curriculum.course.add", [courseId], returnTo);

  await changeUnits(returnTo, async (tx) => {
    const sortOrder = await placeOfPart(tx, courseId, values.part);
    const [res] = await tx
      .insert(syllabusUnit)
      .values({ courseId, ...values, sortOrder, isActive: 1, createdBy: session.userId });

    await recordAudit(
      {
        userId: session.userId,
        action: "create",
        entityName: "syllabus_unit",
        entityId: Number(res.insertId),
        newValue: { courseId, ...values },
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(returnTo, `Unit ${values.unitNo} added.`);
}

export async function updateSyllabusUnit(formData: FormData) {
  const session = await requireCourseTask("curriculum.course.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/courses");
  const unitId = Number(formData.get("unitId"));
  if (!Number.isInteger(unitId) || unitId <= 0) err(returnTo, "Invalid unit identifier.");
  const { values } = readUnit(formData, returnTo);

  const [place] = await db
    .select({ courseId: syllabusUnit.courseId })
    .from(syllabusUnit)
    .where(eq(syllabusUnit.unitId, unitId))
    .limit(1);
  if (!place) err(returnTo, "Syllabus unit not found.");
  await assertCourseInScope(session, "curriculum.course.edit", [place.courseId], returnTo);

  await changeUnits(returnTo, async (tx) => {
    const { units } = await listSyllabusUnits([place.courseId], { includeInactive: true }, tx);
    const old = units.find((x) => x.unitId === unitId)!;
    const sortOrder = old.part === values.part ? old.sortOrder : await placeOfPart(tx, place.courseId, values.part);
    await tx
      .update(syllabusUnit)
      .set({ ...values, sortOrder })
      .where(eq(syllabusUnit.unitId, unitId));

    await recordAudit(
      {
        userId: session.userId,
        action: "update",
        entityName: "syllabus_unit",
        entityId: unitId,
        oldValue: {
          part: old.part,
          unitNo: old.unitNo,
          title: old.title,
          hours: old.hours,
          practicalHours: old.practicalHours,
          learningOutcome: old.learningOutcome,
          content: old.content,
        },
        newValue: values,
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(returnTo, `Unit ${values.unitNo} saved.`);
}

/** The units prepared for a subject were read through and are right. */
export async function confirmSyllabusUnits(formData: FormData) {
  const session = await requireCourseTask("curriculum.course.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/courses");
  const courseId = Number(formData.get("courseId"));
  if (!Number.isInteger(courseId) || courseId <= 0) err(returnTo, "Invalid course identifier.");
  await assertCourseInScope(session, "curriculum.course.edit", [courseId], returnTo);

  await changeUnits(returnTo, async (tx) => {
    const [res] = await tx
      .update(syllabusUnit)
      .set({ needsCheck: 0 })
      .where(and(eq(syllabusUnit.courseId, courseId), eq(syllabusUnit.isActive, 1), eq(syllabusUnit.needsCheck, 1)));
    if (res.affectedRows === 0) return;
    await recordAudit(
      {
        userId: session.userId,
        action: "syllabus_unit.confirm",
        entityName: "course",
        entityId: courseId,
        newValue: { unitsChecked: res.affectedRows },
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(returnTo, "Units checked.");
}

export async function toggleSyllabusUnitActive(formData: FormData) {
  const session = await requirePermission("curriculum.course.deactivate");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/courses");
  const unitId = Number(formData.get("unitId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;

  if (!Number.isInteger(unitId) || unitId <= 0) err(returnTo, "Invalid unit identifier.");

  const rows = await db
    .select({ isActive: syllabusUnit.isActive })
    .from(syllabusUnit)
    .where(eq(syllabusUnit.unitId, unitId))
    .limit(1);
  if (rows.length === 0) err(returnTo, "Syllabus unit not found.");

  await withTransaction(async (tx) => {
    await tx
      .update(syllabusUnit)
      .set({ isActive: nextActive })
      .where(eq(syllabusUnit.unitId, unitId));

    await recordAudit(
      {
        userId: session.userId,
        action: nextActive === 1 ? "reactivate" : "deactivate",
        entityName: "syllabus_unit",
        entityId: unitId,
        oldValue: { isActive: rows[0].isActive === 1 },
        newValue: { isActive: nextActive === 1 },
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(returnTo, `Unit switched ${nextActive === 1 ? "on" : "off"}.`);
}

// =============================================================================
// 2. CURRICULUM BUILDER (PLACEMENT, RECOMMENDED HOURS, ASSESSMENT COMPONENTS)
// =============================================================================

const placementSchema = z.object({
  programmeId: z.coerce.number().int().positive("Programme is required"),
  courseId: z.coerce.number().int().positive("Course is required"),
  yearNo: z.coerce.number().int().min(1, "Year must be >= 1").max(10),
  semesterNo: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? Number(v) : null))
    .refine(
      (v) => v === null || (Number.isInteger(v) && v >= 1 && v <= 20),
      "Semester must be between 1 and 20, or blank for annual",
    ),
  isElective: z.boolean(),
});

export async function addCurriculumCourse(formData: FormData) {
  const session = await requireCurriculumTask("curriculum.curriculum.add");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/builder");

  const parsed = placementSchema.safeParse({
    programmeId: formData.get("programmeId"),
    courseId: formData.get("courseId"),
    yearNo: formData.get("yearNo"),
    semesterNo: emptyToNull(formData.get("semesterNo")) ?? "",
    isElective: formData.get("isElective") === "on" || formData.get("isElective") === "1",
  });

  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid curriculum placement");
  }
  await assertProgrammeInScope(session, "curriculum.curriculum.add", parsed.data.programmeId, returnTo);

  const progRows = await db
    .select({ durationYears: programme.durationYears })
    .from(programme)
    .where(eq(programme.programmeId, parsed.data.programmeId))
    .limit(1);
  if (progRows.length === 0) err(returnTo, "Programme not found.");

  const maxYears = Math.max(1, progRows[0].durationYears || 1);
  if (parsed.data.yearNo > maxYears) {
    err(returnTo, `Year ${parsed.data.yearNo} exceeds programme duration (${maxYears} years).`);
  }

  const maxOrderRows = await db
    .select({ value: sql<number>`coalesce(max(${curriculumCourse.sortOrder}), 0)` })
    .from(curriculumCourse)
    .where(
      and(
        eq(curriculumCourse.programmeId, parsed.data.programmeId),
        eq(curriculumCourse.yearNo, parsed.data.yearNo),
      ),
    );
  const nextSortOrder = Number(maxOrderRows[0]?.value ?? 0) + 10;

  let reactivated = false;
  try {
    await withTransaction(async (tx) => {
      const semCond =
        parsed.data.semesterNo == null
          ? isNull(curriculumCourse.semesterNo)
          : eq(curriculumCourse.semesterNo, parsed.data.semesterNo);

      const existing = await tx
        .select()
        .from(curriculumCourse)
        .where(
          and(
            eq(curriculumCourse.programmeId, parsed.data.programmeId),
            eq(curriculumCourse.courseId, parsed.data.courseId),
            eq(curriculumCourse.yearNo, parsed.data.yearNo),
            semCond,
          ),
        )
        .limit(1);

      if (existing.length > 0) {
        const row = existing[0];
        if (row.isActive === 1) {
          throw new Error("DUPLICATE_CURRICULUM_COURSE");
        }
        await tx
          .update(curriculumCourse)
          .set({
            isActive: 1,
            isElective: parsed.data.isElective ? 1 : 0,
            sortOrder: nextSortOrder,
          })
          .where(eq(curriculumCourse.ccId, row.ccId));
        reactivated = true;

        await recordAudit(
          {
            userId: session.userId,
            action: "reactivate",
            entityName: "curriculum_course",
            entityId: row.ccId,
            oldValue: { isActive: false },
            newValue: {
              isActive: true,
              isElective: parsed.data.isElective,
              sortOrder: nextSortOrder,
            },
          },
          tx,
        );
        return;
      }

      const [res] = await tx.insert(curriculumCourse).values({
        programmeId: parsed.data.programmeId,
        courseId: parsed.data.courseId,
        yearNo: parsed.data.yearNo,
        semesterNo: parsed.data.semesterNo,
        isElective: parsed.data.isElective ? 1 : 0,
        sortOrder: nextSortOrder,
        isActive: 1,
        createdBy: session.userId,
      });

      await recordAudit(
        {
          userId: session.userId,
          action: "create",
          entityName: "curriculum_course",
          entityId: Number(res.insertId),
          newValue: parsed.data,
        },
        tx,
      );
    });
  } catch (error) {
    if (error instanceof Error && error.message === "DUPLICATE_CURRICULUM_COURSE") {
      err(returnTo, "This course is already placed in that year and semester.");
    }
    if (isDuplicate(error)) {
      err(returnTo, "This course is already placed in that year and semester.");
    }
    throw error;
  }

  revalidateCurriculumPaths();
  ok(
    returnTo,
    reactivated
      ? "Course reactivated in curriculum."
      : "Course added to curriculum.",
  );
}

export async function updateCurriculumCourseMeta(formData: FormData) {
  const session = await requireCurriculumTask("curriculum.curriculum.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/builder");
  const ccId = Number(formData.get("ccId"));
  if (!Number.isInteger(ccId) || ccId <= 0) {
    err(returnTo, "Invalid curriculum entry.");
  }
  await assertCurriculumEntryInScope(session, "curriculum.curriculum.edit", ccId, returnTo);

  const rows = await db
    .select()
    .from(curriculumCourse)
    .where(eq(curriculumCourse.ccId, ccId))
    .limit(1);
  if (rows.length === 0) err(returnTo, "Curriculum entry not found.");
  const oldRow = rows[0];

  const semRaw = emptyToNull(formData.get("semesterNo"));
  const semesterNo = semRaw ? Number(semRaw) : null;
  if (semesterNo !== null && (!Number.isInteger(semesterNo) || semesterNo < 1 || semesterNo > 20)) {
    err(returnTo, "Semester must be between 1 and 20, or blank.");
  }

  const isElective = formData.get("isElective") === "on" || formData.get("isElective") === "1";

  // Prevent null-semester duplicate collision
  const semCond =
    semesterNo === null
      ? isNull(curriculumCourse.semesterNo)
      : eq(curriculumCourse.semesterNo, semesterNo);

  const collisions = await db
    .select({ ccId: curriculumCourse.ccId })
    .from(curriculumCourse)
    .where(
      and(
        eq(curriculumCourse.programmeId, oldRow.programmeId),
        eq(curriculumCourse.courseId, oldRow.courseId),
        eq(curriculumCourse.yearNo, oldRow.yearNo),
        semCond,
      ),
    );
  if (collisions.some((c) => c.ccId !== ccId)) {
    err(returnTo, "Another placement for this course already exists in that semester.");
  }

  await withTransaction(async (tx) => {
    await tx
      .update(curriculumCourse)
      .set({
        semesterNo,
        isElective: isElective ? 1 : 0,
      })
      .where(eq(curriculumCourse.ccId, ccId));

    await recordAudit(
      {
        userId: session.userId,
        action: "update",
        entityName: "curriculum_course",
        entityId: ccId,
        oldValue: {
          semesterNo: oldRow.semesterNo,
          isElective: oldRow.isElective === 1,
        },
        newValue: { semesterNo, isElective },
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(returnTo, "Curriculum subject placement updated.");
}

export async function moveCurriculumCourse(formData: FormData) {
  const session = await requireCurriculumTask("curriculum.curriculum.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/builder");
  const ccId = Number(formData.get("ccId"));
  const direction = formData.get("direction");

  if (!Number.isInteger(ccId) || ccId <= 0) {
    err(returnTo, "Invalid curriculum entry.");
  }
  await assertCurriculumEntryInScope(session, "curriculum.curriculum.edit", ccId, returnTo);
  if (direction !== "up" && direction !== "down") {
    err(returnTo, "Invalid move direction.");
  }

  const rows = await db
    .select()
    .from(curriculumCourse)
    .where(eq(curriculumCourse.ccId, ccId))
    .limit(1);
  if (rows.length === 0) err(returnTo, "Curriculum entry not found.");
  const target = rows[0];

  await withTransaction(async (tx) => {
    const siblings = await tx
      .select({ ccId: curriculumCourse.ccId, sortOrder: curriculumCourse.sortOrder })
      .from(curriculumCourse)
      .where(
        and(
          eq(curriculumCourse.programmeId, target.programmeId),
          eq(curriculumCourse.yearNo, target.yearNo),
          eq(curriculumCourse.isActive, 1),
        ),
      )
      .orderBy(asc(curriculumCourse.sortOrder), asc(curriculumCourse.ccId));

    const idx = siblings.findIndex((s) => s.ccId === ccId);
    const swapIdx = idx + (direction === "up" ? -1 : 1);
    if (idx === -1 || swapIdx < 0 || swapIdx >= siblings.length) {
      return;
    }

    const ordered = [...siblings];
    [ordered[idx], ordered[swapIdx]] = [ordered[swapIdx], ordered[idx]];

    for (let i = 0; i < ordered.length; i += 1) {
      const nextSortOrder = (i + 1) * 10;
      if (ordered[i].sortOrder !== nextSortOrder) {
        await tx
          .update(curriculumCourse)
          .set({ sortOrder: nextSortOrder })
          .where(eq(curriculumCourse.ccId, ordered[i].ccId));
      }
    }
  });

  await recordAudit({
    userId: session.userId,
    action: direction === "up" ? "move_up" : "move_down",
    entityName: "curriculum_course",
    entityId: ccId,
  });

  revalidateCurriculumPaths();
  ok(returnTo, "Subject reordered.");
}

export async function toggleCurriculumCourseActive(formData: FormData) {
  const session = await requirePermission("curriculum.curriculum.deactivate");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/builder");
  const ccId = Number(formData.get("ccId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;

  if (!Number.isInteger(ccId) || ccId <= 0) {
    err(returnTo, "Invalid curriculum entry.");
  }

  const rows = await db
    .select()
    .from(curriculumCourse)
    .where(eq(curriculumCourse.ccId, ccId))
    .limit(1);
  if (rows.length === 0) err(returnTo, "Curriculum entry not found.");

  await withTransaction(async (tx) => {
    await tx
      .update(curriculumCourse)
      .set({ isActive: nextActive })
      .where(eq(curriculumCourse.ccId, ccId));

    await recordAudit(
      {
        userId: session.userId,
        action: nextActive === 1 ? "reactivate" : "deactivate",
        entityName: "curriculum_course",
        entityId: ccId,
        oldValue: { isActive: rows[0].isActive === 1 },
        newValue: { isActive: nextActive === 1 },
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(
    returnTo,
    `Curriculum subject ${nextActive === 1 ? "restored" : "deactivated"}.`,
  );
}

/** The weeks of one year, for the docbook: theory for the year, practical training for each subject. */
export async function saveCurriculumWeeks(formData: FormData) {
  const session = await requireCurriculumTask("curriculum.curriculum.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/builder");
  const programmeId = Number(formData.get("programmeId"));
  const yearNo = Number(formData.get("yearNo"));
  const courses = await db
    .select({ ccId: curriculumCourse.ccId, title: course.title })
    .from(curriculumCourse)
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(and(eq(curriculumCourse.programmeId, programmeId || 0), eq(curriculumCourse.yearNo, yearNo || 0), eq(curriculumCourse.isActive, 1)));
  if (courses.length === 0) err(returnTo, "There is no subject in this year.");
  await assertCurriculumEntryInScope(session, "curriculum.curriculum.edit", courses[0].ccId, returnTo);

  const read = (name: string, label: string): string | null => {
    const text = String(formData.get(name) ?? "").trim();
    if (text === "") return null;
    const n = Number(text);
    if (!Number.isFinite(n) || n < 0 || n > 60 || Math.round(n * 2) !== n * 2) err(returnTo, `${label}: enter the weeks from 0 to 60, in halves.`);
    return n.toFixed(1);
  };
  const theoryWeeks = read("theory", "Theory");
  const practical = courses.filter((x) => formData.has(`weeks_${x.ccId}`)).map((x) => ({ ccId: x.ccId, practicalWeeks: read(`weeks_${x.ccId}`, x.title) }));
  try {
    await withTransaction(async (tx) => {
      const before = await getProgrammeWeeks(programmeId, tx);
      await tx.insert(curriculumYearWeeks).values({ programmeId, yearNo, theoryWeeks }).onDuplicateKeyUpdate({ set: { theoryWeeks } });
      for (const x of practical) await tx.insert(curriculumWeeks).values(x).onDuplicateKeyUpdate({ set: { practicalWeeks: x.practicalWeeks } });
      await recordAudit(
        { userId: session.userId, action: "update", entityName: "curriculum_weeks", entityId: `${programmeId}:${yearNo}`, oldValue: before, newValue: { theoryWeeks, practical } },
        tx,
      );
    });
  } catch (error) {
    if (isPendingMigration(error)) err(returnTo, "The database change for the docbook (73) has not been run yet.");
    throw error;
  }
  revalidateCurriculumPaths();
  ok(returnTo, "Weeks saved.");
}

export async function saveCurriculumHours(formData: FormData) {
  const session = await requireCurriculumTask("curriculum.curriculum.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/builder");
  const ccId = Number(formData.get("ccId"));
  if (!Number.isInteger(ccId) || ccId <= 0) {
    err(returnTo, "Invalid curriculum subject reference.");
  }
  await assertCurriculumEntryInScope(session, "curriculum.curriculum.edit", ccId, returnTo);

  const [ccRows, hourComponents, existingHours] = await Promise.all([
    db
      .select()
      .from(curriculumCourse)
      .where(eq(curriculumCourse.ccId, ccId))
      .limit(1),
    getMaster("hour_component"),
    db.select().from(curriculumHours).where(eq(curriculumHours.ccId, ccId)),
  ]);
  if (ccRows.length === 0) err(returnTo, "Curriculum subject not found.");

  const oldMap: Record<string, number> = {};
  for (const h of existingHours) {
    oldMap[String(h.componentId)] = h.recommendedHours;
  }

  const updates: Array<{ componentId: number; label: string; recommendedHours: number }> = [];
  for (const comp of hourComponents) {
    const raw = formData.get(`hours_${comp.valueId}`);
    if (raw === null) continue;
    const str = String(raw).trim();
    const val = str === "" ? 0 : Number(str);
    if (!Number.isInteger(val) || val < 0 || val > 10000) {
      err(returnTo, `Recommended hours for '${comp.label}' must be an integer between 0 and 10000.`);
    }
    updates.push({
      componentId: comp.valueId,
      label: comp.label,
      recommendedHours: val,
    });
  }

  const newMap: Record<string, number> = { ...oldMap };
  for (const u of updates) {
    newMap[String(u.componentId)] = u.recommendedHours;
  }

  await withTransaction(async (tx) => {
    for (const u of updates) {
      await tx
        .insert(curriculumHours)
        .values({
          ccId,
          componentId: u.componentId,
          recommendedHours: u.recommendedHours,
          createdBy: session.userId,
        })
        .onDuplicateKeyUpdate({
          set: { recommendedHours: sql`VALUES(recommended_hours)` },
        });
    }

    await recordAudit(
      {
        userId: session.userId,
        action: "update",
        entityName: "curriculum_hours",
        entityId: ccId,
        oldValue: oldMap,
        newValue: newMap,
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(returnTo, "Recommended hours saved.");
}

const assessmentSchema = z
  .object({
    ccId: z.coerce.number().int().positive("Curriculum entry is required"),
    examTypeId: z.coerce.number().int().positive("Exam type is required"),
    maxMarks: z.coerce.number().int().min(0, "Max marks must be >= 0").max(5000),
    passMarks: z.coerce.number().int().min(0, "Pass marks must be >= 0").max(5000),
    sortOrder: z.coerce.number().int().min(-1000).max(10000),
  })
  .refine((d) => d.passMarks <= d.maxMarks, {
    message: "Pass marks cannot exceed maximum marks.",
    path: ["passMarks"],
  });

export async function createAssessmentComponent(formData: FormData) {
  const session = await requireCurriculumTask("curriculum.curriculum.add");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/builder");

  const parsed = assessmentSchema.safeParse({
    ccId: formData.get("ccId"),
    examTypeId: formData.get("examTypeId"),
    maxMarks: formData.get("maxMarks") ?? 0,
    passMarks: formData.get("passMarks") ?? 0,
    sortOrder: formData.get("sortOrder") ?? 10,
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid assessment component");
  }
  await assertCurriculumEntryInScope(session, "curriculum.curriculum.add", parsed.data.ccId, returnTo);

  const examTypeRows = await db
    .select({ name: examType.name })
    .from(examType)
    .where(eq(examType.examTypeId, parsed.data.examTypeId))
    .limit(1);
  if (examTypeRows.length === 0) err(returnTo, "Selected exam type not found.");
  const examTypeName = examTypeRows[0].name;

  try {
    await withTransaction(async (tx) => {
      const existing = await tx
        .select()
        .from(assessmentComponent)
        .where(
          and(
            eq(assessmentComponent.ccId, parsed.data.ccId),
            eq(assessmentComponent.examTypeId, parsed.data.examTypeId),
          ),
        )
        .limit(1);

      if (existing.length > 0 && existing[0].isActive === 0) {
        const prev = existing[0];
        await tx
          .update(assessmentComponent)
          .set({
            maxMarks: parsed.data.maxMarks,
            passMarks: parsed.data.passMarks,
            sortOrder: parsed.data.sortOrder,
            isActive: 1,
          })
          .where(eq(assessmentComponent.componentId, prev.componentId));

        await recordAudit(
          {
            userId: session.userId,
            action: "reactivate",
            entityName: "assessment_component",
            entityId: prev.componentId,
            oldValue: { isActive: false, maxMarks: prev.maxMarks, passMarks: prev.passMarks },
            newValue: {
              isActive: true,
              maxMarks: parsed.data.maxMarks,
              passMarks: parsed.data.passMarks,
              sortOrder: parsed.data.sortOrder,
            },
          },
          tx,
        );
        return;
      }

      const [res] = await tx.insert(assessmentComponent).values({
        ccId: parsed.data.ccId,
        examTypeId: parsed.data.examTypeId,
        maxMarks: parsed.data.maxMarks,
        passMarks: parsed.data.passMarks,
        sortOrder: parsed.data.sortOrder,
        isActive: 1,
        createdBy: session.userId,
      });

      await recordAudit(
        {
          userId: session.userId,
          action: "create",
          entityName: "assessment_component",
          entityId: Number(res.insertId),
          newValue: parsed.data,
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err(
        returnTo,
        `Assessment component '${examTypeName}' already exists for this subject.`,
      );
    }
    throw error;
  }

  revalidateCurriculumPaths();
  ok(returnTo, `Assessment component '${examTypeName}' saved.`);
}

export async function updateAssessmentComponent(formData: FormData) {
  const session = await requireCurriculumTask("curriculum.curriculum.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/builder");
  const componentId = Number(formData.get("componentId"));
  if (!Number.isInteger(componentId) || componentId <= 0) {
    err(returnTo, "Invalid assessment component identifier.");
  }

  const existing = await db
    .select()
    .from(assessmentComponent)
    .where(eq(assessmentComponent.componentId, componentId))
    .limit(1);
  if (existing.length === 0) err(returnTo, "Assessment component not found.");
  const oldRow = existing[0];
  await assertCurriculumEntryInScope(session, "curriculum.curriculum.edit", oldRow.ccId, returnTo);

  const parsed = assessmentSchema.safeParse({
    ccId: oldRow.ccId,
    examTypeId: formData.get("examTypeId"),
    maxMarks: formData.get("maxMarks") ?? 0,
    passMarks: formData.get("passMarks") ?? 0,
    sortOrder: formData.get("sortOrder") ?? oldRow.sortOrder,
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid assessment component");
  }

  const examTypeRows = await db
    .select({ name: examType.name })
    .from(examType)
    .where(eq(examType.examTypeId, parsed.data.examTypeId))
    .limit(1);
  if (examTypeRows.length === 0) err(returnTo, "Selected exam type not found.");
  const examTypeName = examTypeRows[0].name;

  const collision = await db
    .select({ componentId: assessmentComponent.componentId })
    .from(assessmentComponent)
    .where(
      and(
        eq(assessmentComponent.ccId, oldRow.ccId),
        eq(assessmentComponent.examTypeId, parsed.data.examTypeId),
      ),
    );
  if (collision.some((c) => c.componentId !== componentId)) {
    err(returnTo, `Component '${examTypeName}' already exists for this subject.`);
  }

  try {
    await withTransaction(async (tx) => {
      await tx
        .update(assessmentComponent)
        .set({
          examTypeId: parsed.data.examTypeId,
          maxMarks: parsed.data.maxMarks,
          passMarks: parsed.data.passMarks,
          sortOrder: parsed.data.sortOrder,
        })
        .where(eq(assessmentComponent.componentId, componentId));

      await recordAudit(
        {
          userId: session.userId,
          action: "update",
          entityName: "assessment_component",
          entityId: componentId,
          oldValue: {
            examTypeId: oldRow.examTypeId,
            maxMarks: oldRow.maxMarks,
            passMarks: oldRow.passMarks,
            sortOrder: oldRow.sortOrder,
          },
          newValue: {
            examTypeId: parsed.data.examTypeId,
            maxMarks: parsed.data.maxMarks,
            passMarks: parsed.data.passMarks,
            sortOrder: parsed.data.sortOrder,
          },
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err(returnTo, `Component '${examTypeName}' already exists for this subject.`);
    }
    throw error;
  }

  revalidateCurriculumPaths();
  ok(returnTo, `Assessment component '${examTypeName}' updated.`);
}

export async function toggleAssessmentComponentActive(formData: FormData) {
  const session = await requirePermission("curriculum.curriculum.deactivate");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/builder");
  const componentId = Number(formData.get("componentId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;

  if (!Number.isInteger(componentId) || componentId <= 0) {
    err(returnTo, "Invalid assessment component identifier.");
  }

  const rows = await db
    .select({ name: examType.name, isActive: assessmentComponent.isActive })
    .from(assessmentComponent)
    .innerJoin(examType, eq(assessmentComponent.examTypeId, examType.examTypeId))
    .where(eq(assessmentComponent.componentId, componentId))
    .limit(1);
  if (rows.length === 0) err(returnTo, "Assessment component not found.");
  const componentName = rows[0].name;

  await withTransaction(async (tx) => {
    await tx
      .update(assessmentComponent)
      .set({ isActive: nextActive })
      .where(eq(assessmentComponent.componentId, componentId));

    await recordAudit(
      {
        userId: session.userId,
        action: nextActive === 1 ? "reactivate" : "deactivate",
        entityName: "assessment_component",
        entityId: componentId,
        oldValue: { isActive: rows[0].isActive === 1 },
        newValue: { isActive: nextActive === 1 },
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(
    returnTo,
    `Assessment component '${componentName}' ${nextActive === 1 ? "restored" : "deactivated"}.`,
  );
}

// =============================================================================
// 3. GRADE SCALE, DIVISION RULES & EXAM TYPES
// =============================================================================

const gradeBandSchema = z
  .object({
    minPct: z.coerce.number().min(0, "Min % must be >= 0").max(100, "Min % must be <= 100"),
    maxPct: z.coerce.number().min(0, "Max % must be >= 0").max(100, "Max % must be <= 100"),
    grade: z.string().trim().min(1, "Grade label is required").max(10),
    gradePoint: z
      .string()
      .trim()
      .optional()
      .transform((v) => (v && v.length > 0 ? Number(v) : null))
      .refine(
        (v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 10),
        "Grade point must be between 0 and 10",
      ),
  })
  .refine((d) => d.minPct <= d.maxPct, {
    message: "Minimum percentage cannot exceed maximum percentage.",
    path: ["minPct"],
  });

export async function createGradeScaleBand(formData: FormData) {
  const session = await requirePermission("curriculum.grade_scale.add");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/grading");

  const parsed = gradeBandSchema.safeParse({
    minPct: formData.get("minPct"),
    maxPct: formData.get("maxPct"),
    grade: String(formData.get("grade") ?? "").toUpperCase(),
    gradePoint: emptyToNull(formData.get("gradePoint")) ?? "",
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid grade scale band");
  }

  const existing = await db.select().from(gradeScale).where(eq(gradeScale.isActive, 1));
  const simulated = [
    ...existing.map((r) => ({
      gradeId: r.gradeId,
      minPct: Number(r.minPct),
      maxPct: Number(r.maxPct),
      grade: r.grade,
      gradePoint: r.gradePoint != null ? Number(r.gradePoint) : null,
      isActive: true,
    })),
    {
      minPct: parsed.data.minPct,
      maxPct: parsed.data.maxPct,
      grade: parsed.data.grade,
      gradePoint: parsed.data.gradePoint,
      isActive: true,
    },
  ];
  const check = validateGradeScale(simulated);
  if (!check.valid) {
    err(returnTo, check.errors[0] ?? "Grade scale validation failed");
  }

  await withTransaction(async (tx) => {
    const [res] = await tx.insert(gradeScale).values({
      minPct: parsed.data.minPct.toFixed(2),
      maxPct: parsed.data.maxPct.toFixed(2),
      grade: parsed.data.grade,
      gradePoint:
        parsed.data.gradePoint != null ? parsed.data.gradePoint.toFixed(2) : null,
      isActive: 1,
      createdBy: session.userId,
    });

    await recordAudit(
      {
        userId: session.userId,
        action: "create",
        entityName: "grade_scale",
        entityId: Number(res.insertId),
        newValue: parsed.data,
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(
    returnTo,
    `Grade band '${parsed.data.grade}' (${parsed.data.minPct}%–${parsed.data.maxPct}%) added.`,
  );
}

export async function updateGradeScaleBand(formData: FormData) {
  const session = await requirePermission("curriculum.grade_scale.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/grading");
  const gradeId = Number(formData.get("gradeId"));
  if (!Number.isInteger(gradeId) || gradeId <= 0) err(returnTo, "Invalid grade band ID.");

  const parsed = gradeBandSchema.safeParse({
    minPct: formData.get("minPct"),
    maxPct: formData.get("maxPct"),
    grade: String(formData.get("grade") ?? "").toUpperCase(),
    gradePoint: emptyToNull(formData.get("gradePoint")) ?? "",
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid grade scale band");
  }

  const allRows = await db.select().from(gradeScale);
  const oldRow = allRows.find((r) => r.gradeId === gradeId);
  if (!oldRow) err(returnTo, "Grade scale band not found.");

  const simulated = allRows.map((r) =>
    r.gradeId === gradeId
      ? {
          gradeId: r.gradeId,
          minPct: parsed.data.minPct,
          maxPct: parsed.data.maxPct,
          grade: parsed.data.grade,
          gradePoint: parsed.data.gradePoint,
          isActive: r.isActive === 1,
        }
      : {
          gradeId: r.gradeId,
          minPct: Number(r.minPct),
          maxPct: Number(r.maxPct),
          grade: r.grade,
          gradePoint: r.gradePoint != null ? Number(r.gradePoint) : null,
          isActive: r.isActive === 1,
        },
  );
  const check = validateGradeScale(simulated);
  if (!check.valid) {
    err(returnTo, check.errors[0] ?? "Grade scale validation failed");
  }

  await withTransaction(async (tx) => {
    await tx
      .update(gradeScale)
      .set({
        minPct: parsed.data.minPct.toFixed(2),
        maxPct: parsed.data.maxPct.toFixed(2),
        grade: parsed.data.grade,
        gradePoint:
          parsed.data.gradePoint != null ? parsed.data.gradePoint.toFixed(2) : null,
      })
      .where(eq(gradeScale.gradeId, gradeId));

    await recordAudit(
      {
        userId: session.userId,
        action: "update",
        entityName: "grade_scale",
        entityId: gradeId,
        oldValue: {
          minPct: Number(oldRow.minPct),
          maxPct: Number(oldRow.maxPct),
          grade: oldRow.grade,
          gradePoint: oldRow.gradePoint != null ? Number(oldRow.gradePoint) : null,
        },
        newValue: parsed.data,
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(returnTo, `Grade band '${parsed.data.grade}' updated.`);
}

export async function toggleGradeScaleActive(formData: FormData) {
  const session = await requirePermission("curriculum.grade_scale.deactivate");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/grading");
  const gradeId = Number(formData.get("gradeId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;

  if (!Number.isInteger(gradeId) || gradeId <= 0) err(returnTo, "Invalid grade band ID.");

  const allRows = await db.select().from(gradeScale);
  const target = allRows.find((r) => r.gradeId === gradeId);
  if (!target) err(returnTo, "Grade scale band not found.");

  if (nextActive === 1) {
    const simulated = allRows.map((r) => ({
      gradeId: r.gradeId,
      minPct: Number(r.minPct),
      maxPct: Number(r.maxPct),
      grade: r.grade,
      gradePoint: r.gradePoint != null ? Number(r.gradePoint) : null,
      isActive: r.gradeId === gradeId ? true : r.isActive === 1,
    }));
    const check = validateGradeScale(simulated);
    if (!check.valid) {
      err(returnTo, `Cannot restore: ${check.errors[0]}`);
    }
  }

  await withTransaction(async (tx) => {
    await tx
      .update(gradeScale)
      .set({ isActive: nextActive })
      .where(eq(gradeScale.gradeId, gradeId));

    await recordAudit(
      {
        userId: session.userId,
        action: nextActive === 1 ? "reactivate" : "deactivate",
        entityName: "grade_scale",
        entityId: gradeId,
        oldValue: { isActive: target.isActive === 1 },
        newValue: { isActive: nextActive === 1 },
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(
    returnTo,
    `Grade band '${target.grade}' ${nextActive === 1 ? "restored" : "deactivated"}.`,
  );
}

const divisionRuleSchema = z.object({
  minPct: z.coerce.number().min(0, "Min % must be >= 0").max(100, "Min % must be <= 100"),
  label: z.string().trim().min(1, "Division label is required").max(100),
});

export async function createDivisionRule(formData: FormData) {
  const session = await requirePermission("curriculum.division_rule.add");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/grading");

  const parsed = divisionRuleSchema.safeParse({
    minPct: formData.get("minPct"),
    label: formData.get("label"),
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid division rule");
  }

  const existing = await db.select().from(divisionRule).where(eq(divisionRule.isActive, 1));
  const check = validateDivisionRules([
    ...existing.map((r) => ({
      ruleId: r.ruleId,
      minPct: Number(r.minPct),
      label: r.label,
      isActive: true,
    })),
    {
      minPct: parsed.data.minPct,
      label: parsed.data.label,
      isActive: true,
    },
  ]);
  if (!check.valid) {
    err(returnTo, check.errors[0] ?? "Invalid division rule");
  }

  try {
    await withTransaction(async (tx) => {
      const [res] = await tx.insert(divisionRule).values({
        minPct: parsed.data.minPct.toFixed(2),
        label: parsed.data.label,
        isActive: 1,
        createdBy: session.userId,
      });

      await recordAudit(
        {
          userId: session.userId,
          action: "create",
          entityName: "division_rule",
          entityId: Number(res.insertId),
          newValue: parsed.data,
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err(returnTo, `Division rule '${parsed.data.label}' already exists.`);
    }
    throw error;
  }

  revalidateCurriculumPaths();
  ok(returnTo, `Division rule '${parsed.data.label}' added.`);
}

export async function updateDivisionRule(formData: FormData) {
  const session = await requirePermission("curriculum.division_rule.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/grading");
  const ruleId = Number(formData.get("ruleId"));
  if (!Number.isInteger(ruleId) || ruleId <= 0) err(returnTo, "Invalid division rule ID.");

  const parsed = divisionRuleSchema.safeParse({
    minPct: formData.get("minPct"),
    label: formData.get("label"),
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid division rule");
  }

  const allRows = await db.select().from(divisionRule);
  const oldRow = allRows.find((r) => r.ruleId === ruleId);
  if (!oldRow) err(returnTo, "Division rule not found.");

  const check = validateDivisionRules(
    allRows.map((r) =>
      r.ruleId === ruleId
        ? {
            ruleId: r.ruleId,
            minPct: parsed.data.minPct,
            label: parsed.data.label,
            isActive: r.isActive === 1,
          }
        : {
            ruleId: r.ruleId,
            minPct: Number(r.minPct),
            label: r.label,
            isActive: r.isActive === 1,
          },
    ),
  );
  if (!check.valid) err(returnTo, check.errors[0] ?? "Invalid division rule");

  try {
    await withTransaction(async (tx) => {
      await tx
        .update(divisionRule)
        .set({
          minPct: parsed.data.minPct.toFixed(2),
          label: parsed.data.label,
        })
        .where(eq(divisionRule.ruleId, ruleId));

      await recordAudit(
        {
          userId: session.userId,
          action: "update",
          entityName: "division_rule",
          entityId: ruleId,
          oldValue: {
            minPct: Number(oldRow.minPct),
            label: oldRow.label,
          },
          newValue: parsed.data,
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err(returnTo, `Division rule '${parsed.data.label}' already exists.`);
    }
    throw error;
  }

  revalidateCurriculumPaths();
  ok(returnTo, `Division rule '${parsed.data.label}' updated.`);
}

export async function toggleDivisionRuleActive(formData: FormData) {
  const session = await requirePermission("curriculum.division_rule.deactivate");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/grading");
  const ruleId = Number(formData.get("ruleId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;

  if (!Number.isInteger(ruleId) || ruleId <= 0) err(returnTo, "Invalid division rule ID.");

  const allRows = await db.select().from(divisionRule);
  const target = allRows.find((r) => r.ruleId === ruleId);
  if (!target) err(returnTo, "Division rule not found.");

  if (nextActive === 1) {
    const check = validateDivisionRules(
      allRows.map((r) => ({
        ruleId: r.ruleId,
        minPct: Number(r.minPct),
        label: r.label,
        isActive: r.ruleId === ruleId ? true : r.isActive === 1,
      })),
    );
    if (!check.valid) err(returnTo, `Cannot restore: ${check.errors[0]}`);
  }

  await withTransaction(async (tx) => {
    await tx
      .update(divisionRule)
      .set({ isActive: nextActive })
      .where(eq(divisionRule.ruleId, ruleId));

    await recordAudit(
      {
        userId: session.userId,
        action: nextActive === 1 ? "reactivate" : "deactivate",
        entityName: "division_rule",
        entityId: ruleId,
        oldValue: { isActive: target.isActive === 1 },
        newValue: { isActive: nextActive === 1 },
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(
    returnTo,
    `Division rule '${target.label}' ${nextActive === 1 ? "restored" : "deactivated"}.`,
  );
}

const examTypeSchema = z.object({
  name: z.string().trim().min(1, "Exam type name is required").max(100),
  weightage: z
    .string()
    .trim()
    .optional()
    .transform((v) => (v && v.length > 0 ? Number(v) : null))
    .refine(
      (v) => v === null || (Number.isFinite(v) && v >= 0 && v <= 100),
      "Weightage must be between 0 and 100",
    ),
});

export async function createExamType(formData: FormData) {
  const session = await requirePermission("curriculum.exam_type.add");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/grading");

  const parsed = examTypeSchema.safeParse({
    name: formData.get("name"),
    weightage: emptyToNull(formData.get("weightage")) ?? "",
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid exam type");
  }

  try {
    await withTransaction(async (tx) => {
      const [res] = await tx.insert(examType).values({
        name: parsed.data.name,
        weightage:
          parsed.data.weightage != null ? parsed.data.weightage.toFixed(2) : null,
        isActive: 1,
        createdBy: session.userId,
      });

      await recordAudit(
        {
          userId: session.userId,
          action: "create",
          entityName: "exam_type",
          entityId: Number(res.insertId),
          newValue: parsed.data,
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err(returnTo, `Exam type '${parsed.data.name}' already exists.`);
    }
    throw error;
  }

  revalidateCurriculumPaths();
  ok(returnTo, `Exam type '${parsed.data.name}' created.`);
}

export async function updateExamType(formData: FormData) {
  const session = await requirePermission("curriculum.exam_type.edit");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/grading");
  const examTypeId = Number(formData.get("examTypeId"));
  if (!Number.isInteger(examTypeId) || examTypeId <= 0) err(returnTo, "Invalid exam type ID.");

  const parsed = examTypeSchema.safeParse({
    name: formData.get("name"),
    weightage: emptyToNull(formData.get("weightage")) ?? "",
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid exam type");
  }

  const rows = await db
    .select()
    .from(examType)
    .where(eq(examType.examTypeId, examTypeId))
    .limit(1);
  if (rows.length === 0) err(returnTo, "Exam type not found.");
  const oldRow = rows[0];

  try {
    await withTransaction(async (tx) => {
      await tx
        .update(examType)
        .set({
          name: parsed.data.name,
          weightage:
            parsed.data.weightage != null ? parsed.data.weightage.toFixed(2) : null,
        })
        .where(eq(examType.examTypeId, examTypeId));

      await recordAudit(
        {
          userId: session.userId,
          action: "update",
          entityName: "exam_type",
          entityId: examTypeId,
          oldValue: {
            name: oldRow.name,
            weightage: oldRow.weightage != null ? Number(oldRow.weightage) : null,
          },
          newValue: parsed.data,
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err(returnTo, `Exam type '${parsed.data.name}' already exists.`);
    }
    throw error;
  }

  revalidateCurriculumPaths();
  ok(returnTo, `Exam type '${parsed.data.name}' updated.`);
}

export async function toggleExamTypeActive(formData: FormData) {
  const session = await requirePermission("curriculum.exam_type.deactivate");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/curriculum/grading");
  const examTypeId = Number(formData.get("examTypeId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;

  if (!Number.isInteger(examTypeId) || examTypeId <= 0) err(returnTo, "Invalid exam type ID.");

  const rows = await db
    .select()
    .from(examType)
    .where(eq(examType.examTypeId, examTypeId))
    .limit(1);
  if (rows.length === 0) err(returnTo, "Exam type not found.");

  await withTransaction(async (tx) => {
    await tx
      .update(examType)
      .set({ isActive: nextActive })
      .where(eq(examType.examTypeId, examTypeId));

    await recordAudit(
      {
        userId: session.userId,
        action: nextActive === 1 ? "reactivate" : "deactivate",
        entityName: "exam_type",
        entityId: examTypeId,
        oldValue: { isActive: rows[0].isActive === 1 },
        newValue: { isActive: nextActive === 1 },
      },
      tx,
    );
  });

  revalidateCurriculumPaths();
  ok(
    returnTo,
    `Exam type '${rows[0].name}' ${nextActive === 1 ? "restored" : "deactivated"}.`,
  );
}
