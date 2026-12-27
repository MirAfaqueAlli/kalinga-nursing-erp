import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { and, eq, inArray } from "drizzle-orm";

async function main() {
  const { db, pool } = await import("../db");
  const {
    academicYear,
    auditLog,
    batch,
    billingSequence,
    department,
    enrollment,
    feeHead,
    feeInstallment,
    feeStructure,
    feeStructureItem,
    guardian,
    institution,
    invoice,
    invoiceLine,
    messageOutbox,
    paymentPlan,
    permission,
    programme,
    reminderLog,
    reminderRule,
    reminderRun,
    student,
    studentFeePlan,
    userAccount,
  } = await import("../db/schema");
  const { assignOrUpdateStudentFeePlan } = await import("../lib/billing");
  const {
    previewReminders,
    runDailyReminders,
    sendReminders,
  } = await import("../lib/reminders");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const { FEES_PERMISSIONS } = await import("../lib/permissions");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let progId: number | null = null;
  let batchId: number | null = null;
  let ayId: number | null = null;
  let headId: number | null = null;
  let structureId: number | null = null;
  let itemId: number | null = null;
  let st1Id: number | null = null;
  let st2Id: number | null = null;
  let enr1Id: number | null = null;
  let enr2Id: number | null = null;
  let ruleId: number | null = null;
  const gIds: number[] = [];

  try {
    await syncPermissionsToDb({ force: true });
    const dbPerms = await db
      .select({ code: permission.code })
      .from(permission)
      .where(inArray(permission.code, [...FEES_PERMISSIONS]));
    assert.equal(dbPerms.length, FEES_PERMISSIONS.length);

    const [instRow] = await db.select().from(institution).limit(1);
    assert.ok(instRow, "Institution must exist");
    const [adminRow] = await db.select().from(userAccount).limit(1);
    assert.ok(adminRow, "Admin user must exist");

    const plans = await db.select().from(paymentPlan).where(eq(paymentPlan.isActive, 1));
    const quarterly = plans.find((p) => p.name === "Quarterly");
    assert.ok(quarterly, "Seeded Quarterly plan required");

    // 1. Setup isolated test data
    const [deptRes] = await db.insert(department).values({
      institutionId: instRow.institutionId,
      name: `C12 Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(deptRes.insertId);

    const [progRes] = await db.insert(programme).values({
      deptId,
      name: `B.Sc C12 ${suffix}`,
      durationYears: 4,
      totalSemesters: 8,
      intakeSeats: 60,
      isActive: 1,
    });
    progId = Number(progRes.insertId);

    const [batchRes] = await db.insert(batch).values({
      programmeId: progId,
      startYear: 2095,
      endYear: 2099,
      name: `C12-Batch-${suffix}`,
      isActive: 1,
    });
    batchId = Number(batchRes.insertId);

    const [ayRes] = await db.insert(academicYear).values({
      institutionId: instRow.institutionId,
      label: `2095-${suffix}`,
      startDate: "2095-06-01",
      endDate: "2096-05-31",
      isCurrent: 0,
    });
    ayId = Number(ayRes.insertId);

    const [hRes] = await db.insert(feeHead).values({
      name: `Tuition C12 ${suffix}`,
      appliesTo: "all",
      isRefundable: 0,
      isActive: 1,
    });
    headId = Number(hRes.insertId);

    const [structRes] = await db.insert(feeStructure).values({
      programmeId: progId,
      ayId,
      yearNo: 1,
      name: `B.Sc Year 1 C12 (${suffix})`,
      isActive: 1,
    });
    structureId = Number(structRes.insertId);

    const [itRes] = await db.insert(feeStructureItem).values({
      structureId,
      headId,
      amount: "40000.00",
      isOneTime: 0,
      isActive: 1,
    });
    itemId = Number(itRes.insertId);

    // Student 1: has email + phone + primary guardian
    const [s1Res] = await db.insert(student).values({
      admissionNo: `ADM12A-${suffix}`,
      name: `Upcoming Student ${suffix}`,
      email: `stu1.${suffix}@example.com`,
      phone: "9900011122",
      status: "active",
    });
    st1Id = Number(s1Res.insertId);

    const [g1Res] = await db.insert(guardian).values({
      studentId: st1Id,
      name: `Primary Guardian ${suffix}`,
      relation: "Father",
      email: `guard1.${suffix}@example.com`,
      phone: "9900033344",
      isPrimary: 1,
      isActive: 1,
    });
    gIds.push(Number(g1Res.insertId));

    const [g2Res] = await db.insert(guardian).values({
      studentId: st1Id,
      name: `Secondary Guardian ${suffix}`,
      relation: "Mother",
      email: `guard2.${suffix}@example.com`,
      phone: "9900055566",
      isPrimary: 0,
      isActive: 1,
    });
    gIds.push(Number(g2Res.insertId));

    // Student 2: overdue account, missing student phone to verify no-contact skip
    const [s2Res] = await db.insert(student).values({
      admissionNo: `ADM12B-${suffix}`,
      name: `Overdue Student ${suffix}`,
      email: `stu2.${suffix}@example.com`,
      phone: null,
      status: "active",
    });
    st2Id = Number(s2Res.insertId);

    const [e1Res] = await db.insert(enrollment).values({
      studentId: st1Id,
      batchId,
      ayId,
      yearNo: 1,
      semesterNo: 1,
      isHosteller: 0,
      status: "active",
    });
    enr1Id = Number(e1Res.insertId);

    const [e2Res] = await db.insert(enrollment).values({
      studentId: st2Id,
      batchId,
      ayId,
      yearNo: 1,
      semesterNo: 1,
      isHosteller: 0,
      status: "active",
    });
    enr2Id = Number(e2Res.insertId);

    // The first instalment of S1 is 4 days away on 2095-07-07.
    await assignOrUpdateStudentFeePlan({
      enrollmentId: enr1Id,
      structureId,
      paymentPlanId: quarterly.planId,
      chosenOn: "2095-06-25",
    });
    await db
      .update(feeInstallment)
      .set({ dueDate: "2095-07-11" })
      .where(and(eq(feeInstallment.enrollmentId, enr1Id), eq(feeInstallment.installmentNo, 1)));

    // Student 2 Inst #1 overdue in the past (2095-06-15)
    await assignOrUpdateStudentFeePlan({
      enrollmentId: enr2Id,
      structureId,
      paymentPlanId: quarterly.planId,
      chosenOn: "2095-05-01",
    });
    await db
      .update(feeInstallment)
      .set({ dueDate: "2095-06-15", status: "overdue" })
      .where(and(eq(feeInstallment.enrollmentId, enr2Id), eq(feeInstallment.installmentNo, 1)));

    const [rRes] = await db.insert(reminderRule).values({
      name: `Test 4 days before (${suffix})`,
      daysOffset: -4,
      channels: ["email", "sms"],
      recipientTypes: ["student", "guardian_primary"],
      templateCode: "fee_reminder_upcoming",
      isActive: 1,
    });
    ruleId = Number(rRes.insertId);

    // By hand: the text is shown first, then one email goes to the only address on file.
    const byHand = { studentIds: [st2Id], types: ["student" as const, "guardian_primary" as const], again: false };
    const preview = await previewReminders(byHand);
    assert.deepEqual([preview.students, preview.emails, preview.sms, preview.noAddress.length, preview.lately.length], [1, 1, 0, 0, 0]);
    assert.match(preview.sample!.body, /instalment 1: ₹/);
    assert.deepEqual(await sendReminders({ ...byHand, actorUserId: adminRow.userId }), { students: 1, failed: 0, later: false });
    // The second time nobody is left, unless asked again, and never twice in two minutes.
    await assert.rejects(sendReminders({ ...byHand, actorUserId: adminRow.userId }), /Nobody here/);
    await assert.rejects(sendReminders({ ...byHand, again: true, actorUserId: adminRow.userId }), /just got a reminder/);
    assert.equal((await previewReminders(byHand)).lately.length, 1);

    // By itself on 2095-07-07, two servers at the same moment: one of them does it.
    const both = await Promise.all([runDailyReminders({ today: "2095-07-07" }), runDailyReminders({ today: "2095-07-07" })]);
    assert.deepEqual(both.map((x) => x.ran).sort(), [false, true]);
    assert.deepEqual(await runDailyReminders({ today: "2095-07-07" }), { ran: false, why: "done" });
    const logs = await db.select().from(reminderLog).where(and(eq(reminderLog.enrollmentId, enr1Id), eq(reminderLog.triggerType, "auto")));
    assert.deepEqual(logs.map((l) => [l.ruleId, l.channel, l.recipient]).sort(), [
      [ruleId, "email", `guard1.${suffix}@example.com`],
      [ruleId, "email", `stu1.${suffix}@example.com`],
    ]);
    const [mail] = await db.select().from(messageOutbox).where(eq(messageOutbox.id, logs[0].outboxId!));
    assert.match(mail.body, /last date 11\/07\/2095 \(in 4 days\)/);
    // The next day the same reminder does not go again.
    await runDailyReminders({ today: "2095-07-08" });
    const after = await db.select().from(reminderLog).where(and(eq(reminderLog.enrollmentId, enr1Id), eq(reminderLog.triggerType, "auto")));
    assert.equal(after.filter((l) => l.ruleId === ruleId).length, 2);

    console.log("C12 verification passed cleanly.");
  } finally {
    const enrIds = [enr1Id, enr2Id].filter((x): x is number => x != null);
    const allLogs =
      enrIds.length > 0
        ? await db
            .select({ logId: reminderLog.logId, outboxId: reminderLog.outboxId })
            .from(reminderLog)
            .where(inArray(reminderLog.enrollmentId, enrIds))
        : [];
    const outboxIds = allLogs
      .map((l) => l.outboxId)
      .filter((x): x is number => x != null);

    if (enrIds.length > 0) {
      await db.delete(reminderLog).where(inArray(reminderLog.enrollmentId, enrIds));
    }
    if (outboxIds.length > 0) {
      await db.delete(messageOutbox).where(inArray(messageOutbox.id, outboxIds));
    }
    await db.delete(reminderRun).where(inArray(reminderRun.runDate, ["2095-07-07", "2095-07-08"]));
    if (ruleId) {
      await db.delete(reminderRule).where(eq(reminderRule.ruleId, ruleId));
    }
    if (enrIds.length > 0) {
      const invRows = await db
        .select({ invoiceId: invoice.invoiceId })
        .from(invoice)
        .where(inArray(invoice.enrollmentId, enrIds));
      const invIds = invRows.map((i) => i.invoiceId);
      if (invIds.length > 0) {
        await db.delete(feeInstallment).where(inArray(feeInstallment.invoiceId, invIds));
        await db.delete(invoiceLine).where(inArray(invoiceLine.invoiceId, invIds));
        await db.delete(invoice).where(inArray(invoice.invoiceId, invIds));
      }
      await db.delete(studentFeePlan).where(inArray(studentFeePlan.enrollmentId, enrIds));
      await db.delete(enrollment).where(inArray(enrollment.enrollmentId, enrIds));
    }
    if (ayId) {
      await db.delete(billingSequence).where(eq(billingSequence.ayId, ayId));
    }
    if (gIds.length > 0) {
      await db.delete(guardian).where(inArray(guardian.guardianId, gIds));
    }
    const stIds = [st1Id, st2Id].filter((x): x is number => x != null);
    if (stIds.length > 0) {
      await db.delete(student).where(inArray(student.studentId, stIds));
    }
    if (itemId) await db.delete(feeStructureItem).where(eq(feeStructureItem.itemId, itemId));
    if (structureId) await db.delete(feeStructure).where(eq(feeStructure.structureId, structureId));
    if (headId) await db.delete(feeHead).where(eq(feeHead.headId, headId));
    if (batchId) await db.delete(batch).where(eq(batch.batchId, batchId));
    if (ayId) await db.delete(academicYear).where(eq(academicYear.ayId, ayId));
    if (progId) await db.delete(programme).where(eq(programme.programmeId, progId));
    if (deptId) await db.delete(department).where(eq(department.deptId, deptId));
    if (enrIds.length > 0) {
      await db
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.entityName, "student_fee_plan"),
            inArray(auditLog.entityId, enrIds.map(String)),
          ),
        );
    }
    await pool.end();
  }
}

main().catch((err) => {
  console.error("C12 verification failed:", err);
  process.exit(1);
});
