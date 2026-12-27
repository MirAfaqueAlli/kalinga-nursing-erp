import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { eq, inArray } from "drizzle-orm";

async function main() {
  const { db, pool } = await import("../db");
  const {
    attendanceRecord,
    attendanceSession,
    attendanceSummary,
    auditLog,
    batch,
    course,
    courseOffering,
    curriculumCourse,
    department,
    designation,
    enrollment,
    institution,
    leaveType,
    messageOutbox,
    permission,
    programme,
    room,
    section,
    staff,
    student,
    studentHours,
    studentLeaveRequest,
    timetableSlot,
  } = await import("../db/schema");
  const {
    createAttendanceSession,
    getAttendanceByOffering,
    getAttendanceSummary,
    getSessionRosterForTake,
    getShortageList,
    isEligible,
    saveAttendanceRecords,
  } = await import("../lib/attendance");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const { getCurrentAcademicYear } = await import("../lib/structure");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let progId: number | null = null;
  let batchId: number | null = null;
  let secId: number | null = null;
  let courseId: number | null = null;
  let ccId: number | null = null;
  let offeringId: number | null = null;
  let roomId: number | null = null;
  let desigId: number | null = null;
  let staffId: number | null = null;
  let slotId: number | null = null;
  let student1Id: number | null = null;
  let student2Id: number | null = null;
  let enr1Id: number | null = null;
  let enr2Id: number | null = null;
  let ltId: number | null = null;
  let leaveId: number | null = null;
  let session1Id: number | null = null;
  let session2Id: number | null = null;

  try {
    await syncPermissionsToDb({ force: true });
    const perms = await db
      .select({ code: permission.code })
      .from(permission)
      .where(
        inArray(permission.code, [
          "attendance.session.view",
          "attendance.session.take",
          "attendance.session.edit_locked",
          "attendance.report.view",
          "attendance.summary.recompute",
          "attendance.warning.send",
        ]),
      );
    assert.equal(perms.length, 6, "All 6 C8 attendance permissions must be synced");

    const [ay, instRows] = await Promise.all([
      getCurrentAcademicYear(),
      db.select().from(institution).limit(1),
    ]);
    assert.ok(ay, "Current academic year must exist");
    assert.ok(instRows.length > 0, "Institution must exist");

    const [deptRes] = await db.insert(department).values({
      institutionId: instRows[0].institutionId,
      name: `Test Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(deptRes.insertId);

    const [progRes] = await db.insert(programme).values({
      deptId,
      name: `B.Sc Nursing ${suffix}`,
      durationYears: 4,
      totalSemesters: 8,
      intakeSeats: 60,
      isActive: 1,
    });
    progId = Number(progRes.insertId);

    const [batchRes] = await db.insert(batch).values({
      programmeId: progId,
      startYear: 2026,
      endYear: 2030,
      name: `Batch ${suffix}`,
      isActive: 1,
    });
    batchId = Number(batchRes.insertId);

    const [secRes] = await db.insert(section).values({
      batchId,
      name: "A",
      capacity: 60,
      isActive: 1,
    });
    secId = Number(secRes.insertId);

    const [desigRes] = await db.insert(designation).values({
      title: `Lecturer ${suffix}`,
      category: "teaching",
      isActive: 1,
    });
    desigId = Number(desigRes.insertId);

    const [staffRes] = await db.insert(staff).values({
      deptId,
      designationId: desigId,
      employeeCode: `EMP-${suffix}`,
      name: `Prof. C8 Tester ${suffix}`,
      staffType: "teaching",
      status: "active",
    });
    staffId = Number(staffRes.insertId);

    const [courseRes] = await db.insert(course).values({
      code: `C8-${suffix}`,
      title: `Community Nursing ${suffix}`,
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

    const [offRes] = await db.insert(courseOffering).values({
      ccId,
      batchId,
      ayId: ay.ayId,
      coordinatorStaffId: staffId,
      isActive: 1,
    });
    offeringId = Number(offRes.insertId);

    const [roomRes] = await db.insert(room).values({
      name: `Hall ${suffix}`,
      capacity: 60,
      isActive: 1,
    });
    roomId = Number(roomRes.insertId);

    // Create Monday slot
    const [slotRes] = await db.insert(timetableSlot).values({
      offeringId,
      sectionId: secId,
      staffId,
      roomId,
      dayOfWeek: 1,
      startTime: "09:00:00",
      endTime: "10:00:00",
      slotType: "theory",
      isActive: 1,
    });
    slotId = Number(slotRes.insertId);

    // Two active students enrolled in section
    const [st1Res] = await db.insert(student).values({
      admissionNo: `ADM1-${suffix}`,
      name: `Ananya Rao ${suffix}`,
      email: `ananya.${suffix}@example.com`,
      status: "active",
    });
    student1Id = Number(st1Res.insertId);

    const [st2Res] = await db.insert(student).values({
      admissionNo: `ADM2-${suffix}`,
      name: `Bhavya Sharma ${suffix}`,
      email: `bhavya.${suffix}@example.com`,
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

    // Approved C6 leave for student 2 on Day 2 (2026-12-08)
    const [ltRes] = await db.insert(leaveType).values({
      name: `Medical Leave ${suffix}`,
      appliesTo: "student",
      isActive: 1,
    });
    ltId = Number(ltRes.insertId);

    const [lvRes] = await db.insert(studentLeaveRequest).values({
      enrollmentId: enr2Id,
      leaveTypeId: ltId,
      leaveType: `Medical Leave ${suffix}`,
      fromDate: "2026-12-08",
      toDate: "2026-12-08",
      days: "1.00",
      reason: "Fever checkup",
      status: "approved",
      approvedBy: staffId,
    });
    leaveId = Number(lvRes.insertId);

    // Day 1 (2026-12-07): create session & save -> student 1 present, student 2 absent
    const c1 = await createAttendanceSession({
      slotId,
      offeringId,
      sectionId: secId,
      sessionDate: "2026-12-07",
      startTime: "09:00:00",
      endTime: "10:00:00",
      takenByStaffId: staffId,
      sessionTypeCode: "theory",
      attendanceMode: "manual",
    });
    session1Id = c1.sessionId;
    await saveAttendanceRecords({
      sessionId: session1Id,
      records: [
        { enrollmentId: enr1Id, statusCode: "present" },
        { enrollmentId: enr2Id, statusCode: "absent" },
      ],
      actorUserId: null,
      bypassInitialPastDateLock: true,
    });

    // Day 2 (2026-12-08): load roster -> verify student 2 is pre-marked "leave"
    const rosterDay2 = await getSessionRosterForTake({
      offeringId,
      sectionId: secId,
      sessionDate: "2026-12-08",
    });
    assert.ok(rosterDay2, "Roster should resolve for ad-hoc/day 2");
    const st1Row = rosterDay2.roster.find((r) => r.enrollmentId === enr1Id);
    const st2Row = rosterDay2.roster.find((r) => r.enrollmentId === enr2Id);
    assert.equal(st1Row?.statusCode, "present", "Default preset should be present");
    assert.equal(st2Row?.statusCode, "leave", "Approved leave student must be pre-marked leave");

    const c2 = await createAttendanceSession({
      offeringId,
      sectionId: secId,
      sessionDate: "2026-12-08",
      startTime: "10:00:00",
      endTime: "11:00:00",
      takenByStaffId: staffId,
      sessionTypeCode: "theory",
      attendanceMode: "manual",
      isLocked: true, // lock immediately after creation for lock verification test
    });
    session2Id = c2.sessionId;
    await saveAttendanceRecords({
      sessionId: session2Id,
      records: [
        { enrollmentId: enr1Id, statusCode: "present" },
        { enrollmentId: enr2Id, statusCode: "leave" },
      ],
      actorUserId: null,
      canEditLocked: true,
      unlockReason: "Initial locked test setup",
    });

    // Check hand-count percentages: Student 1 = 2/2 = 100%, Student 2 = 0/2 = 0%
    const [sum1, sum2, byOff2, elig1, elig2, shortage] = await Promise.all([
      getAttendanceSummary(enr1Id),
      getAttendanceSummary(enr2Id),
      getAttendanceByOffering(enr2Id),
      isEligible(enr1Id),
      isEligible(enr2Id),
      getShortageList({ batchId, offeringId }),
    ]);

    assert.equal(sum1.overallPercentage, 100);
    assert.equal(sum2.overallPercentage, 0);
    assert.equal(byOff2.length, 1);
    assert.equal(byOff2[0].classesHeld, 2);
    assert.equal(byOff2[0].classesAttended, 0);
    assert.equal(elig1.eligible, true);
    assert.equal(elig2.eligible, false);
    assert.ok(elig2.reasons.length > 0);
    assert.ok(shortage.students.some((s) => s.enrollmentId === enr2Id));

    // Verify locked session cannot be edited without permission
    await assert.rejects(
      () =>
        saveAttendanceRecords({
          sessionId: session2Id!,
          records: [
            { enrollmentId: enr1Id!, statusCode: "present" },
            { enrollmentId: enr2Id!, statusCode: "present" },
          ],
          actorUserId: null,
          canEditLocked: false,
        }),
      /time to correct/i,
    );

    // Verify locked session CAN be edited with permission + reason + creates audit entry
    await saveAttendanceRecords({
      sessionId: session2Id!,
      records: [
        { enrollmentId: enr1Id!, statusCode: "present" },
        { enrollmentId: enr2Id!, statusCode: "on_duty", remark: "Correction to OD" },
      ],
      actorUserId: null,
      canEditLocked: true,
      unlockReason: "Approved OD document produced",
    });

    const editedAudit = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.entityId, String(session2Id)));
    assert.ok(
      editedAudit.some((a) => a.action === "attendance.session.edit_locked"),
      "Locked edit must emit audit record",
    );

    const updatedSum2 = await getAttendanceSummary(enr2Id);
    assert.equal(updatedSum2.overallPercentage, 50, "1/2 OD out of 2 sessions = 50%");

    console.log("C8 verification passed completely.");
  } finally {
    // Cleanup synthetic records cleanly in reverse dependency order
    const sessIds = [session1Id, session2Id].filter((x): x is number => x != null);
    const enrIds = [enr1Id, enr2Id].filter((x): x is number => x != null);
    if (sessIds.length > 0) {
      await db.delete(attendanceRecord).where(inArray(attendanceRecord.sessionId, sessIds));
      await db
        .delete(auditLog)
        .where(inArray(auditLog.entityId, sessIds.map(String)));
      await db.delete(attendanceSession).where(inArray(attendanceSession.sessionId, sessIds));
    }
    if (offeringId) {
      await db.delete(attendanceSummary).where(eq(attendanceSummary.offeringId, offeringId));
    }
    if (leaveId) {
      await db.delete(studentLeaveRequest).where(eq(studentLeaveRequest.leaveId, leaveId));
    }
    if (enrIds.length > 0) {
      await db.delete(studentHours).where(inArray(studentHours.enrollmentId, enrIds));
      await db
        .delete(messageOutbox)
        .where(inArray(messageOutbox.relatedId, enrIds.map(String)));
      await db.delete(enrollment).where(inArray(enrollment.enrollmentId, enrIds));
    }
    if (student1Id || student2Id) {
      const sIds = [student1Id, student2Id].filter((x): x is number => x != null);
      await db.delete(student).where(inArray(student.studentId, sIds));
    }
    if (ltId) await db.delete(leaveType).where(eq(leaveType.leaveTypeId, ltId));
    if (slotId) await db.delete(timetableSlot).where(eq(timetableSlot.slotId, slotId));
    if (roomId) await db.delete(room).where(eq(room.roomId, roomId));
    if (offeringId) await db.delete(courseOffering).where(eq(courseOffering.offeringId, offeringId));
    if (ccId) await db.delete(curriculumCourse).where(eq(curriculumCourse.ccId, ccId));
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
  console.error("C8 verification failed:", err);
  process.exit(1);
});
