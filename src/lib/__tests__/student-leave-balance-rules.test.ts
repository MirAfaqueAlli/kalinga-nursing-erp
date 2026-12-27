import assert from "node:assert/strict";
import { test } from "node:test";

import { allowedAfterRuleChange, validateLeaveApplication, type ValidateLeaveInput } from "../leave-rules";

test("a changed rule reaches students whose days still follow the old rule", () => {
  assert.equal(allowedAfterRuleChange({ currentAllowed: 10, oldAllowed: 10, newAllowed: 12 }), 12);
  assert.equal(allowedAfterRuleChange({ currentAllowed: null, oldAllowed: 0, newAllowed: 12 }), 12);
});

test("days set by hand stay when the rule changes", () => {
  assert.equal(allowedAfterRuleChange({ currentAllowed: 15, oldAllowed: 10, newAllowed: 12 }), 15);
});

test("a leave waiting for the Principal blocks overlapping dates and counts against the balance", () => {
  const input: ValidateLeaveInput = {
    leaveTypeId: 1,
    fromDate: "2027-01-04",
    toDate: "2027-01-05",
    halfDay: false,
    appliedDate: "2026-12-23",
    documentUrl: null,
    principalThresholdDays: 5,
    entitlement: {
      id: 1,
      leaveTypeId: 1,
      leaveTypeName: "Sick Leave",
      ayId: 1,
      designationId: null,
      allowedDays: 10,
      carryForwardDays: 0,
      maxConsecutiveDays: null,
      minNoticeDays: 0,
      requiresDocument: false,
      halfDayAllowed: false,
      allowExceed: false,
      isActive: true,
    },
    balance: { allowedDays: 10, availedDays: 0 },
    existingLeaves: [
      {
        leaveId: 1,
        leaveTypeId: 1,
        fromDate: "2027-01-01",
        toDate: "2027-01-09",
        days: 9,
        status: "coordinator_approved",
      },
    ],
  };
  const overlap = validateLeaveApplication(input);
  assert.equal(overlap.valid, false);
  assert.ok(overlap.errors.some((e) => e.includes("overlap")));
  const later = validateLeaveApplication({ ...input, fromDate: "2027-02-01", toDate: "2027-02-02" });
  assert.equal(later.valid, false);
  assert.ok(later.errors.some((e) => e.includes("Pending requests")));
});
