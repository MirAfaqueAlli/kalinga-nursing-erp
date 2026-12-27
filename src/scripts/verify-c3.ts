import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { eq } from "drizzle-orm";

async function main() {
  const { db, pool } = await import("../db");
  const {
    assessmentComponent,
    course,
    curriculumCourse,
    curriculumHours,
    department,
    divisionRule,
    examType,
    gradeScale,
    institution,
    masterType,
    masterValue,
    programme,
  } = await import("../db/schema");
  const {
    getCurriculum,
    getDivisionRules,
    getExamTypes,
    getGradeScale,
  } = await import("../lib/curriculum");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let progId: number | null = null;
  let courseId: number | null = null;
  let ccId: number | null = null;
  let customCompId: number | null = null;

  try {
    // 1. Sync new curriculum.* permissions
    await syncPermissionsToDb({ force: true });

    // 2. Verify grading tables
    const grades = await getGradeScale();
    assert.ok(grades.items.length > 0, "Expected seeded grade_scale rows");
    assert.equal(grades.validation.valid, true, "Seeded grade scale should have no overlaps");

    const divisions = await getDivisionRules();
    assert.ok(divisions.items.length > 0, "Expected seeded division_rule rows");

    const exams = await getExamTypes();
    assert.ok(exams.length > 0, "Expected seeded exam_type rows");
    await db.select({ isActive: examType.isActive }).from(examType).limit(1);
    await db.select({ isActive: gradeScale.isActive }).from(gradeScale).limit(1);
    await db.select({ isActive: divisionRule.isActive }).from(divisionRule).limit(1);

    // 3. Create temp programme, custom hour_component, course, placement, hours & assessment
    const instRows = await db.select().from(institution).limit(1);
    const instId = instRows[0]?.institutionId;
    assert.ok(instId, "Expected institution");

    const [hcType] = await db
      .select()
      .from(masterType)
      .where(eq(masterType.code, "hour_component"))
      .limit(1);
    assert.ok(hcType, "Expected hour_component master type");

    const [ctType] = await db
      .select()
      .from(masterType)
      .where(eq(masterType.code, "course_type"))
      .limit(1);
    assert.ok(ctType, "Expected course_type master type");

    const [courseTypeVal] = await db
      .select()
      .from(masterValue)
      .where(eq(masterValue.masterTypeId, ctType.masterTypeId))
      .limit(1);

    const hcRes = await db.insert(masterValue).values({
      masterTypeId: hcType.masterTypeId,
      code: `c3_sim_${suffix}`,
      label: `Simulation ${suffix}`,
      sortOrder: 90,
      isActive: 1,
    });
    customCompId = Number(hcRes[0].insertId);

    const dRes = await db.insert(department).values({
      institutionId: instId,
      name: `C3 Verify Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(dRes[0].insertId);

    const pRes = await db.insert(programme).values({
      deptId,
      name: `C3 Verify BSc ${suffix}`,
      durationYears: 4,
      totalSemesters: 8,
      intakeSeats: 40,
      isActive: 1,
    });
    progId = Number(pRes[0].insertId);

    const cRes = await db.insert(course).values({
      code: `C3TEST-${suffix.toUpperCase()}`,
      title: `Verify Anatomy ${suffix}`,
      courseTypeId: courseTypeVal?.valueId ?? null,
      credits: "5.00",
      isActive: 1,
    });
    courseId = Number(cRes[0].insertId);

    const ccRes = await db.insert(curriculumCourse).values({
      programmeId: progId,
      courseId,
      yearNo: 1,
      semesterNo: null,
      isElective: 0,
      sortOrder: 10,
      isActive: 1,
    });
    ccId = Number(ccRes[0].insertId);

    const hcVals = await db
      .select()
      .from(masterValue)
      .where(eq(masterValue.masterTypeId, hcType.masterTypeId));
    const theoryVal = hcVals.find((v) => v.code === "theory");
    const pracVal = hcVals.find((v) => v.code === "practical");
    assert.ok(theoryVal && pracVal);

    await db.insert(curriculumHours).values([
      { ccId, componentId: theoryVal.valueId, recommendedHours: 90 },
      { ccId, componentId: pracVal.valueId, recommendedHours: 30 },
      { ccId, componentId: customCompId, recommendedHours: 15 },
    ]);

    await db.insert(assessmentComponent).values([
      { ccId, examTypeId: exams[0]!.examTypeId, maxMarks: 25, passMarks: 12, sortOrder: 10, isActive: 1 },
      { ccId, examTypeId: exams[1]!.examTypeId, maxMarks: 75, passMarks: 38, sortOrder: 20, isActive: 1 },
    ]);

    // 4. Verify getCurriculum(programmeId, yearNo)
    const year1 = await getCurriculum(progId, 1);
    assert.ok(year1);
    assert.equal(year1.years.length, 1);
    assert.equal(year1.years[0].totalHours, 135);
    assert.equal(year1.years[0].totalMaxMarks, 100);
    assert.ok(
      year1.hourComponents.some((hc) => hc.valueId === customCompId),
      "Custom hour_component from masters must dynamically appear in getCurriculum()",
    );

    const full = await getCurriculum(progId);
    assert.ok(full);
    assert.equal(full.years.length, 4);
    assert.equal(full.grandTotals.totalHours, 135);
    assert.equal(full.grandTotals.totalMaxMarks, 100);

    console.log("C3 LIVE DB AUDIT PASSED SUCCESSFULLY!");
  } finally {
    if (ccId) {
      await db.delete(assessmentComponent).where(eq(assessmentComponent.ccId, ccId));
      await db.delete(curriculumHours).where(eq(curriculumHours.ccId, ccId));
      await db.delete(curriculumCourse).where(eq(curriculumCourse.ccId, ccId));
    }
    if (courseId) await db.delete(course).where(eq(course.courseId, courseId));
    if (progId) await db.delete(programme).where(eq(programme.programmeId, progId));
    if (deptId) await db.delete(department).where(eq(department.deptId, deptId));
    if (customCompId) {
      await db.delete(masterValue).where(eq(masterValue.valueId, customCompId));
    }
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
