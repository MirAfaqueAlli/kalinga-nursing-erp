import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  clipApprovedLeaves,
  computeEntitledAllowedDays,
  countLeaveDays,
  formatIndiaDate,
  isNoLimitRule,
  leaveTypesSkippingHolidays,
  ownLeaveCancelError,
  validateLeaveApplication,
  type LeaveEntitlementRuleDTO,
} from "../leave-rules";

const baseCasualRule: LeaveEntitlementRuleDTO = {
  id: 1,
  leaveTypeId: 10,
  leaveTypeName: "Casual Leave",
  ayId: 1,
  designationId: 5,
  allowedDays: 12,
  carryForwardDays: 0,
  maxConsecutiveDays: 5,
  minNoticeDays: 1,
  requiresDocument: false,
  halfDayAllowed: true,
  allowExceed: false,
  isActive: true,
};

describe("leave entitlement & carry-forward calculations", () => {
  it("caps carried forward unused balance at carryForwardCap", () => {
    assert.equal(
      computeEntitledAllowedDays({
        baseAllowedDays: 12,
        carryForwardCap: 4,
        prevAllowedDays: 12,
        prevAvailedDays: 3,
      }),
      16,
    );
    assert.equal(
      computeEntitledAllowedDays({
        baseAllowedDays: 12,
        carryForwardCap: 4,
        prevAllowedDays: 12,
        prevAvailedDays: 10,
      }),
      14,
    );
    assert.equal(
      computeEntitledAllowedDays({
        baseAllowedDays: 12,
        carryForwardCap: 0,
        prevAllowedDays: 12,
        prevAvailedDays: 0,
      }),
      12,
    );
  });

  it("formats YYYY-MM-DD dates in Indian dd/mm/yyyy format", () => {
    assert.equal(formatIndiaDate("2026-06-15"), "15/06/2026");
  });
});

describe("validateLeaveApplication enforces all leave rules", () => {
  it("accepts a valid 2-day casual leave without Principal escalation", () => {
    const res = validateLeaveApplication({
      leaveTypeId: 10,
      fromDate: "2026-07-10",
      toDate: "2026-07-11",
      halfDay: false,
      appliedDate: "2026-07-08",
      documentUrl: null,
      principalThresholdDays: 3,
      entitlement: baseCasualRule,
      balance: { allowedDays: 12, availedDays: 0 },
      existingLeaves: [],
    });
    assert.equal(res.valid, true);
    assert.equal(res.days, 2);
    assert.equal(res.requiresPrincipal, false);
    assert.equal(res.exceededBalance, false);
  });

  it("flags requiresPrincipal when duration exceeds threshold setting", () => {
    const res = validateLeaveApplication({
      leaveTypeId: 10,
      fromDate: "2026-07-10",
      toDate: "2026-07-13",
      halfDay: false,
      appliedDate: "2026-07-08",
      documentUrl: null,
      principalThresholdDays: 3,
      entitlement: baseCasualRule,
      balance: { allowedDays: 12, availedDays: 0 },
      existingLeaves: [],
    });
    assert.equal(res.valid, true);
    assert.equal(res.days, 4);
    assert.equal(res.requiresPrincipal, true);
  });

  it("blocks insufficient balance when allowExceed is false", () => {
    const res = validateLeaveApplication({
      leaveTypeId: 10,
      fromDate: "2026-07-10",
      toDate: "2026-07-20", // 11 days
      halfDay: false,
      appliedDate: "2026-07-08",
      documentUrl: null,
      principalThresholdDays: 3,
      entitlement: { ...baseCasualRule, maxConsecutiveDays: null },
      balance: { allowedDays: 12, availedDays: 2 }, // 10 remaining
      existingLeaves: [],
    });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes("Insufficient leave balance")));
  });

  it("permits exceeding balance with warning when allowExceed is true", () => {
    const res = validateLeaveApplication({
      leaveTypeId: 10,
      fromDate: "2026-07-10",
      toDate: "2026-07-14", // 5 days
      halfDay: false,
      appliedDate: "2026-07-08",
      documentUrl: null,
      principalThresholdDays: 3,
      entitlement: { ...baseCasualRule, allowExceed: true },
      balance: { allowedDays: 12, availedDays: 10 }, // 2 remaining
      existingLeaves: [],
    });
    assert.equal(res.valid, true);
    assert.equal(res.exceededBalance, true);
    assert.equal(res.exceededByDays, 3);
    assert.ok(res.warnings.some((w) => w.includes("Exceeds remaining balance")));
  });

  it("enforces min_notice_days, max_consecutive_days, half_day, document & date overlap", () => {
    // Insufficient notice + missing document + half day multi-date
    const strictRule: LeaveEntitlementRuleDTO = {
      ...baseCasualRule,
      leaveTypeId: 20,
      leaveTypeName: "Sick Leave",
      minNoticeDays: 2,
      maxConsecutiveDays: 3,
      requiresDocument: true,
      halfDayAllowed: false,
    };

    const fail1 = validateLeaveApplication({
      leaveTypeId: 20,
      fromDate: "2026-07-10",
      toDate: "2026-07-11",
      halfDay: true,
      appliedDate: "2026-07-10",
      documentUrl: null,
      principalThresholdDays: 3,
      entitlement: strictRule,
      balance: { allowedDays: 10, availedDays: 0 },
      existingLeaves: [
        {
          leaveId: 99,
          leaveTypeId: 10,
          fromDate: "2026-07-11",
          toDate: "2026-07-12",
          days: 2,
          status: "approved",
        },
      ],
    });
    assert.equal(fail1.valid, false);
    assert.ok(fail1.errors.some((e) => e.includes("same date")));
    assert.ok(fail1.errors.some((e) => e.includes("Half-day leave is not allowed")));
    assert.ok(fail1.errors.some((e) => e.includes("before it starts")));
    assert.ok(fail1.errors.some((e) => e.includes("supporting document")));
    assert.ok(fail1.errors.some((e) => e.includes("overlap")));

    // Half-day allowed counts 0.5 days on single day
    const halfOk = validateLeaveApplication({
      leaveTypeId: 10,
      fromDate: "2026-07-15",
      toDate: "2026-07-15",
      halfDay: true,
      appliedDate: "2026-07-13",
      documentUrl: null,
      principalThresholdDays: 3,
      entitlement: baseCasualRule,
      balance: { allowedDays: 12, availedDays: 0 },
      existingLeaves: [],
    });
    assert.equal(halfOk.valid, true);
    assert.equal(halfOk.days, 0.5);
  });

  it("blocks pending + new total exceeding remaining when allowExceed is false", () => {
    const res = validateLeaveApplication({
      leaveTypeId: 10,
      fromDate: "2026-07-20",
      toDate: "2026-07-22", // 3 days
      halfDay: false,
      appliedDate: "2026-07-08",
      documentUrl: null,
      principalThresholdDays: 3,
      entitlement: baseCasualRule,
      balance: { allowedDays: 12, availedDays: 8 }, // 4 remaining
      existingLeaves: [
        {
          leaveId: 50,
          leaveTypeId: 10,
          fromDate: "2026-07-10",
          toDate: "2026-07-11", // 2 pending days
          days: 2,
          status: "pending",
        },
      ],
    });
    assert.equal(res.valid, false);
    assert.ok(res.errors.some((e) => e.includes("Pending requests")));
  });
});

describe("clipApprovedLeaves helper for getApprovedLeaveRanges", () => {
  it("clips overlapping approved leaves to the query window and ignores rejected/pending", () => {
    const clipped = clipApprovedLeaves(
      [
        {
          leaveId: 1,
          staffId: 7,
          leaveTypeId: 10,
          leaveTypeName: "Casual Leave",
          fromDate: "2026-06-28",
          toDate: "2026-07-03",
          days: 6,
          halfDay: false,
          halfDaySlot: null,
          reason: "Personal",
          status: "approved",
        },
        {
          leaveId: 2,
          staffId: 7,
          leaveTypeId: 10,
          leaveTypeName: "Casual Leave",
          fromDate: "2026-07-10",
          toDate: "2026-07-10",
          days: 0.5,
          halfDay: true,
          halfDaySlot: "first_half",
          reason: null,
          status: "pending",
        },
      ],
      "2026-07-01",
      "2026-07-31",
    );

    assert.equal(clipped.length, 1);
    assert.equal(clipped[0].clippedFrom, "2026-07-01");
    assert.equal(clipped[0].clippedTo, "2026-07-03");
  });
});

describe("leave days that skip Sundays and holidays", () => {
  // 2026-07-05 and 2026-07-12 are Sundays.
  it("counts every day without holidays given", () => {
    assert.equal(countLeaveDays("2026-07-04", "2026-07-06", false), 3);
  });
  it("leaves out Sundays and holidays", () => {
    assert.equal(countLeaveDays("2026-07-04", "2026-07-06", false, new Set()), 2);
    assert.equal(countLeaveDays("2026-07-04", "2026-07-06", false, new Set(["2026-07-06"])), 1);
    assert.equal(countLeaveDays("2026-07-04", "2026-07-13", false, new Set(["2026-07-12"])), 8);
  });
  it("a half day is 0.5, or nothing on a holiday", () => {
    assert.equal(countLeaveDays("2026-07-06", "2026-07-06", true, new Set()), 0.5);
    assert.equal(countLeaveDays("2026-07-05", "2026-07-05", true, new Set()), 0);
    assert.equal(countLeaveDays("2026-07-05", "2026-07-05", true), 0.5);
  });
  it("skips for Casual Leave until someone chooses", () => {
    const types = [
      { leaveTypeId: 1, name: "Casual Leave" },
      { leaveTypeId: 2, name: "Sick Leave" },
    ];
    assert.deepEqual([...leaveTypesSkippingHolidays(null, types)], [1]);
    assert.deepEqual([...leaveTypesSkippingHolidays([2], types)], [2]);
    assert.deepEqual([...leaveTypesSkippingHolidays([], types)], []);
  });

  const ask = {
    leaveTypeId: 10,
    fromDate: "2026-07-04",
    toDate: "2026-07-06",
    halfDay: false,
    appliedDate: "2026-07-01",
    documentUrl: null,
    principalThresholdDays: 3,
    entitlement: baseCasualRule,
    balance: { allowedDays: 2, availedDays: 0 },
    existingLeaves: [],
  };
  it("the days asked for and the balance use the same count", () => {
    assert.equal(validateLeaveApplication(ask).valid, false);
    const res = validateLeaveApplication({ ...ask, skipHolidays: new Set() });
    assert.equal(res.valid, true);
    assert.equal(res.days, 2);
  });
  it("refuses leave that is only a Sunday", () => {
    const res = validateLeaveApplication({ ...ask, fromDate: "2026-07-05", toDate: "2026-07-05", skipHolidays: new Set() });
    assert.equal(res.valid, false);
    assert.match(res.errors[0], /Sunday or holiday/);
  });
  it("another year's request blocks the dates, not the days", () => {
    const other = { leaveId: 1, leaveTypeId: 10, days: 2, status: "pending", otherYear: true };
    const free = { ...other, fromDate: "2026-06-01", toDate: "2026-06-02" };
    const clash = { ...other, fromDate: "2026-07-06", toDate: "2026-07-07" };
    assert.equal(validateLeaveApplication({ ...ask, skipHolidays: new Set(), existingLeaves: [free] }).valid, true);
    assert.equal(
      validateLeaveApplication({ ...ask, skipHolidays: new Set(), existingLeaves: [{ ...free, otherYear: false }] }).valid,
      false,
    );
    assert.equal(validateLeaveApplication({ ...ask, skipHolidays: new Set(), existingLeaves: [clash] }).valid, false);
  });
});

describe("unpaid leave and cancelling one's own leave", () => {
  it("no days and 'can go over' means no limit, until days are given by hand", () => {
    assert.equal(isNoLimitRule({ allowedDays: 0, allowExceed: true }), true);
    assert.equal(isNoLimitRule({ allowedDays: 0, allowExceed: true }, { allowedDays: 0 }), true);
    assert.equal(isNoLimitRule({ allowedDays: 0, allowExceed: true }, { allowedDays: 3 }), false);
    assert.equal(isNoLimitRule({ allowedDays: 0, allowExceed: false }), false);
    assert.equal(isNoLimitRule({ allowedDays: 5, allowExceed: true }), false);
  });
  it("no-limit leave is never short of days", () => {
    const res = validateLeaveApplication({
      leaveTypeId: 10,
      fromDate: "2026-07-01",
      toDate: "2026-07-30",
      halfDay: false,
      appliedDate: "2026-06-01",
      documentUrl: null,
      principalThresholdDays: 3,
      entitlement: { ...baseCasualRule, allowedDays: 0, allowExceed: true, maxConsecutiveDays: null },
      balance: { allowedDays: 0, availedDays: 40 },
      existingLeaves: [],
    });
    assert.equal(res.valid, true);
    assert.deepEqual(res.warnings, []);
    assert.equal(res.exceededBalance, false);
  });
  it("approved leave can be cancelled by its owner only before it starts", () => {
    const today = "2026-07-10";
    assert.equal(ownLeaveCancelError({ status: "approved", fromDate: "2026-07-11", today }), null);
    assert.match(ownLeaveCancelError({ status: "approved", fromDate: "2026-07-10", today }) ?? "", /already started/);
    assert.equal(ownLeaveCancelError({ status: "pending", fromDate: "2026-07-01", today }), null);
    assert.match(ownLeaveCancelError({ status: "cancelled", fromDate: "2026-07-11", today }) ?? "", /already cancelled/);
  });
});
