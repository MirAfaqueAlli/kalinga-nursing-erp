import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { and, eq, sql } from "drizzle-orm";

async function main() {
  const { db, pool, withTransaction } = await import("../db");
  const {
    department,
    designation,
    facultyProfile,
    facultyQualification,
    institution,
    leaveBalance,
    leaveEntitlement,
    leaveType,
    masterType,
    masterValue,
    messageOutbox,
    role,
    staff,
    staffLeave,
    userAccount,
    userRole,
  } = await import("../db/schema");
  const {
    ensureStaffLeaveBalancesForAcademicYear,
    getApprovedLeaveRanges,
    getStaffLeaveBalances,
    isStaffOnLeave,
    validateLeaveApplication,
  } = await import("../lib/leave");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const { getCurrentAcademicYear } = await import("../lib/structure");
  const { createUserAccount } = await import("../lib/users/create-user-account");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let desigId: number | null = null;
  let staffId: number | null = null;
  let userId: number | null = null;
  let outboxId: number | null = null;
  let qualId: number | null = null;
  let ltId: number | null = null;
  let entId: number | null = null;
  let balId: number | null = null;
  let leaveId: number | null = null;

  try {
    // 1. Sync new staff.* permissions
    await syncPermissionsToDb({ force: true });

    // 2. Verify new C4 columns exist
    await db
      .select({
        gender: staff.gender,
        dob: staff.dob,
        phone: staff.phone,
        email: staff.email,
        address: staff.address,
        photoUrl: staff.photoUrl,
        staffTypeId: staff.staffTypeId,
      })
      .from(staff)
      .limit(1);
    await db
      .select({ fileUrl: facultyQualification.fileUrl, isActive: facultyQualification.isActive })
      .from(facultyQualification)
      .limit(1);
    await db
      .select({ appliesToId: leaveType.appliesToId, isActive: leaveType.isActive })
      .from(leaveType)
      .limit(1);

    const currentAy = await getCurrentAcademicYear();
    assert.ok(currentAy, "Expected active current academic year");
    const [instRow] = await db.select().from(institution).limit(1);
    assert.ok(instRow, "Expected seeded institution");

    const [stType] = await db
      .select()
      .from(masterType)
      .where(eq(masterType.code, "staff_type"))
      .limit(1);
    assert.ok(stType, "Expected staff_type master seeded");

    const [stTeaching] = await db
      .select()
      .from(masterValue)
      .where(and(eq(masterValue.masterTypeId, stType.masterTypeId), eq(masterValue.code, "teaching")))
      .limit(1);
    assert.ok(stTeaching, "Expected teaching staff_type master value");

    const [appliesType] = await db
      .select()
      .from(masterType)
      .where(eq(masterType.code, "leave_applies_to"))
      .limit(1);
    const [appliesStaff] = await db
      .select()
      .from(masterValue)
      .where(
        and(eq(masterValue.masterTypeId, appliesType.masterTypeId), eq(masterValue.code, "staff")),
      )
      .limit(1);

    const [facRole] = await db
      .select()
      .from(role)
      .where(eq(role.name, "Faculty"))
      .limit(1);
    assert.ok(facRole, "Expected Faculty role seeded");

    // 3. Create temp dept, designation, leave type, entitlement rule (12 days)
    const dRes = await db.insert(department).values({
      institutionId: instRow.institutionId,
      name: `C4 Verify Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(dRes[0].insertId);

    const desigRes = await db.insert(designation).values({
      title: `C4 Lecturer ${suffix}`,
      category: "teaching",
      isActive: 1,
    });
    desigId = Number(desigRes[0].insertId);

    const ltRes = await db.insert(leaveType).values({
      name: `C4 Casual ${suffix}`,
      daysPerYear: 12,
      appliesTo: "staff",
      appliesToId: appliesStaff.valueId,
      isActive: 1,
    });
    ltId = Number(ltRes[0].insertId);

    const entRes = await db.insert(leaveEntitlement).values({
      leaveTypeId: ltId,
      ayId: currentAy.ayId,
      designationId: desigId,
      allowedDays: "12.00",
      carryForwardDays: "0.00",
      maxConsecutiveDays: "5.00",
      minNoticeDays: 0,
      requiresDocument: 0,
      halfDayAllowed: 1,
      allowExceed: 0,
      isActive: 1,
    });
    entId = Number(entRes[0].insertId);

    // 4. Create staff via createUserAccount (queues credential email in outbox)
    await withTransaction(async (tx) => {
      const account = await createUserAccount(
        {
          email: `c4staff_${suffix}@example.com`,
          phone: "9876543210",
          name: `Dr. Verify ${suffix}`,
          roleIds: [facRole.roleId],
          sendCredentialsEmail: true,
        },
        tx,
      );
      userId = account.userId;
      outboxId = account.outboxId;
      assert.ok(outboxId, "Expected credential email queued in MESSAGE_OUTBOX");

      const sRes = await tx.insert(staff).values({
        userId,
        deptId: deptId!,
        designationId: desigId!,
        employeeCode: `C4-${suffix}`,
        name: `Dr. Verify ${suffix}`,
        gender: "Female",
        dob: "1990-05-12",
        phone: "9876543210",
        email: `c4staff_${suffix}@example.com`,
        address: "College Campus",
        photoUrl: `/api/files/staff-photos/test-${suffix}.png`,
        staffType: "teaching",
        staffTypeId: stTeaching.valueId,
        joinDate: "2026-01-10",
        status: "active",
      });
      staffId = Number(sRes[0].insertId);

      await tx.insert(facultyProfile).values({
        staffId,
        councilFacultyRegNo: `SNC-${suffix}`,
        specialization: "Medical-Surgical Nursing",
        experienceYears: 6,
      });

      const qRes = await tx.insert(facultyQualification).values({
        staffId,
        degree: "M.Sc Nursing",
        university: "RGUHS",
        yearPassed: 2020,
        fileUrl: `/api/files/qualifications/test-${suffix}.pdf`,
        isActive: 1,
      });
      qualId = Number(qRes[0].insertId);
    });

    // 5. Generate leave balance from entitlement & verify 12 allowed, 0 availed
    const gen = await ensureStaffLeaveBalancesForAcademicYear({
      ayId: currentAy.ayId,
      staffId: staffId!,
    });
    assert.equal(gen.balancesUpserted, 1);

    const balsBefore = await getStaffLeaveBalances(staffId!, currentAy.ayId);
    assert.equal(balsBefore.length, 1);
    balId = balsBefore[0].id;
    assert.equal(balsBefore[0].allowedDays, 12);
    assert.equal(balsBefore[0].availedDays, 0);

    // 6. Apply 2 days leave, approve -> 12 allowed, 2 availed, remaining 10
    const lRes = await db.insert(staffLeave).values({
      staffId: staffId!,
      leaveTypeId: ltId!,
      ayId: currentAy.ayId,
      fromDate: "2026-08-10",
      toDate: "2026-08-11",
      days: "2.00",
      halfDay: 0,
      reason: "Family function",
      status: "approved",
      requiresPrincipal: 0,
    });
    leaveId = Number(lRes[0].insertId);

    await db
      .update(leaveBalance)
      .set({ availedDays: sql`${leaveBalance.availedDays} + 2.00` })
      .where(eq(leaveBalance.id, balId));

    const balsAfter = await getStaffLeaveBalances(staffId!, currentAy.ayId);
    assert.equal(balsAfter[0].availedDays, 2);
    assert.equal(balsAfter[0].remainingDays, 10);

    // 7. Verify helper functions: isStaffOnLeave & getApprovedLeaveRanges
    assert.equal(await isStaffOnLeave(staffId!, "2026-08-10"), true);
    assert.equal(await isStaffOnLeave(staffId!, "2026-08-11"), true);
    assert.equal(await isStaffOnLeave(staffId!, "2026-08-12"), false);
    const ranges = await getApprovedLeaveRanges(staffId!, "2026-08-01", "2026-08-31");
    assert.equal(ranges.length, 1);
    assert.equal(ranges[0].days, 2);

    // 8. Verify 11 days (> 10 remaining) is blocked by validation engine
    const blockCheck = validateLeaveApplication({
      leaveTypeId: ltId!,
      fromDate: "2026-09-01",
      toDate: "2026-09-11",
      halfDay: false,
      appliedDate: "2026-08-20",
      documentUrl: null,
      principalThresholdDays: 3,
      entitlement: {
        ...balsAfter[0].rule!,
        maxConsecutiveDays: null,
      },
      balance: {
        allowedDays: balsAfter[0].allowedDays,
        availedDays: balsAfter[0].availedDays,
      },
      existingLeaves: [],
    });
    assert.equal(blockCheck.valid, false);

    console.log("C4 LIVE DB AUDIT PASSED SUCCESSFULLY!");
  } finally {
    if (leaveId) await db.delete(staffLeave).where(eq(staffLeave.leaveId, leaveId));
    if (balId) await db.delete(leaveBalance).where(eq(leaveBalance.id, balId));
    if (qualId) await db.delete(facultyQualification).where(eq(facultyQualification.qualId, qualId));
    if (staffId) {
      await db.delete(facultyProfile).where(eq(facultyProfile.staffId, staffId));
      await db.delete(staff).where(eq(staff.staffId, staffId));
    }
    if (entId) await db.delete(leaveEntitlement).where(eq(leaveEntitlement.id, entId));
    if (ltId) await db.delete(leaveType).where(eq(leaveType.leaveTypeId, ltId));
    if (desigId) await db.delete(designation).where(eq(designation.designationId, desigId));
    if (deptId) await db.delete(department).where(eq(department.deptId, deptId));
    if (outboxId) await db.delete(messageOutbox).where(eq(messageOutbox.id, outboxId));
    if (userId) {
      await db.delete(userRole).where(eq(userRole.userId, userId));
      await db.delete(userAccount).where(eq(userAccount.userId, userId));
    }
    await pool.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
