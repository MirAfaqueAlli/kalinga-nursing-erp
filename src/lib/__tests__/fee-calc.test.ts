import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  computeFeePlanBreakdown,
  computeInstallmentDueDates,
  doesFeeHeadApply,
  normalizeFirstDueRule,
  paiseToRupees,
  toPaise,
  toSignedPaise,
  type FeeStructureItemInput,
  type PaymentPlanInput,
} from "../fee-calc";

const QUARTERLY_PLAN: PaymentPlanInput = {
  planId: 2,
  name: "Quarterly",
  monthsPerInstallment: 3,
  installmentsPerYear: 4,
};

const BI_MONTHLY_PLAN: PaymentPlanInput = {
  planId: 9,
  name: "Every 2 Months",
  monthsPerInstallment: 2,
  installmentsPerYear: 6,
};

const TRIMESTER_PLAN: PaymentPlanInput = {
  planId: 10,
  name: "Trimester",
  monthsPerInstallment: 4,
  installmentsPerYear: 3,
};

const SAMPLE_ITEMS: FeeStructureItemInput[] = [
  {
    itemId: 1,
    headId: 10,
    headName: "Tuition Fee",
    appliesTo: "all",
    isRefundable: false,
    amount: 60000,
    isOneTime: false,
  },
  {
    itemId: 2,
    headId: 11,
    headName: "Examination Fee",
    appliesTo: "all",
    isRefundable: false,
    amount: 2500,
    isOneTime: false,
  },
  {
    itemId: 3,
    headId: 12,
    headName: "Hostel Fee",
    appliesTo: "hostellers",
    isRefundable: false,
    amount: 48000,
    isOneTime: false,
  },
  {
    itemId: 4,
    headId: 13,
    headName: "Caution Deposit",
    appliesTo: "all",
    isRefundable: true,
    amount: 5000,
    isOneTime: true,
  },
];

describe("fee applicability rules & currency helpers", () => {
  it("evaluates all, hostellers, and day_scholars applicability accurately", () => {
    assert.equal(doesFeeHeadApply("all", true), true);
    assert.equal(doesFeeHeadApply("all", false), true);
    assert.equal(doesFeeHeadApply("hostellers", true), true);
    assert.equal(doesFeeHeadApply("hostellers", false), false);
    assert.equal(doesFeeHeadApply("day_scholars", true), false);
    assert.equal(doesFeeHeadApply("day_scholars", false), true);
  });

  it("converts rupee amounts to exact integer paise without floating drift", () => {
    assert.equal(toPaise(100.01), 10001);
    assert.equal(toPaise("62500.50"), 6250050);
    assert.equal(paiseToRupees(10001), 100.01);
  });
});

describe("computeFeePlanBreakdown", () => {
  it("computes B.Sc. Year 1 quarterly totals accurately for a day scholar vs hosteller", () => {
    const dayScholar = computeFeePlanBreakdown({
      items: SAMPLE_ITEMS,
      isHosteller: false,
      plan: QUARTERLY_PLAN,
      startDate: "2026-08-01",
    });

    // Day scholar excludes Hostel Fee (48,000): 60,000 + 2,500 + 5,000 = 67,500
    assert.equal(dayScholar.total, 67500);
    assert.equal(dayScholar.recurringTotal, 62500);
    assert.equal(dayScholar.oneTimeTotal, 5000);
    assert.equal(dayScholar.lines.length, 3);
    assert.equal(dayScholar.installments.length, 4);
    // Recurring 62,500 / 4 = 15,625 each; Inst #1 adds 5,000 one-time Caution Deposit = 20,625
    assert.deepEqual(
      dayScholar.installments.map((i) => i.amount),
      [20625, 15625, 15625, 15625],
    );

    const hosteller = computeFeePlanBreakdown({
      items: SAMPLE_ITEMS,
      isHosteller: true,
      plan: QUARTERLY_PLAN,
      startDate: "2026-08-01",
    });

    // Hosteller includes Hostel Fee (48,000): 67,500 + 48,000 = 115,500
    assert.equal(hosteller.total, 115500);
    assert.equal(hosteller.recurringTotal, 110500);
    assert.equal(hosteller.oneTimeTotal, 5000);
    assert.equal(hosteller.lines.length, 4);
    // 110,500 / 4 = 27,625 each; Inst #1 = 27,625 + 5,000 = 32,625
    assert.deepEqual(
      hosteller.installments.map((i) => i.amount),
      [32625, 27625, 27625, 27625],
    );
  });

  it("spreads integer-paise remainders onto Installment #1 and never loses paise", () => {
    // ₹10,000 / 3 installments -> 333334 + 333333 + 333333 paise = 1000000 paise
    const caseA = computeFeePlanBreakdown({
      items: [
        {
          itemId: 1,
          headId: 1,
          headName: "Tuition",
          appliesTo: "all",
          isRefundable: false,
          amount: 10000,
          isOneTime: false,
        },
      ],
      isHosteller: false,
      plan: TRIMESTER_PLAN,
      startDate: "2026-07-01",
    });
    assert.equal(caseA.totalPaise, 1000000);
    assert.deepEqual(
      caseA.installments.map((i) => i.amountPaise),
      [333334, 333333, 333333],
    );
    assert.equal(
      caseA.installments.reduce((s, i) => s + i.amountPaise, 0),
      caseA.totalPaise,
    );

    // ₹100.01 across 4 + ₹50.03 across 4 + ₹19.99 one-time
    // 10001 / 4 = 2500 rem 1; 5003 / 4 = 1250 rem 3 -> combined Inst#1 = 2501 + 1253 + 1999 = 5753
    // Inst#2..4 = 2500 + 1250 = 3750
    const caseB = computeFeePlanBreakdown({
      items: [
        {
          itemId: 1,
          headId: 1,
          headName: "Head A",
          appliesTo: "all",
          isRefundable: false,
          amount: 100.01,
          isOneTime: false,
        },
        {
          itemId: 2,
          headId: 2,
          headName: "Head B",
          appliesTo: "day_scholars",
          isRefundable: false,
          amount: 50.03,
          isOneTime: false,
        },
        {
          itemId: 3,
          headId: 3,
          headName: "Registration",
          appliesTo: "all",
          isRefundable: false,
          amount: 19.99,
          isOneTime: true,
        },
      ],
      isHosteller: false,
      plan: QUARTERLY_PLAN,
      startDate: "2026-07-01",
    });
    assert.equal(caseB.totalPaise, 17003);
    assert.deepEqual(
      caseB.installments.map((i) => i.amountPaise),
      [5753, 3750, 3750, 3750],
    );
    assert.equal(
      caseB.installments.reduce((s, i) => s + i.amountPaise, 0),
      caseB.totalPaise,
    );
  });

  it("supports custom payment plans (e.g. Every 2 Months -> 6 installments)", () => {
    const res = computeFeePlanBreakdown({
      items: [
        {
          itemId: 1,
          headId: 1,
          headName: "Annual Composite Fee",
          appliesTo: "all",
          isRefundable: false,
          amount: 60005,
          isOneTime: false,
        },
      ],
      isHosteller: true,
      plan: BI_MONTHLY_PLAN,
      startDate: "2026-06-01",
    });
    assert.equal(res.installments.length, 6);
    // 6000500 paise / 6 = 1000083 rem 2 -> Inst#1 = 1000085 (₹10,000.85), others 1000083 (₹10,000.83)
    assert.equal(res.installments[0].amount, 10000.85);
    assert.equal(res.installments[5].amount, 10000.83);
    assert.equal(
      res.installments.reduce((s, i) => s + i.amountPaise, 0),
      6000500,
    );
  });

  it("ignores inactive structure items cleanly", () => {
    const res = computeFeePlanBreakdown({
      items: [
        ...SAMPLE_ITEMS,
        {
          itemId: 99,
          headId: 99,
          headName: "Archived Extra",
          appliesTo: "all",
          isRefundable: false,
          amount: 99999,
          isOneTime: false,
          isActive: false,
        },
      ],
      isHosteller: false,
      plan: QUARTERLY_PLAN,
      startDate: "2026-08-01",
    });
    assert.equal(res.total, 67500);
  });
});

describe("installment due-date scheduling & due rule normalization", () => {
  it("respects admission_plus_days, due_day_of_month, and short-month clamping", () => {
    const dates = computeInstallmentDueDates({
      startDate: "2026-11-10",
      firstDueRule: { mode: "admission_plus_days", offsetDays: 10 },
      dueDayOfMonth: 31,
      monthsPerInstallment: 3,
      installmentsPerYear: 4,
    });
    assert.equal(dates[0], "2026-11-20");
    // +3 months in Feb 2027 clamps day 31 -> 2027-02-28
    assert.equal(dates[1], "2027-02-28");
    assert.equal(dates[2], "2027-05-31");
    assert.equal(dates[3], "2027-08-31");
  });

  it("uses academicYearStartDate when mode is academic_year_start", () => {
    const dates = computeInstallmentDueDates({
      startDate: "2026-07-10",
      academicYearStartDate: "2026-07-01",
      firstDueRule: { mode: "academic_year_start", offsetDays: 15 },
      dueDayOfMonth: 10,
      monthsPerInstallment: 6,
      installmentsPerYear: 2,
    });
    assert.deepEqual(dates, ["2026-07-16", "2027-01-10"]);
  });

  it("normalizes both object and legacy string first_due_rule values", () => {
    assert.deepEqual(normalizeFirstDueRule("academic_year_start + 7 days"), {
      mode: "academic_year_start",
      offsetDays: 7,
    });
    assert.deepEqual(
      normalizeFirstDueRule({ mode: "admission_plus_days", offsetDays: 20 }),
      {
        mode: "admission_plus_days",
        offsetDays: 20,
      },
    );
  });
});

describe("toSignedPaise", () => {
  it("keeps negative stored amounts that toPaise would drop", () => {
    // Fine waivers, deposit releases and refund reversals are stored as negative rows.
    assert.equal(toPaise("-300.00"), 0);
    assert.equal(toSignedPaise("-300.00"), -30000);
    assert.equal(toSignedPaise("300.00") + toSignedPaise("-300.00"), 0);
    assert.equal(toSignedPaise("0.1"), 10);
    assert.equal(toSignedPaise(null), 0);
    assert.equal(toSignedPaise("abc"), 0);
  });
});
