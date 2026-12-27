import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { getDocbookSections } from "../docbook-registry";
import {
  buildLeaveLedgerByType,
  validateLeaveApplication,
} from "../leave-rules";
import { buildMultiPageTextPdf, wrapPdfLines } from "../pdf";

describe("student leave ledger and rule engine", () => {
  it("groups approved leave spells under each type alongside allowed and availed totals", () => {
    const types = buildLeaveLedgerByType({
      balances: [
        { leaveTypeId: 1, leaveTypeName: "Annual Leave", allowedDays: 12, availedDays: 0 },
        { leaveTypeId: 2, leaveTypeName: "Sick Leave", allowedDays: 10, availedDays: 3 },
        { leaveTypeId: 3, leaveTypeName: "Others", allowedDays: 5, availedDays: 0 },
      ],
      leaves: [
        {
          leaveId: 11,
          leaveTypeId: 2,
          leaveTypeName: "Sick Leave",
          fromDate: "2026-08-10",
          toDate: "2026-08-12",
          days: 3,
          reason: "Fever",
          status: "approved",
        },
        {
          leaveId: 12,
          leaveTypeId: 3,
          leaveTypeName: "Others",
          fromDate: "2026-09-01",
          toDate: "2026-09-02",
          days: 2,
          reason: "Family",
          status: "pending",
        },
      ],
    });

    assert.equal(types.length, 3);
    const sick = types.find((t) => t.leaveTypeName === "Sick Leave")!;
    assert.equal(sick.allowedDays, 10);
    assert.equal(sick.availedDays, 3);
    assert.equal(sick.remainingDays, 7);
    assert.equal(sick.entries.length, 1);
    assert.equal(sick.entries[0].dateRangeLabel, "10/08/2026 - 12/08/2026");

    const others = types.find((t) => t.leaveTypeName === "Others")!;
    assert.equal(others.entries.length, 0);
  });

  it("enforces programme year leave rules cleanly with principal threshold", () => {
    const okResult = validateLeaveApplication({
      leaveTypeId: 2,
      fromDate: "2026-08-10",
      toDate: "2026-08-12",
      halfDay: false,
      appliedDate: "2026-08-09",
      documentUrl: "/api/files/leave-docs/note.pdf",
      principalThresholdDays: 5,
      entitlement: {
        id: 1,
        leaveTypeId: 2,
        leaveTypeName: "Sick Leave",
        ayId: 1,
        designationId: null,
        allowedDays: 10,
        carryForwardDays: 0,
        maxConsecutiveDays: 7,
        minNoticeDays: 0,
        requiresDocument: true,
        halfDayAllowed: false,
        allowExceed: false,
        isActive: true,
      },
      balance: { allowedDays: 10, availedDays: 0 },
      existingLeaves: [],
      scopeLabel: "programme year",
    });

    assert.equal(okResult.valid, true);
    assert.equal(okResult.days, 3);
    assert.equal(okResult.requiresPrincipal, false);

    const longMissingDoc = validateLeaveApplication({
      leaveTypeId: 2,
      fromDate: "2026-08-10",
      toDate: "2026-08-15",
      halfDay: false,
      appliedDate: "2026-08-09",
      documentUrl: null,
      principalThresholdDays: 5,
      entitlement: {
        id: 1,
        leaveTypeId: 2,
        leaveTypeName: "Sick Leave",
        ayId: 1,
        designationId: null,
        allowedDays: 10,
        carryForwardDays: 0,
        maxConsecutiveDays: 7,
        minNoticeDays: 0,
        requiresDocument: true,
        halfDayAllowed: false,
        allowExceed: false,
        isActive: true,
      },
      balance: { allowedDays: 10, availedDays: 0 },
      existingLeaves: [],
      scopeLabel: "programme year",
    });

    assert.equal(longMissingDoc.valid, false);
    assert.equal(longMissingDoc.requiresPrincipal, true);
    assert.ok(longMissingDoc.errors[0].includes("supporting document"));
  });

  it("marks docbook parts 1-4 ready for C6 and wraps/renders multi-page PDF cleanly", () => {
    const readyKeys = getDocbookSections({ readyOnly: true }).map((s) => s.key);
    for (const key of ["biodata", "previous_education", "documents", "leave_status"]) {
      assert.ok(readyKeys.includes(key), `Expected docbook part ${key} to be ready`);
    }

    const wrapped = wrapPdfLines("This is a sample certificate line that wraps nicely", 24);
    assert.ok(wrapped.length >= 2);

    const pdf = buildMultiPageTextPdf([
      [{ text: "Page 1", x: 50, y: 780, size: 12, font: "Helvetica-Bold" }],
      [{ text: "Page 2", x: 50, y: 780, size: 12 }],
    ]);
    const pdfStr = pdf.toString("utf8");
    assert.ok(pdfStr.startsWith("%PDF-1.4"));
    assert.ok(pdfStr.includes("/Count 2"));
  });
});
