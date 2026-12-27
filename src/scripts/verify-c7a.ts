import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { eq, inArray } from "drizzle-orm";

async function main() {
  const { db, pool } = await import("../db");
  const {
    batch,
    calendarEvent,
    course,
    courseOffering,
    curriculumCourse,
    department,
    designation,
    institution,
    leaveType,
    offeringFaculty,
    permission,
    programme,
    room,
    section,
    staff,
    staffLeave,
    substitution,
    timetableSlot,
  } = await import("../db/schema");
  const {
    checkTimetableSlotClashes,
    getBatchEnrollments,
    getCurriculumCoursesDueForBatch,
    getSectionEnrollments,
    getSlotsForDate,
    syncOpenSubstitutionsForStaffLeave,
  } = await import("../lib/academics");
  const { listCovers, loadCandidates } = await import("../lib/class-cover");
  const { getMaster } = await import("../lib/masters");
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
  let staff1Id: number | null = null;
  let staff2Id: number | null = null;
  let slotId: number | null = null;
  let ltId: number | null = null;
  let leaveId: number | null = null;
  let subId: number | null = null;
  let calId: number | null = null;

  try {
    await syncPermissionsToDb({ force: true });
    const perms = await db
      .select({ code: permission.code })
      .from(permission)
      .where(
        inArray(permission.code, [
          "academics.offering.view",
          "academics.offering.add",
          "academics.timetable.edit",
          "academics.substitution.assign",
          "academics.substitution.respond",
        ]),
      );
    assert.equal(perms.length, 5, "Missing C7 Part A permissions");

    const [currentAy, instRows, offRoles, slotTypes, calTypes] = await Promise.all([
      getCurrentAcademicYear(),
      db.select().from(institution).limit(1),
      getMaster("offering_faculty_role"),
      getMaster("slot_type"),
      getMaster("calendar_event_type"),
    ]);
    assert.ok(currentAy && instRows.length > 0);
    assert.ok(offRoles.length > 0 && slotTypes.length > 0 && calTypes.length > 0);

    const [deptRes] = await db.insert(department).values({
      institutionId: instRows[0].institutionId,
      name: `C7A Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(deptRes.insertId);

    const [progRes] = await db.insert(programme).values({
      deptId,
      name: `C7A Prog ${suffix}`,
      durationYears: 4,
      totalSemesters: 8,
      intakeSeats: 60,
      isActive: 1,
    });
    progId = Number(progRes.insertId);

    const [batchRes] = await db.insert(batch).values({
      programmeId: progId,
      name: `Batch C7A-${suffix}`,
      startYear: 2026,
      endYear: 2030,
      isActive: 1,
    });
    batchId = Number(batchRes.insertId);

    const [secRes] = await db.insert(section).values({
      batchId,
      name: "A",
      capacity: 30,
      isActive: 1,
    });
    secId = Number(secRes.insertId);

    // Confirm getSectionEnrollments & getBatchEnrollments return [] cleanly on empty cohorts
    const [emptyEnrollments, emptyBatchEnrollments] = await Promise.all([
      getSectionEnrollments(secId),
      getBatchEnrollments(batchId),
    ]);
    assert.equal(emptyEnrollments.length, 0);
    assert.equal(emptyBatchEnrollments.length, 0);

    const [courseRes] = await db.insert(course).values({
      code: `C7A-${suffix}`,
      title: `Foundations C7A ${suffix}`,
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

    // Check due curriculum courses before generation
    const dueBefore = await getCurriculumCoursesDueForBatch({
      batchId,
      ayId: currentAy.ayId,
      yearNo: 1,
      semesterNo: 1,
    });
    assert.equal(dueBefore.courses.length, 1);
    assert.equal(dueBefore.courses[0].existingOfferingId, null);

    const [desigRes] = await db.insert(designation).values({
      title: `C7A Tutor ${suffix}`,
      category: "teaching",
      isActive: 1,
    });
    desigId = Number(desigRes.insertId);

    const [s1Res] = await db.insert(staff).values({
      deptId,
      designationId: desigId,
      employeeCode: `E1-${suffix}`,
      name: `Faculty One ${suffix}`,
      staffType: "teaching",
      status: "active",
    });
    staff1Id = Number(s1Res.insertId);

    const [s2Res] = await db.insert(staff).values({
      deptId,
      designationId: desigId,
      employeeCode: `E2-${suffix}`,
      name: `Faculty Two ${suffix}`,
      staffType: "teaching",
      status: "active",
    });
    staff2Id = Number(s2Res.insertId);

    const [roomRes] = await db.insert(room).values({
      name: `Hall C7A-${suffix}`,
      roomType: "classroom",
      capacity: 40,
      isActive: 1,
    });
    roomId = Number(roomRes.insertId);

    // Create offering & assign two faculty
    const [offRes] = await db.insert(courseOffering).values({
      ccId,
      batchId,
      ayId: currentAy.ayId,
      coordinatorStaffId: staff1Id,
      isActive: 1,
    });
    offeringId = Number(offRes.insertId);

    await db.insert(offeringFaculty).values([
      {
        offeringId,
        staffId: staff1Id,
        role: offRoles[0].code,
        roleId: offRoles[0].valueId,
        isActive: 1,
      },
      {
        offeringId,
        staffId: staff2Id,
        role: (offRoles[1] ?? offRoles[0]).code,
        roleId: (offRoles[1] ?? offRoles[0]).valueId,
        isActive: 1,
      },
    ]);

    // Monday whole-batch slot (dayOfWeek = 1, sectionId = null — sections optional!)
    const [slotRes] = await db.insert(timetableSlot).values({
      offeringId,
      sectionId: null,
      roomId,
      staffId: staff1Id,
      dayOfWeek: 1,
      startTime: "09:00:00",
      endTime: "10:00:00",
      slotType: slotTypes[0].code,
      slotTypeId: slotTypes[0].valueId,
      isActive: 1,
    });
    slotId = Number(slotRes.insertId);

    // Clash detection check against live DB slot (including whole-batch cohort)
    const clashCheck = await checkTimetableSlotClashes({
      batchId,
      sectionId: secId,
      staffId: staff1Id,
      dayOfWeek: 1,
      startTime: "09:30:00",
      endTime: "10:30:00",
      validFrom: null,
      validTo: null,
    });
    assert.equal(clashCheck.hasClash, true);
    assert.equal(clashCheck.clashes.length, 2); // teacher and batch

    // Whole-batch slot also resolves cleanly via batchId or sectionId lookup
    const batchSched = await getSlotsForDate({ batchId }, "2026-12-07");
    assert.equal(batchSched.slots.length, 1);

    // Schedule lookup on Monday 2026-12-07
    const mondaySched = await getSlotsForDate({ staffId: staff1Id }, "2026-12-07");
    assert.equal(mondaySched.isHoliday, false);
    assert.equal(mondaySched.slots.length, 1);

    // Approved leave -> auto sync uncovered slot -> suggests Faculty Two (same course)
    const [ltRes] = await db.insert(leaveType).values({
      name: `Leave C7A-${suffix}`,
      daysPerYear: 10,
      appliesTo: "staff",
      isActive: 1,
    });
    ltId = Number(ltRes.insertId);

    const [lvRes] = await db.insert(staffLeave).values({
      staffId: staff1Id,
      ayId: currentAy.ayId,
      leaveTypeId: ltId,
      fromDate: "2026-12-07",
      toDate: "2026-12-07",
      days: "1.00",
      status: "approved",
    });
    leaveId = Number(lvRes.insertId);

    const syncRes = await syncOpenSubstitutionsForStaffLeave({
      staffId: staff1Id,
      fromDate: "2026-12-07",
      toDate: "2026-12-07",
      leaveId,
    });
    assert.equal(syncRes.createdOrUpdated, 1);

    const subRows = await db
      .select()
      .from(substitution)
      .where(eq(substitution.slotId, slotId));
    assert.equal(subRows.length, 1);
    subId = subRows[0].subId;
    assert.equal(subRows[0].status, "open");

    const covers = await listCovers({ where: eq(substitution.subId, subId) });
    const free = (await loadCandidates(covers)).of.get(subId)?.free ?? [];
    assert.equal(free.find((c) => c.staffId === staff2Id)?.group, "subject");

    // Holiday suppresses classes cleanly
    const [calRes] = await db.insert(calendarEvent).values({
      ayId: currentAy.ayId,
      title: `Holiday C7A-${suffix}`,
      eventType: calTypes[0].code,
      eventTypeId: calTypes[0].valueId,
      startDate: "2026-12-07",
      endDate: "2026-12-07",
      isHoliday: 1,
      isActive: 1,
    });
    calId = Number(calRes.insertId);

    const holidaySched = await getSlotsForDate({ sectionId: secId }, "2026-12-07");
    assert.equal(holidaySched.isHoliday, true);
    assert.equal(holidaySched.slots.length, 0);

    console.log("C7 PART A LIVE DB AUDIT PASSED SUCCESSFULLY!");
  } finally {
    if (calId) await db.delete(calendarEvent).where(eq(calendarEvent.eventId, calId));
    if (subId) await db.delete(substitution).where(eq(substitution.subId, subId));
    if (leaveId) await db.delete(staffLeave).where(eq(staffLeave.leaveId, leaveId));
    if (ltId) await db.delete(leaveType).where(eq(leaveType.leaveTypeId, ltId));
    if (slotId) await db.delete(timetableSlot).where(eq(timetableSlot.slotId, slotId));
    if (offeringId) {
      await db.delete(offeringFaculty).where(eq(offeringFaculty.offeringId, offeringId));
      await db.delete(courseOffering).where(eq(courseOffering.offeringId, offeringId));
    }
    if (roomId) await db.delete(room).where(eq(room.roomId, roomId));
    if (staff1Id) await db.delete(staff).where(eq(staff.staffId, staff1Id));
    if (staff2Id) await db.delete(staff).where(eq(staff.staffId, staff2Id));
    if (desigId) await db.delete(designation).where(eq(designation.designationId, desigId));
    if (ccId) await db.delete(curriculumCourse).where(eq(curriculumCourse.ccId, ccId));
    if (courseId) await db.delete(course).where(eq(course.courseId, courseId));
    if (secId) await db.delete(section).where(eq(section.sectionId, secId));
    if (batchId) await db.delete(batch).where(eq(batch.batchId, batchId));
    if (progId) await db.delete(programme).where(eq(programme.programmeId, progId));
    if (deptId) await db.delete(department).where(eq(department.deptId, deptId));
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
