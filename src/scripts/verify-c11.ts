import { config } from "dotenv";

config({ path: ".env.local" });
// The pretend payment company is closed everywhere else.
process.env.FEES_TEST_PAYMENTS = "1";

import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";

import { and, eq, inArray, ne } from "drizzle-orm";

async function main() {
  const { db, pool } = await import("../db");
  const {
    academicYear,
    auditLog,
    batch,
    billingSequence,
    concession,
    department,
    enrollment,
    feeHead,
    feeInstallment,
    feeStructure,
    feeStructureItem,
    institution,
    invoice,
    invoiceLine,
    payment,
    paymentDetail,
    paymentGatewayOrder,
    paymentPlan,
    permission,
    programme,
    receipt,
    refund,
    student,
    studentFeePlan,
  } = await import("../db/schema");
  const {
    addStudentConcessionTx,
    assignOrUpdateStudentFeePlan,
    createInvoiceLine,
    createOnlinePaymentOrder,
    finalizeOnlineGatewayOrder,
    getDues,
    hasClearedDues,
    recordFeePayment,
    recordReceiptPrint,
    syncEnrollmentFeePlanAfterHostellerChange,
  } = await import("../lib/billing");
  const { isMissingTable } = await import("../lib/db-errors");
  const { computeStubPaymentRefSignature } = await import("../lib/payment-gateway");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const { FEES_PERMISSIONS } = await import("../lib/permissions");

  const suffix = randomBytes(3).toString("hex");
  let deptId: number | null = null;
  let progId: number | null = null;
  let batchId: number | null = null;
  let ayId: number | null = null;
  let student1Id: number | null = null;
  let student2Id: number | null = null;
  let enrHostelId: number | null = null;
  let enrDayId: number | null = null;
  let headTuitionId: number | null = null;
  let headHostelId: number | null = null;
  let headCautionId: number | null = null;
  let structureId: number | null = null;
  const createdItemIds: number[] = [];

  try {
    await syncPermissionsToDb({ force: true });
    const dbPerms = await db
      .select({ code: permission.code })
      .from(permission)
      .where(inArray(permission.code, [...FEES_PERMISSIONS]));
    assert.equal(dbPerms.length, FEES_PERMISSIONS.length);

    const [instRow] = await db.select().from(institution).limit(1);
    assert.ok(instRow, "Institution must exist");

    const plans = await db.select().from(paymentPlan).where(eq(paymentPlan.isActive, 1));
    const quarterly = plans.find((p) => p.name === "Quarterly");
    assert.ok(quarterly, "Seeded Quarterly plan required");

    // 1. Setup isolated programme, batch, AY, fee structure, and two students
    const [deptRes] = await db.insert(department).values({
      institutionId: instRow.institutionId,
      name: `C11 Dept ${suffix}`,
      isActive: 1,
    });
    deptId = Number(deptRes.insertId);

    const [progRes] = await db.insert(programme).values({
      deptId,
      name: `B.Sc C11 ${suffix}`,
      durationYears: 4,
      totalSemesters: 8,
      intakeSeats: 60,
      isActive: 1,
    });
    progId = Number(progRes.insertId);

    const [batchRes] = await db.insert(batch).values({
      programmeId: progId,
      startYear: 2096,
      endYear: 2100,
      name: `C11-Batch-${suffix}`,
      isActive: 1,
    });
    batchId = Number(batchRes.insertId);

    const [ayRes] = await db.insert(academicYear).values({
      institutionId: instRow.institutionId,
      label: `2096-${suffix}`,
      startDate: "2096-06-01",
      endDate: "2097-05-31",
      isCurrent: 0,
    });
    ayId = Number(ayRes.insertId);

    const [hTuition] = await db.insert(feeHead).values({
      name: `Tuition C11 ${suffix}`,
      appliesTo: "all",
      isRefundable: 0,
      isActive: 1,
    });
    headTuitionId = Number(hTuition.insertId);

    const [hHostel] = await db.insert(feeHead).values({
      name: `Hostel C11 ${suffix}`,
      appliesTo: "hostellers",
      isRefundable: 0,
      isActive: 1,
    });
    headHostelId = Number(hHostel.insertId);

    const [hCaution] = await db.insert(feeHead).values({
      name: `Caution C11 ${suffix}`,
      appliesTo: "all",
      isRefundable: 1,
      isActive: 1,
    });
    headCautionId = Number(hCaution.insertId);

    const [stRes] = await db.insert(feeStructure).values({
      programmeId: progId,
      ayId,
      yearNo: 1,
      name: `B.Sc Year 1 C11 (${suffix})`,
      isActive: 1,
    });
    structureId = Number(stRes.insertId);

    for (const row of [
      { headId: headTuitionId, amount: "60000.00", isOneTime: 0 },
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

    const [s1Res] = await db.insert(student).values({
      admissionNo: `ADM11A-${suffix}`,
      name: `Hosteller Student ${suffix}`,
      status: "active",
    });
    student1Id = Number(s1Res.insertId);

    const [s2Res] = await db.insert(student).values({
      admissionNo: `ADM11B-${suffix}`,
      name: `Day Scholar Student ${suffix}`,
      status: "active",
    });
    student2Id = Number(s2Res.insertId);

    const [e1Res] = await db.insert(enrollment).values({
      studentId: student1Id,
      batchId,
      ayId,
      yearNo: 1,
      semesterNo: 1,
      isHosteller: 1,
      status: "active",
    });
    enrHostelId = Number(e1Res.insertId);

    const [e2Res] = await db.insert(enrollment).values({
      studentId: student2Id,
      batchId,
      ayId,
      yearNo: 1,
      semesterNo: 1,
      isHosteller: 0,
      status: "active",
    });
    enrDayId = Number(e2Res.insertId);

    // 2. Assign Quarterly plan to Hosteller (60,000 + 48,000 + 5,000 = 1,13,000)
    const hostelAssign = await assignOrUpdateStudentFeePlan({
      enrollmentId: enrHostelId,
      structureId,
      paymentPlanId: quarterly.planId,
      chosenOn: "2096-07-01",
    });
    assert.equal(hostelAssign.installmentCount, 4);
    assert.equal(hostelAssign.netPayable, 113000);

    // Assign Quarterly plan to Day Scholar (60,000 + 5,000 = 65,000 < 1,13,000)
    const dayAssign = await assignOrUpdateStudentFeePlan({
      enrollmentId: enrDayId,
      structureId,
      paymentPlanId: quarterly.planId,
      chosenOn: "2096-07-01",
    });
    assert.equal(dayAssign.netPayable, 65000);

    // 3. Collect Q1 payment for Hosteller (27,000 + 5,000 = 32,000) & verify idempotency
    const pay1 = await recordFeePayment({
      invoiceId: hostelAssign.invoiceId,
      amountRupees: 32000,
      modeCodeOrId: "cash",
      paidOnIso: "2096-07-05",
      idempotencyKey: `c11_idem1_${suffix}`,
    });
    assert.equal(pay1.duplicate, false);

    const pay1Replay = await recordFeePayment({
      invoiceId: hostelAssign.invoiceId,
      amountRupees: 32000,
      modeCodeOrId: "cash",
      paidOnIso: "2096-07-05",
      idempotencyKey: `c11_idem1_${suffix}`,
    });
    assert.equal(pay1Replay.duplicate, true);
    assert.equal(pay1Replay.receiptNo, pay1.receiptNo);

    // 4. Pay again partially (10,000 on Q2) -> sequential receipt #2 + partial status
    const pay2 = await recordFeePayment({
      invoiceId: hostelAssign.invoiceId,
      amountRupees: 10000,
      modeCodeOrId: "upi",
      paidOnIso: "2096-07-06",
      idempotencyKey: `c11_idem2_${suffix}`,
    });
    assert.notEqual(pay2.receiptNo, pay1.receiptNo);

    // The first print is the original, the next ones are duplicates
    for (const copy of [0, 1, 2]) {
      assert.equal((await recordReceiptPrint({ receiptId: pay1.receiptId, actorUserId: null })).copy, copy);
    }

    // 5. Cross-chunk service test: createInvoiceLine + hasClearedDues + getDues
    await createInvoiceLine({
      enrollmentId: enrHostelId,
      description: "Library Book Fine C11 Test",
      amount: 500,
    });
    assert.equal(await hasClearedDues(enrHostelId), false);
    const duesHostel = await getDues(enrHostelId);
    assert.equal(duesHostel.totalDue, 113500 - 42000); // 71,500 due

    // 6. A fee taken off again
    const [userRow] = await db
      .select({ userId: (await import("../db/schema")).userAccount.userId })
      .from((await import("../db/schema")).userAccount)
      .limit(1);
    await db.transaction((tx) =>
      addStudentConcessionTx({ enrollmentId: enrHostelId!, amountRupees: 7000, reason: "Fee taken back verify", actorUserId: userRow.userId }, tx),
    );
    const duesAfterDiscounts = await getDues(enrHostelId);
    assert.equal(duesAfterDiscounts.discountAmount, 7000);
    assert.equal(duesAfterDiscounts.totalDue, 64500);

    // 7. Refund request & processing (immutable reversal row!)
    const { askRefund, approveRefund, payRefund } = await import("../lib/refunds");
    const [otherRow] = await db
      .select({ userId: (await import("../db/schema")).userAccount.userId })
      .from((await import("../db/schema")).userAccount)
      .where(ne((await import("../db/schema")).userAccount.userId, userRow.userId))
      .limit(1);
    const { requestId } = await askRefund({
      enrollmentId: enrHostelId,
      kind: "payment",
      paymentId: pay2.paymentId,
      amountPaise: 200000,
      reason: "Partial refund verify",
      actorUserId: userRow.userId,
    });
    await assert.rejects(approveRefund({ requestId, actorUserId: userRow.userId }), /somebody else/);
    await approveRefund({ requestId, actorUserId: otherRow.userId });
    await payRefund({ requestId, mode: "neft", number: "VERIFY-UTR", actorUserId: userRow.userId });
    const [back] = await db.select({ amount: payment.amount }).from(payment).where(eq(payment.reversedPaymentId, pay2.paymentId));
    assert.equal(Number(back.amount), -2000, "Must create negative reversal payment row");

    const duesAfterRefund = await getDues(enrHostelId);
    assert.equal(duesAfterRefund.totalDue, 66500);

    // 8. Test C5 hosteller sync hook + online gateway flow on Student B
    await db
      .update(enrollment)
      .set({ isHosteller: 1 })
      .where(eq(enrollment.enrollmentId, enrDayId));
    const synced = await syncEnrollmentFeePlanAfterHostellerChange({
      enrollmentId: enrDayId,
    });
    assert.equal(synced.updated, true);
    assert.equal(synced.netPayable, 113000);

    const gwOrd = await createOnlinePaymentOrder({
      enrollmentId: enrDayId,
      amountRupees: 20000,
      actorUserId: userRow.userId,
    });
    const gwSig = computeStubPaymentRefSignature(gwOrd.gatewayOrderRef, "GW_REF_1");
    const gwFin = await finalizeOnlineGatewayOrder({
      gatewayOrderRef: gwOrd.gatewayOrderRef,
      gatewayPaymentRef: "GW_REF_1",
      signature: gwSig,
      actorUserId: userRow.userId,
    });
    assert.equal(gwFin.verified, true);
    assert.ok(gwFin.receiptNo);

    console.log("C11 verification passed cleanly.");
  } finally {
    const enrIds = [enrHostelId, enrDayId].filter((x): x is number => x != null);
    if (enrIds.length > 0) {
      const invRows = await db
        .select({ invoiceId: invoice.invoiceId })
        .from(invoice)
        .where(inArray(invoice.enrollmentId, enrIds));
      const invIds = invRows.map((r) => r.invoiceId);
      if (invIds.length > 0) {
        const payRows = await db
          .select({ paymentId: payment.paymentId })
          .from(payment)
          .where(inArray(payment.invoiceId, invIds));
        const payIds = payRows.map((p) => p.paymentId);
        if (payIds.length > 0) {
          const { refundRequest, refundRequestPart } = await import("../db/schema");
          await db.delete(refundRequestPart).where(
            inArray(refundRequestPart.refundId, db.select({ id: refund.refundId }).from(refund).where(inArray(refund.paymentId, payIds))),
          );
          await db.delete(refundRequest).where(inArray(refundRequest.enrollmentId, enrIds));
          await db.delete(refund).where(inArray(refund.paymentId, payIds));
          await db.delete(receipt).where(inArray(receipt.paymentId, payIds));
          await db
            .delete(paymentGatewayOrder)
            .where(inArray(paymentGatewayOrder.invoiceId, invIds));
          await db
            .delete(paymentDetail)
            .where(inArray(paymentDetail.paymentId, payIds))
            .catch((e: unknown) => {
              // Database change 69 not run yet.
              if (!isMissingTable(e)) throw e;
            });
          // Delete reversal entries first so self-FK reversed_payment_id clears cleanly
          await db
            .delete(payment)
            .where(and(inArray(payment.invoiceId, invIds), eq(payment.isReversal, 1)));
          await db.delete(payment).where(inArray(payment.invoiceId, invIds));
        }
        await db.delete(feeInstallment).where(inArray(feeInstallment.invoiceId, invIds));
        await db.delete(invoiceLine).where(inArray(invoiceLine.invoiceId, invIds));
        await db.delete(invoice).where(inArray(invoice.invoiceId, invIds));
      }
      await db.delete(concession).where(inArray(concession.enrollmentId, enrIds));
      await db.delete(studentFeePlan).where(inArray(studentFeePlan.enrollmentId, enrIds));
      await db.delete(enrollment).where(inArray(enrollment.enrollmentId, enrIds));
    }
    if (ayId) {
      await db.delete(billingSequence).where(eq(billingSequence.ayId, ayId));
    }
    const stIds = [student1Id, student2Id].filter((x): x is number => x != null);
    if (stIds.length > 0) {
      await db.delete(student).where(inArray(student.studentId, stIds));
    }
    if (createdItemIds.length > 0) {
      await db
        .delete(feeStructureItem)
        .where(inArray(feeStructureItem.itemId, createdItemIds));
    }
    if (structureId) {
      await db.delete(feeStructure).where(eq(feeStructure.structureId, structureId));
    }
    const hIds = [headTuitionId, headHostelId, headCautionId].filter(
      (x): x is number => x != null,
    );
    if (hIds.length > 0) {
      await db.delete(feeHead).where(inArray(feeHead.headId, hIds));
    }
    if (batchId) await db.delete(batch).where(eq(batch.batchId, batchId));
    if (ayId) await db.delete(academicYear).where(eq(academicYear.ayId, ayId));
    if (progId) await db.delete(programme).where(eq(programme.programmeId, progId));
    if (deptId) await db.delete(department).where(eq(department.deptId, deptId));
    if (enrIds.length > 0) {
      await db
        .delete(auditLog)
        .where(and(eq(auditLog.entityName, "student_fee_plan"), inArray(auditLog.entityId, enrIds.map(String))));
    }
    await pool.end();
  }
}

main().catch((err) => {
  console.error("C11 verification failed:", err);
  process.exit(1);
});
