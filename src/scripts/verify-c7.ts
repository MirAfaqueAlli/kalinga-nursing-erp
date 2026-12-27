import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { eq, inArray } from "drizzle-orm";

async function main() {
  const { db, pool } = await import("../db");
  const {
    batch,
    course,
    courseOffering,
    curriculumCourse,
    department,
    enrollment,
    institution,
    lessonPlan,
    permission,
    programme,
    section,
    student,
    studyMaterial,
    syllabusUnit,
    userAccount,
  } = await import("../db/schema");
  const { findFileLinks } = await import("../lib/file-access");
  const { listMaterials, listStudentSubjects, listStudentYears } = await import("../lib/materials");
  const { listPlannedTopics } = await import("../lib/lesson-plans");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const { getCurrentAcademicYear } = await import("../lib/structure");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let progId: number | null = null;
  let batchId: number | null = null;
  let secId: number | null = null;
  let courseId: number | null = null;
  let unitId: number | null = null;
  let ccId: number | null = null;
  let offeringId: number | null = null;
  let studentId: number | null = null;
  let userId: number | null = null;
  let enrollmentId: number | null = null;
  let planId: number | null = null;
  let materialId: number | null = null;

  try {
    console.log("1. Syncing permissions...");
    await syncPermissionsToDb({ force: true });

    const permRows = await db
      .select({ code: permission.code })
      .from(permission)
      .where(inArray(permission.code, ["assignments.lesson.view", "assignments.material.add"]));
    assert.equal(permRows.length, 2, "C7 Part B permissions must sync");

    const ay = await getCurrentAcademicYear();
    assert.ok(ay, "Active academic year required");
    const inst = (await db.select().from(institution).limit(1))[0];
    assert.ok(inst, "Institution required");

    console.log("2. Creating isolated Part B course offering, syllabus unit and student...");
    deptId = Number(
      (
        await db.insert(department).values({
          institutionId: inst.institutionId,
          name: `Verify C7B Dept ${suffix}`,
          isActive: 1,
        })
      )[0].insertId,
    );
    progId = Number(
      (
        await db.insert(programme).values({
          deptId,
          name: `Verify C7B Prog ${suffix}`,
          durationYears: 4,
          totalSemesters: 8,
          intakeSeats: 60,
          isActive: 1,
        })
      )[0].insertId,
    );
    batchId = Number(
      (
        await db.insert(batch).values({
          programmeId: progId,
          name: `2026-C7B-${suffix}`,
          startYear: 2026,
          endYear: 2030,
          isActive: 1,
        })
      )[0].insertId,
    );
    secId = Number(
      (
        await db.insert(section).values({
          batchId,
          name: "A",
          isActive: 1,
        })
      )[0].insertId,
    );
    courseId = Number(
      (
        await db.insert(course).values({
          code: `C7BC_${suffix}`,
          title: `Community Health Practice ${suffix}`,
          isActive: 1,
        })
      )[0].insertId,
    );
    unitId = Number(
      (
        await db.insert(syllabusUnit).values({
          courseId,
          unitNo: 1,
          title: `Unit 1: Home Visit & Care Plan ${suffix}`,
          hours: 12,
          isActive: 1,
        })
      )[0].insertId,
    );
    ccId = Number(
      (
        await db.insert(curriculumCourse).values({
          programmeId: progId,
          yearNo: 1,
          semesterNo: 1,
          courseId,
          isActive: 1,
        })
      )[0].insertId,
    );
    offeringId = Number(
      (
        await db.insert(courseOffering).values({
          ccId,
          batchId,
          ayId: ay.ayId,
          isActive: 1,
        })
      )[0].insertId,
    );

    userId = Number(
      (await db.insert(userAccount).values({ username: `c7b_${suffix}`, passwordHash: "none", status: "inactive" }))[0].insertId,
    );
    studentId = Number(
      (
        await db.insert(student).values({
          userId,
          admissionNo: `ADM_C7B_${suffix}`,
          name: `Student ${suffix}`,
          email: `student.${suffix}@example.test`,
          status: "active",
        })
      )[0].insertId,
    );
    enrollmentId = Number(
      (
        await db.insert(enrollment).values({
          studentId,
          batchId,
          ayId: ay.ayId,
          sectionId: secId,
          yearNo: 1,
          semesterNo: 1,
          rollNo: `R_${suffix}`,
          status: "active",
        })
      )[0].insertId,
    );

    console.log("3. Testing the topics of a lesson plan & study material visibility...");
    planId = Number(
      (
        await db.insert(lessonPlan).values({
          offeringId,
          unitId,
          topic: `Topic ${suffix}`,
          deliveredOn: "2026-12-02",
          status: "delivered",
          isActive: 1,
        })
      )[0].insertId,
    );

    const planned = (await listPlannedTopics([offeringId])).get(offeringId) ?? [];
    assert.deepEqual(planned.map((x) => [x.planId, x.taught, x.unit.unitId]), [[planId, true, unitId]]);

    const fileUrl = `/api/files/study-materials/mock-${suffix}.pdf`;
    materialId = Number(
      (await db.insert(studyMaterial).values({ offeringId, unitId, title: `Care Plan Template ${suffix}`, fileUrl }))[0].insertId,
    );
    const { materials } = await listMaterials([offeringId]);
    assert.deepEqual(materials.map((m) => [m.materialId, m.unitId, m.kind]), [[materialId, unitId, "pdf"]]);

    console.log("4. Testing what the student sees...");
    const years = await listStudentYears(userId);
    assert.deepEqual(years.map((y) => [y.batchId, y.ayId]), [[batchId, ay.ayId]]);
    assert.deepEqual((await listStudentSubjects(years[0])).map((x) => x.offeringId), [offeringId]);
    assert.equal((await findFileLinks("study-materials", fileUrl, userId)).length, 1, "own subject");
    assert.equal((await findFileLinks("study-materials", fileUrl, 0)).length, 0, "somebody else");
    await db.update(studyMaterial).set({ isActive: 0 }).where(eq(studyMaterial.materialId, materialId));
    assert.equal((await findFileLinks("study-materials", fileUrl, userId)).length, 0, "switched off");

    console.log("C7 Part B verification PASSED all assertions.");
  } finally {
    if (materialId) {
      await db.delete(studyMaterial).where(eq(studyMaterial.materialId, materialId));
    }
    if (planId) {
      await db.delete(lessonPlan).where(eq(lessonPlan.planId, planId));
    }
    if (enrollmentId) {
      await db.delete(enrollment).where(eq(enrollment.enrollmentId, enrollmentId));
    }
    if (studentId) {
      await db.delete(student).where(eq(student.studentId, studentId));
    }
    if (userId) {
      await db.delete(userAccount).where(eq(userAccount.userId, userId));
    }
    if (offeringId) {
      await db
        .delete(courseOffering)
        .where(eq(courseOffering.offeringId, offeringId));
    }
    if (ccId) {
      await db.delete(curriculumCourse).where(eq(curriculumCourse.ccId, ccId));
    }
    if (unitId) {
      await db.delete(syllabusUnit).where(eq(syllabusUnit.unitId, unitId));
    }
    if (courseId) {
      await db.delete(course).where(eq(course.courseId, courseId));
    }
    if (secId) {
      await db.delete(section).where(eq(section.sectionId, secId));
    }
    if (batchId) {
      await db.delete(batch).where(eq(batch.batchId, batchId));
    }
    if (progId) {
      await db.delete(programme).where(eq(programme.programmeId, progId));
    }
    if (deptId) {
      await db.delete(department).where(eq(department.deptId, deptId));
    }
    await pool.end();
  }
}

main().catch((err) => {
  console.error("C7 Part B verification failed:", err);
  process.exit(1);
});
