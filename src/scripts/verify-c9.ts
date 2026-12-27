import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";

async function main() {
  const { db, pool, withTransaction } = await import("../db");
  const {
    attendanceRecord,
    attendanceSession,
    attendanceSummary,
    auditLog,
    batch,
    course,
    courseOffering,
    curriculumCourse,
    curriculumHours,
    department,
    designation,
    enrollment,
    institution,
    permission,
    programme,
    section,
    staff,
    student,
    studentHours,
  } = await import("../db/schema");
  const { ensureCoreDocbookSectionsRegistered } = await import(
    "../components/docbook/sections"
  );
  const { getDocbookSections } = await import("../lib/docbook-registry");
  const { createAttendanceSession, saveAttendanceRecords } = await import(
    "../lib/attendance"
  );
  const {
    getHoursReport,
    recomputeStudentHoursFromSessions,
    saveOldHours,
  } = await import("../lib/hours");
  const { getMaster } = await import("../lib/masters");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const { getCurrentAcademicYear } = await import("../lib/structure");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let progId: number | null = null;
  let batchId: number | null = null;
  let secId: number | null = null;
  let desigId: number | null = null;
  let staffId: number | null = null;
  let courseId: number | null = null;
  let ccId: number | null = null;
  let offeringId: number | null = null;
  let student1Id: number | null = null;
  let student2Id: number | null = null;
  let enr1Id: number | null = null;
  let enr2Id: number | null = null;
  let session1Id: number | null = null;
  let session2Id: number | null = null;
  let createdManualHourId: number | null = null;

  try {
    await syncPermissionsToDb({ force: true });
    const perms = await db
      .select({ code: permission.code })
      .from(permission)
      .where(
        inArray(permission.code, [
          "hours.record.view",
          "hours.record.edit",
          "hours.summary.recompute",
        ]),
      );
    assert.equal(perms.length, 3, "All 3 C9 hours permissions must exist in DB");

    ensureCoreDocbookSectionsRegistered();
    const readySections = getDocbookSections({ readyOnly: true });
    const hoursSection = readySections.find((s) => s.key === "subject_hours");
    assert.ok(hoursSection, "Docbook section 'subject_hours' must be marked ready");
    assert.equal(hoursSection.order, 5);

    const [ay, instRows, hourComps] = await Promise.all([
      getCurrentAcademicYear(),
      db.select().from(institution).limit(1),
      getMaster("hour_component"),
    ]);
    assert.ok(ay, "Current academic year must exist");
    assert.ok(instRows.length > 0, "Institution must exist");
    const theoryComp = hourComps.find((c) => c.code === "theory");
    const practicalComp = hourComps.find((c) => c.code === "practical");
    assert.ok(theoryComp && practicalComp, "hour_component masters theory & practical required");

    const [deptRes] = await db.insert(department).values({
      institutionId: instRows[0].institutionId,
      name: `C9 Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(deptRes.insertId);

    const [progRes] = await db.insert(programme).values({
      deptId,
      name: `B.Sc C9 ${suffix}`,
      durationYears: 1,
      totalSemesters: 2,
      intakeSeats: 40,
      isActive: 1,
    });
    progId = Number(progRes.insertId);

    const [batchRes] = await db.insert(batch).values({
      programmeId: progId,
      startYear: 2026,
      endYear: 2027,
      name: `Batch C9-${suffix}`,
      isActive: 1,
    });
    batchId = Number(batchRes.insertId);

    const [secRes] = await db.insert(section).values({
      batchId,
      name: "A",
      capacity: 40,
      isActive: 1,
    });
    secId = Number(secRes.insertId);

    const [desigRes] = await db.insert(designation).values({
      title: `C9 Tutor ${suffix}`,
      category: "teaching",
      isActive: 1,
    });
    desigId = Number(desigRes.insertId);

    const [staffRes] = await db.insert(staff).values({
      deptId,
      designationId: desigId,
      employeeCode: `EMP9-${suffix}`,
      name: `Tutor C9 ${suffix}`,
      staffType: "teaching",
      status: "active",
    });
    staffId = Number(staffRes.insertId);

    const [courseRes] = await db.insert(course).values({
      code: `C9-${suffix}`,
      title: `Anatomy & Physiology ${suffix}`,
      isActive: 1,
    });
    courseId = Number(courseRes.insertId);

    const [ccRes] = await db.insert(curriculumCourse).values({
      programmeId: progId,
      courseId,
      yearNo: 1,
      semesterNo: 1,
      isActive: 1,
    });
    ccId = Number(ccRes.insertId);

    await db.insert(curriculumHours).values([
      { ccId, componentId: theoryComp.valueId, recommendedHours: 40 },
      { ccId, componentId: practicalComp.valueId, recommendedHours: 20 },
    ]);

    const [offRes] = await db.insert(courseOffering).values({
      ccId,
      batchId,
      ayId: ay.ayId,
      coordinatorStaffId: staffId,
      isActive: 1,
    });
    offeringId = Number(offRes.insertId);

    const [st1Res] = await db.insert(student).values({
      admissionNo: `C9ADM1-${suffix}`,
      name: `Kiran ${suffix}`,
      status: "active",
    });
    student1Id = Number(st1Res.insertId);

    const [st2Res] = await db.insert(student).values({
      admissionNo: `C9ADM2-${suffix}`,
      name: `Meera ${suffix}`,
      status: "active",
    });
    student2Id = Number(st2Res.insertId);

    const [e1Res] = await db.insert(enrollment).values({
      studentId: student1Id,
      batchId,
      ayId: ay.ayId,
      sectionId: secId,
      yearNo: 1,
      semesterNo: 1,
      rollNo: `R1-${suffix}`,
      status: "active",
    });
    enr1Id = Number(e1Res.insertId);

    const [e2Res] = await db.insert(enrollment).values({
      studentId: student2Id,
      batchId,
      ayId: ay.ayId,
      sectionId: secId,
      yearNo: 1,
      semesterNo: 1,
      rollNo: `R2-${suffix}`,
      status: "active",
    });
    enr2Id = Number(e2Res.insertId);

    // 1. Save C8 theory attendance (1.5h) -> auto syncs to student_hours
    const s1 = await createAttendanceSession({
      offeringId,
      sectionId: secId,
      sessionDate: "2026-12-06",
      startTime: "09:00:00",
      endTime: "10:30:00",
      durationHours: 1.5,
      takenByStaffId: staffId,
      sessionTypeCode: "theory",
    });
    session1Id = s1.sessionId;
    await saveAttendanceRecords({
      sessionId: session1Id,
      records: [
        { enrollmentId: enr1Id, statusCode: "present" },
        { enrollmentId: enr2Id, statusCode: "absent" },
      ],
      actorUserId: null,
      bypassInitialPastDateLock: true,
    });

    // Save C8 practical attendance (2.0h) -> auto syncs practical component
    const s2 = await createAttendanceSession({
      offeringId,
      sectionId: secId,
      sessionDate: "2026-12-06",
      startTime: "11:00:00",
      endTime: "13:00:00",
      durationHours: 2,
      takenByStaffId: staffId,
      sessionTypeCode: "practical",
    });
    session2Id = s2.sessionId;
    await saveAttendanceRecords({
      sessionId: session2Id,
      records: [
        { enrollmentId: enr1Id, statusCode: "present" },
        { enrollmentId: enr2Id, statusCode: "present" },
      ],
      actorUserId: null,
      bypassInitialPastDateLock: true,
    });

    // Idempotency check: re-run recompute from raw sessions -> student 1 stays 1.5h + 2.0h
    await recomputeStudentHoursFromSessions({ enrollmentIds: [enr1Id, enr2Id], ccId });

    const rep1 = await getHoursReport(enr1Id);
    assert.ok(rep1, "getHoursReport(enrollmentId) must resolve");
    assert.equal(rep1.years[0].subjects[0].theory.obtainedHours, 1.5);
    assert.equal(rep1.years[0].subjects[0].practical.obtainedHours, 2);
    assert.equal(rep1.grandTotals.totalRecommendedHours, 60);
    assert.equal(rep1.grandTotals.totalObtainedHours, 3.5);
    assert.equal(rep1.grandTotals.totalShortfallHours, 56.5);
    assert.ok(rep1.years[0].clinicalAndInternship, "Final year clinical placeholder must exist");

    // 2. Hours from before the ERP are kept apart and added on top, also after a recompute
    const old = (enrollmentId: number, hours: number, was: number) =>
      withTransaction((tx) =>
        saveOldHours(
          {
            entries: [{ enrollmentId, ccId: ccId!, componentId: theoryComp.valueId, hours, was }],
            reason: "Prior semester backlog import",
            actorUserId: null,
          },
          tx,
        ),
      );
    assert.deepEqual(await old(enr1Id, 5, 0), { changed: 1 });
    assert.deepEqual(await old(enr2Id, 10, 0), { changed: 1 });
    await assert.rejects(old(enr2Id, 12, 3), /Somebody else changed/);
    await recomputeStudentHoursFromSessions({ enrollmentIds: [enr1Id, enr2Id], ccId });

    const rep2 = await getHoursReport(student2Id, { mode: "student" });
    assert.ok(rep2);
    assert.equal(rep2.years[0].subjects[0].theory.obtainedHours, 10);
    assert.equal(rep2.years[0].subjects[0].theory.source, "manual");
    assert.equal(rep2.years[0].subjects[0].theory.reasonForManual, "Prior semester backlog import");
    const rep3 = await getHoursReport(student1Id, { mode: "student" });
    assert.equal(rep3!.years[0].subjects[0].theory.obtainedHours, 6.5, "Attendance and old hours together");
    const [manualRow] = await db
      .select({ id: studentHours.id })
      .from(studentHours)
      .where(and(eq(studentHours.enrollmentId, enr2Id), eq(studentHours.source, "manual")));
    createdManualHourId = manualRow.id;

    // Taking them away leaves the attendance.
    await old(enr1Id, 0, 5);
    const rep4 = await getHoursReport(student1Id, { mode: "student" });
    assert.equal(rep4!.years[0].subjects[0].theory.obtainedHours, 1.5);

    const auditRows = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityName, "student_hours"),
          eq(auditLog.entityId, String(createdManualHourId)),
        ),
      );
    assert.ok(auditRows.length > 0, "Manual hours save must write audit log");

    console.log("C9 verification passed cleanly.");
  } finally {
    const enrIds = [enr1Id, enr2Id].filter((x): x is number => x != null);
    const sessIds = [session1Id, session2Id].filter((x): x is number => x != null);
    if (createdManualHourId) {
      await db
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.entityName, "student_hours"),
            eq(auditLog.entityId, String(createdManualHourId)),
          ),
        );
    }
    if (enrIds.length > 0) {
      await db.delete(studentHours).where(inArray(studentHours.enrollmentId, enrIds));
    }
    if (sessIds.length > 0) {
      await db.delete(attendanceRecord).where(inArray(attendanceRecord.sessionId, sessIds));
      await db
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.entityName, "attendance_session"),
            inArray(auditLog.entityId, sessIds.map(String)),
          ),
        );
      await db.delete(attendanceSession).where(inArray(attendanceSession.sessionId, sessIds));
    }
    if (offeringId) {
      await db.delete(attendanceSummary).where(eq(attendanceSummary.offeringId, offeringId));
    }
    if (enrIds.length > 0) {
      await db.delete(enrollment).where(inArray(enrollment.enrollmentId, enrIds));
    }
    const stIds = [student1Id, student2Id].filter((x): x is number => x != null);
    if (stIds.length > 0) {
      await db.delete(student).where(inArray(student.studentId, stIds));
    }
    if (offeringId) await db.delete(courseOffering).where(eq(courseOffering.offeringId, offeringId));
    if (ccId) {
      await db.delete(curriculumHours).where(eq(curriculumHours.ccId, ccId));
      await db.delete(curriculumCourse).where(eq(curriculumCourse.ccId, ccId));
    }
    if (courseId) await db.delete(course).where(eq(course.courseId, courseId));
    if (staffId) await db.delete(staff).where(eq(staff.staffId, staffId));
    if (desigId) await db.delete(designation).where(eq(designation.designationId, desigId));
    if (secId) await db.delete(section).where(eq(section.sectionId, secId));
    if (batchId) await db.delete(batch).where(eq(batch.batchId, batchId));
    if (progId) await db.delete(programme).where(eq(programme.programmeId, progId));
    if (deptId) await db.delete(department).where(eq(department.deptId, deptId));
    await pool.end();
  }
}

main().catch((err) => {
  console.error("C9 verification failed:", err);
  process.exit(1);
});
