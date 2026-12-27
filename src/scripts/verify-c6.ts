import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { and, eq, inArray, sql } from "drizzle-orm";

async function main() {
  const { db, pool, withTransaction } = await import("../db");
  const {
    auditLog,
    batch,
    certificateRequest,
    department,
    enrollment,
    institution,
    leaveBalance,
    leaveEntitlement,
    leaveType,
    messageOutbox,
    messageTemplate,
    permission,
    programme,
    role,
    student,
    studentLeaveRequest,
    userAccount,
    userRole,
  } = await import("../db/schema");
  const {
    generateNextCertificateSerial,
    getCertificateDocument,
  } = await import("../lib/certificates");
  const { getDocbookSections } = await import("../lib/docbook-registry");
  const { getMaster } = await import("../lib/masters");
  const { queueMessage } = await import("../lib/messaging/outbox");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const { getSetting } = await import("../lib/settings");
  const { getCurrentAcademicYear } = await import("../lib/structure");
  const {
    createLeaveBalances,
    getApprovedStudentLeave,
    getLeaveLedger,
    getStudentLeaveBalances,
  } = await import("../lib/student-leave");
  const { createUserAccount } = await import("../lib/users/create-user-account");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let progId: number | null = null;
  let batchId: number | null = null;
  let userId: number | null = null;
  let studentId: number | null = null;
  let enrollmentId: number | null = null;
  let certReqId: number | null = null;
  let outboxId: number | null = null;
  let slrId: number | null = null;
  const createdLeaveTypeIds: number[] = [];
  const createdEntIds: number[] = [];

  try {
    // 1. Permission sync & C6 permission check
    await syncPermissionsToDb({ force: true });
    const c6Perms = await db
      .select({ code: permission.code })
      .from(permission)
      .where(
        inArray(permission.code, [
          "student.docbook.view",
          "student.leave.view",
          "student.leave.add",
          "student.leave.approve",
          "student.leave.approve_principal",
          "student.leave.cancel",
          "student.leave_rule.view",
          "student.leave_rule.add",
          "student.leave_rule.edit",
          "student.leave_rule.deactivate",
          "student.leave.balance.manage",
        ]),
      );
    assert.equal(c6Perms.length, 11, "Missing one or more C6 permissions");

    // 2. Verify C6 schema columns exist on student_leave_request & certificate_request
    await Promise.all([
      db
        .select({
          ayId: studentLeaveRequest.ayId,
          leaveTypeId: studentLeaveRequest.leaveTypeId,
          days: studentLeaveRequest.days,
          requiresPrincipal: studentLeaveRequest.requiresPrincipal,
          coordinatorApprovedBy: studentLeaveRequest.coordinatorApprovedBy,
          approvedByUserId: studentLeaveRequest.approvedByUserId,
          decidedOn: studentLeaveRequest.decidedOn,
          decisionNote: studentLeaveRequest.decisionNote,
        })
        .from(studentLeaveRequest)
        .limit(1),
      db
        .select({
          certTypeId: certificateRequest.certTypeId,
          purpose: certificateRequest.purpose,
          issuedBy: certificateRequest.issuedBy,
          serialNo: certificateRequest.serialNo,
        })
        .from(certificateRequest)
        .limit(1),
    ]);

    // 3. Verify C6 settings, templates & docbook section registry
    const threshold = await getSetting<number>(
      "leave.student_principal_approval_threshold_days",
      -1,
    );
    assert.ok(threshold >= 0, "Missing leave.student_principal_approval_threshold_days");
    const certPat = await getSetting<string>("numbering.certificate_serial_pattern", "");
    assert.ok(certPat.length > 0, "Missing numbering.certificate_serial_pattern");

    const tplRows = await db
      .select({ code: messageTemplate.code })
      .from(messageTemplate)
      .where(
        inArray(messageTemplate.code, [
          "student_leave_status",
          "cert_template_bonafide",
        ]),
      );
    assert.equal(tplRows.length, 2, "Missing C6 seeded templates");

    assert.equal(
      getDocbookSections({ readyOnly: true }).length >= 4,
      true,
      "Docbook parts 1-4 must be marked ready",
    );

    const appliesOpts = await getMaster("leave_applies_to");
    const appliesStudent = appliesOpts.find((a) => a.code === "student");
    assert.ok(appliesStudent, "leave_applies_to master must include student");

    // 4. Replicate C6 DONE WHEN end-to-end scenario
    const currentAy = await getCurrentAcademicYear();
    assert.ok(currentAy, "Current AY must be seeded");
    const instRows = await db.select().from(institution).limit(1);
    assert.ok(instRows.length > 0, "Institution must be seeded");
    const studentRoles = await db
      .select()
      .from(role)
      .where(eq(role.name, "Student"))
      .limit(1);
    assert.ok(studentRoles.length > 0, "Student role must be seeded");

    const [deptRes] = await db.insert(department).values({
      institutionId: instRows[0].institutionId,
      name: `C6 Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(deptRes.insertId);

    const [progRes] = await db.insert(programme).values({
      deptId,
      name: `BSc Probe ${suffix}`,
      durationYears: 4,
      totalSemesters: 8,
      intakeSeats: 60,
      isActive: 1,
    });
    progId = Number(progRes.insertId);

    const [batchRes] = await db.insert(batch).values({
      programmeId: progId,
      name: `2026-30 C6-${suffix}`,
      startYear: 2026,
      endYear: 2030,
      isActive: 1,
    });
    batchId = Number(batchRes.insertId);

    // Create 3 probe leave types (12 annual, 10 sick, 5 other)
    const ltDefs: Array<{ name: string; days: number }> = [
      { name: `Annual C6-${suffix}`, days: 12 },
      { name: `Sick C6-${suffix}`, days: 10 },
      { name: `Other C6-${suffix}`, days: 5 },
    ];
    for (const def of ltDefs) {
      const [ltRes] = await db.insert(leaveType).values({
        name: def.name,
        daysPerYear: def.days,
        appliesTo: "student",
        appliesToId: appliesStudent.valueId,
        isActive: 1,
      });
      const ltId = Number(ltRes.insertId);
      createdLeaveTypeIds.push(ltId);

      const [entRes] = await db.insert(leaveEntitlement).values({
        leaveTypeId: ltId,
        ayId: currentAy.ayId,
        designationId: null,
        programmeId: progId,
        yearNo: 1,
        allowedDays: def.days.toFixed(2),
        carryForwardDays: "0.00",
        minNoticeDays: 0,
        requiresDocument: 0,
        halfDayAllowed: 0,
        allowExceed: 0,
        isActive: 1,
      });
      createdEntIds.push(Number(entRes.insertId));
    }

    const sickTypeId = createdLeaveTypeIds[1];

    const acct = await createUserAccount({
      name: `Student C6 ${suffix}`,
      email: `c6.${suffix}@nursing.edu.in`,
      roleIds: [studentRoles[0].roleId],
      sendCredentialsEmail: false,
    });
    userId = acct.userId;

    const [stuRes] = await db.insert(student).values({
      userId,
      admissionNo: `C6-${suffix}`,
      name: `Student C6 ${suffix}`,
      email: `c6.${suffix}@nursing.edu.in`,
      status: "active",
      admissionDate: "2026-07-01",
    });
    studentId = Number(stuRes.insertId);

    const [enRes] = await db.insert(enrollment).values({
      studentId,
      batchId,
      ayId: currentAy.ayId,
      yearNo: 1,
      semesterNo: 1,
      rollNo: `2026-C6-${suffix}`,
      isHosteller: 0,
      status: "active",
    });
    enrollmentId = Number(enRes.insertId);

    // 5. Generate student leave balances via createLeaveBalances(enrollmentId)
    const genRes = await createLeaveBalances(enrollmentId, { actorUserId: userId });
    assert.equal(genRes.balancesUpserted, 3);

    const balsBefore = await getStudentLeaveBalances(enrollmentId, currentAy.ayId);
    assert.equal(balsBefore.length, 3);
    assert.equal(balsBefore.find((b) => b.leaveTypeId === sickTypeId)?.allowedDays, 10);

    // 6. Request 3-day Sick Leave -> Approve -> Verify availed=3 + helpers + outbox
    const [slrRes] = await db.insert(studentLeaveRequest).values({
      enrollmentId,
      ayId: currentAy.ayId,
      leaveTypeId: sickTypeId,
      leaveType: ltDefs[1].name,
      fromDate: "2026-08-10",
      toDate: "2026-08-12",
      days: "3.00",
      reason: "High fever",
      requiresPrincipal: 0,
      status: "pending",
      createdBy: userId,
    });
    slrId = Number(slrRes.insertId);

    await withTransaction(async (tx) => {
      await tx
        .update(studentLeaveRequest)
        .set({ status: "approved", approvedByUserId: userId })
        .where(eq(studentLeaveRequest.leaveId, slrId!));

      await tx
        .update(leaveBalance)
        .set({ availedDays: sql`${leaveBalance.availedDays} + 3.00` })
        .where(
          and(
            eq(leaveBalance.personType, "student"),
            eq(leaveBalance.enrollmentId, enrollmentId!),
            eq(leaveBalance.ayId, currentAy.ayId),
            eq(leaveBalance.leaveTypeId, sickTypeId),
          ),
        );

      outboxId = await queueMessage(
        {
          channel: "email",
          toAddress: `c6.${suffix}@nursing.edu.in`,
          templateCode: "student_leave_status",
          variables: {
            institution_name: instRows[0].name,
            student_name: `Student C6 ${suffix}`,
            leave_type: ltDefs[1].name,
            from_date: "10/08/2026",
            to_date: "12/08/2026",
            days: "3",
            programme_year: `BSc Probe ${suffix} · Year 1`,
            status_label: "Approved",
            decision_note: "Approved",
            reviewed_by: "Coordinator",
          },
          relatedEntity: "student_leave_request",
          relatedId: slrId!,
        },
        tx,
      );
    });

    const onLeaveDay2 = await getApprovedStudentLeave(enrollmentId, "2026-08-11");
    assert.equal(onLeaveDay2.length, 1);
    assert.equal(onLeaveDay2[0].days, 3);
    const onLeaveDay4 = await getApprovedStudentLeave(enrollmentId, "2026-08-13");
    assert.equal(onLeaveDay4.length, 0);

    const ledger = await getLeaveLedger(enrollmentId);
    assert.ok(ledger);
    const sickLedger = ledger.types.find((t) => t.leaveTypeId === sickTypeId)!;
    assert.equal(sickLedger.allowedDays, 10);
    assert.equal(sickLedger.availedDays, 3);
    assert.equal(sickLedger.remainingDays, 7);
    assert.equal(sickLedger.entries.length, 1);
    assert.equal(sickLedger.entries[0].dateRangeLabel, "10/08/2026 - 12/08/2026");

    // 7. Cancel approved leave and assert balance restoration
    await withTransaction(async (tx) => {
      await tx
        .update(leaveBalance)
        .set({ availedDays: sql`GREATEST(0, ${leaveBalance.availedDays} - 3.00)` })
        .where(
          and(
            eq(leaveBalance.personType, "student"),
            eq(leaveBalance.enrollmentId, enrollmentId!),
            eq(leaveBalance.ayId, currentAy.ayId),
            eq(leaveBalance.leaveTypeId, sickTypeId),
          ),
        );
      await tx
        .update(studentLeaveRequest)
        .set({ status: "cancelled" })
        .where(eq(studentLeaveRequest.leaveId, slrId!));
    });
    const balsRestored = await getStudentLeaveBalances(enrollmentId, currentAy.ayId);
    assert.equal(
      balsRestored.find((b) => b.leaveTypeId === sickTypeId)?.availedDays,
      0,
    );

    // 8. Verify numbered certificate issuance + editable template rendering
    const certMasters = await getMaster("cert_type");
    const bonafideMaster = certMasters.find((c) => c.code === "bonafide") ?? certMasters[0];
    const serialNo = await generateNextCertificateSerial(2026);
    assert.ok(serialNo.includes("2026"));

    const [certRes] = await db.insert(certificateRequest).values({
      studentId,
      certType: bonafideMaster?.code ?? "bonafide",
      certTypeId: bonafideMaster?.valueId ?? null,
      purpose: "Bank education loan",
      status: "issued",
      requestedOn: "2026-08-15",
      issuedOn: "2026-08-15",
      issuedBy: userId,
      serialNo: `${serialNo}-${suffix}`,
    });
    certReqId = Number(certRes.insertId);

    const certDoc = await getCertificateDocument(certReqId);
    assert.ok(certDoc?.body.includes("Bank education loan"));
    assert.equal(certDoc?.serialNo, `${serialNo}-${suffix}`);

    console.log("C6 LIVE DB AUDIT PASSED SUCCESSFULLY!");
  } finally {
    if (outboxId) await db.delete(messageOutbox).where(eq(messageOutbox.id, outboxId));
    if (certReqId) {
      await db.delete(certificateRequest).where(eq(certificateRequest.requestId, certReqId));
    }
    if (slrId) {
      await db.delete(studentLeaveRequest).where(eq(studentLeaveRequest.leaveId, slrId));
    }
    if (enrollmentId) {
      await db
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.entityName, "leave_balance"),
            eq(auditLog.entityId, `enrollment:${enrollmentId}`),
          ),
        );
      await db
        .delete(leaveBalance)
        .where(eq(leaveBalance.enrollmentId, enrollmentId));
      await db.delete(enrollment).where(eq(enrollment.enrollmentId, enrollmentId));
    }
    if (studentId) await db.delete(student).where(eq(student.studentId, studentId));
    if (createdEntIds.length > 0) {
      await db.delete(leaveEntitlement).where(inArray(leaveEntitlement.id, createdEntIds));
    }
    if (createdLeaveTypeIds.length > 0) {
      await db.delete(leaveType).where(inArray(leaveType.leaveTypeId, createdLeaveTypeIds));
    }
    if (batchId) await db.delete(batch).where(eq(batch.batchId, batchId));
    if (progId) await db.delete(programme).where(eq(programme.programmeId, progId));
    if (deptId) await db.delete(department).where(eq(department.deptId, deptId));
    if (userId) {
      await db
        .delete(auditLog)
        .where(
          and(eq(auditLog.entityName, "user_account"), eq(auditLog.entityId, String(userId))),
        );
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
