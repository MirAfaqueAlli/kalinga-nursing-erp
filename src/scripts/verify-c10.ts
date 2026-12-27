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
    department,
    feeHead,
    feeStructure,
    feeStructureItem,
    institution,
    lateFeeRule,
    paymentPlan,
    programme,
    userAccount,
  } = await import("../db/schema");
  const { calculateFeePlan } = await import("../lib/fees");
  const { copyFees, listCopy } = await import("../lib/fee-setup");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const { FEES_PERMISSIONS } = await import("../lib/permissions");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let progId: number | null = null;
  let ay1Id: number | null = null;
  let ay2Id: number | null = null;
  let headTuitionId: number | null = null;
  let headExamId: number | null = null;
  let headHostelId: number | null = null;
  let headCautionId: number | null = null;
  let planBiMonthlyId: number | null = null;
  let structureId: number | null = null;
  let duplicatedStructureId: number | null = null;
  let lateRuleId: number | null = null;
  const createdItemIds: number[] = [];

  try {
    await syncPermissionsToDb({ force: true });
    const { permission } = await import("../db/schema");
    const dbPerms = await db
      .select({ code: permission.code })
      .from(permission)
      .where(inArray(permission.code, [...FEES_PERMISSIONS]));
    assert.equal(
      dbPerms.length,
      FEES_PERMISSIONS.length,
      "All C10 FEES_PERMISSIONS must exist in DB",
    );

    const existingPlans = await db
      .select()
      .from(paymentPlan)
      .where(eq(paymentPlan.isActive, 1));
    const quarterly = existingPlans.find((p) => p.name === "Quarterly");
    assert.ok(quarterly, "Seeded Quarterly payment plan must exist (run npm run db:seed)");

    const [instRow] = await db.select().from(institution).limit(1);
    assert.ok(instRow, "Institution must exist");

    // 1. Create isolated test department, programme, and two Academic Years
    const [deptRes] = await db.insert(department).values({
      institutionId: instRow.institutionId,
      name: `C10 Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(deptRes.insertId);

    const [progRes] = await db.insert(programme).values({
      deptId,
      name: `B.Sc C10 ${suffix}`,
      durationYears: 4,
      totalSemesters: 8,
      intakeSeats: 60,
      isActive: 1,
    });
    progId = Number(progRes.insertId);

    const [ay1Res] = await db.insert(academicYear).values({
      institutionId: instRow.institutionId,
      label: `2097-${suffix}`,
      startDate: "2097-06-01",
      endDate: "2098-05-31",
      isCurrent: 0,
    });
    ay1Id = Number(ay1Res.insertId);

    const [ay2Res] = await db.insert(academicYear).values({
      institutionId: instRow.institutionId,
      label: `2098-${suffix}`,
      startDate: "2098-06-01",
      endDate: "2099-05-31",
      isCurrent: 0,
    });
    ay2Id = Number(ay2Res.insertId);

    // 2. Create fee heads including hosteller-only & refundable heads
    const [hTuition] = await db.insert(feeHead).values({
      name: `Tuition C10 ${suffix}`,
      appliesTo: "all",
      isRefundable: 0,
      isActive: 1,
    });
    headTuitionId = Number(hTuition.insertId);

    const [hExam] = await db.insert(feeHead).values({
      name: `Exam C10 ${suffix}`,
      appliesTo: "all",
      isRefundable: 0,
      isActive: 1,
    });
    headExamId = Number(hExam.insertId);

    const [hHostel] = await db.insert(feeHead).values({
      name: `Hostel C10 ${suffix}`,
      appliesTo: "hostellers",
      isRefundable: 0,
      isActive: 1,
    });
    headHostelId = Number(hHostel.insertId);

    const [hCaution] = await db.insert(feeHead).values({
      name: `Caution C10 ${suffix}`,
      appliesTo: "all",
      isRefundable: 1,
      isActive: 1,
    });
    headCautionId = Number(hCaution.insertId);

    // 3. Create B.Sc Year 1 fee structure and line items
    const [structRes] = await db.insert(feeStructure).values({
      programmeId: progId,
      ayId: ay1Id,
      yearNo: 1,
      category: null,
      categoryId: null,
      name: `B.Sc Year 1 C10 (${suffix})`,
      isActive: 1,
    });
    structureId = Number(structRes.insertId);

    for (const row of [
      { headId: headTuitionId, amount: "60000.00", isOneTime: 0 },
      { headId: headExamId, amount: "2500.00", isOneTime: 0 },
      { headId: headHostelId, amount: "48000.00", isOneTime: 0 },
      { headId: headCautionId, amount: "5000.00", isOneTime: 1 },
    ]) {
      const [itemRes] = await db.insert(feeStructureItem).values({
        structureId,
        headId: row.headId,
        amount: row.amount,
        isOneTime: row.isOneTime,
        isActive: 1,
      });
      createdItemIds.push(Number(itemRes.insertId));
    }

    // 4. Calculate Quarterly totals for Day Scholar vs Hosteller
    const dayCalc = await calculateFeePlan({
      structureId,
      isHosteller: false,
      planId: quarterly.planId,
      startDate: "2097-07-01",
    });
    assert.equal(dayCalc.total, 67500);
    assert.equal(dayCalc.installments.length, 4);
    assert.deepEqual(
      dayCalc.installments.map((i) => i.amount),
      [20625, 15625, 15625, 15625],
    );

    const hostelCalc = await calculateFeePlan({
      structureId,
      isHosteller: true,
      planId: quarterly.planId,
      startDate: "2097-07-01",
    });
    assert.equal(hostelCalc.total, 115500);
    assert.deepEqual(
      hostelCalc.installments.map((i) => i.amount),
      [32625, 27625, 27625, 27625],
    );

    // 5. Add a custom 2-month payment plan and verify 6 installments summing exactly
    const [planRes] = await db.insert(paymentPlan).values({
      name: `Every 2 Months C10 ${suffix}`,
      monthsPerInstallment: 2,
      installmentsPerYear: 6,
      isActive: 1,
    });
    planBiMonthlyId = Number(planRes.insertId);

    const biMonthlyCalc = await calculateFeePlan({
      structureId,
      isHosteller: false,
      planId: planBiMonthlyId,
      startDate: "2097-07-01",
    });
    assert.equal(biMonthlyCalc.installments.length, 6);
    assert.equal(
      biMonthlyCalc.installments.reduce((s, i) => s + i.amountPaise, 0),
      biMonthlyCalc.totalPaise,
      "Bi-monthly installments must sum to exact paise total",
    );

    // 6. Test global Late Fee Rule (nullable headId)
    const [ruleRes] = await db.insert(lateFeeRule).values({
      headId: null,
      afterDays: 7,
      finePerDay: "50.00",
      maxFine: "1000.00",
      isActive: 1,
    });
    lateRuleId = Number(ruleRes.insertId);

    // 7. Copy the fee to the next academic year & confirm audit log
    const [mine] = (await listCopy(ay1Id, ay2Id)).filter((c) => c.course.programmeId === progId);
    assert.equal(mine.fees[0].lines.length, 4, "All 4 amounts must be copied");
    const [someone] = await db.select({ userId: userAccount.userId }).from(userAccount).limit(1);
    await copyFees({
      fromAyId: ay1Id,
      toAyId: ay2Id,
      fees: [{ programmeId: progId, yearNo: 1, lines: mine.fees[0].lines }],
      actorUserId: someone.userId,
    });
    const [copied] = await db.select().from(feeStructure).where(and(eq(feeStructure.programmeId, progId), eq(feeStructure.ayId, ay2Id)));
    duplicatedStructureId = copied.structureId;

    const dupAudit = await db
      .select()
      .from(auditLog)
      .where(
        and(
          eq(auditLog.entityName, "fee_structure"),
          eq(auditLog.entityId, String(duplicatedStructureId)),
        ),
      );
    assert.ok(dupAudit.length > 0, "Structure duplication must write audit log");

    console.log("C10 verification passed cleanly.");
  } finally {
    if (duplicatedStructureId) {
      await db
        .delete(auditLog)
        .where(
          and(
            eq(auditLog.entityName, "fee_structure"),
            eq(auditLog.entityId, String(duplicatedStructureId)),
          ),
        );
      await db
        .delete(feeStructureItem)
        .where(eq(feeStructureItem.structureId, duplicatedStructureId));
      await db
        .delete(feeStructure)
        .where(eq(feeStructure.structureId, duplicatedStructureId));
    }
    if (createdItemIds.length > 0) {
      await db
        .delete(feeStructureItem)
        .where(inArray(feeStructureItem.itemId, createdItemIds));
    }
    if (structureId) {
      await db.delete(feeStructure).where(eq(feeStructure.structureId, structureId));
    }
    if (lateRuleId) {
      await db.delete(lateFeeRule).where(eq(lateFeeRule.ruleId, lateRuleId));
    }
    if (planBiMonthlyId) {
      await db.delete(paymentPlan).where(eq(paymentPlan.planId, planBiMonthlyId));
    }
    const hIds = [headTuitionId, headExamId, headHostelId, headCautionId].filter(
      (x): x is number => x != null,
    );
    if (hIds.length > 0) {
      await db.delete(feeHead).where(inArray(feeHead.headId, hIds));
    }
    const ayIds = [ay1Id, ay2Id].filter((x): x is number => x != null);
    if (ayIds.length > 0) {
      await db.delete(academicYear).where(inArray(academicYear.ayId, ayIds));
    }
    if (progId) await db.delete(programme).where(eq(programme.programmeId, progId));
    if (deptId) await db.delete(department).where(eq(department.deptId, deptId));
    await pool.end();
  }
}

main().catch((err) => {
  console.error("C10 verification failed:", err);
  process.exit(1);
});
