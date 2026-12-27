import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canTeach,
  coversToCancel,
  effectiveValidity,
  leaveCoversClass,
  lastDayWhenRemoved,
  planSlotEdit,
  slotRequirementError,
  validityIsEmpty,
  type SlotShape,
} from "../timetable-rules";

describe("canTeach", () => {
  it("allows teaching faculty and clinical instructors only", () => {
    assert.equal(canTeach("teaching"), true);
    assert.equal(canTeach("clinical_instructor"), true);
    for (const t of ["support", "admin", "non_teaching", null, undefined, ""]) assert.equal(canTeach(t), false);
  });
});

describe("slotRequirementError", () => {
  it("needs a teacher except for free periods", () => {
    assert.match(slotRequirementError({ slotTypeCode: "theory", staffId: null }) ?? "", /faculty/);
    assert.equal(slotRequirementError({ slotTypeCode: "free", staffId: null }), null);
  });
  it("needs no room for any class", () => {
    assert.equal(slotRequirementError({ slotTypeCode: "theory", staffId: 3 }), null);
    assert.equal(slotRequirementError({ slotTypeCode: "lab", staffId: 3 }), null);
    assert.equal(slotRequirementError({ slotTypeCode: "clinical", staffId: 3 }), null);
  });
});

describe("effectiveValidity", () => {
  it("limits an open-ended slot to its academic year", () => {
    assert.deepEqual(effectiveValidity(null, null, "2026-08-04", "2027-08-03"), {
      validFrom: "2026-08-04",
      validTo: "2027-08-03",
    });
  });
  it("keeps the narrower of the two ranges", () => {
    assert.deepEqual(effectiveValidity("2026-09-01", "2028-01-01", "2026-08-04", "2027-08-03"), {
      validFrom: "2026-09-01",
      validTo: "2027-08-03",
    });
  });
  it("flags dates outside the year", () => {
    assert.equal(validityIsEmpty(effectiveValidity("2027-09-01", null, "2026-08-04", "2027-08-03")), true);
    assert.equal(validityIsEmpty(effectiveValidity(null, null, null, null)), false);
  });
});

describe("leaveCoversClass", () => {
  const full = { halfDay: false, halfDaySlot: null };
  const first = { halfDay: true, halfDaySlot: "first_half" };
  const second = { halfDay: true, halfDaySlot: "second_half" };
  it("a full-day leave covers every class", () => {
    assert.equal(leaveCoversClass(full, "15:00:00", "16:00:00"), true);
  });
  it("first half: classes starting before the split", () => {
    assert.equal(leaveCoversClass(first, "09:00:00", "10:00:00"), true);
    assert.equal(leaveCoversClass(first, "14:00:00", "15:00:00"), false);
  });
  it("second half: classes ending after the split", () => {
    assert.equal(leaveCoversClass(second, "09:00:00", "10:00:00"), false);
    assert.equal(leaveCoversClass(second, "14:00:00", "15:00:00"), true);
    assert.equal(leaveCoversClass(second, "12:00:00", "13:00:00"), false);
  });
  it("a class across the split is covered by both halves", () => {
    assert.equal(leaveCoversClass(first, "12:30", "13:30"), true);
    assert.equal(leaveCoversClass(second, "12:30", "13:30"), true);
  });
  it("the split time is a setting", () => {
    assert.equal(leaveCoversClass(first, "12:30", "13:00", "12:00"), false);
  });
});

describe("coversToCancel", () => {
  it("cancels untaken covers and accepted ones from today on", () => {
    const ids = coversToCancel(
      [
        { subId: 1, status: "open", subDate: "2026-12-01" },
        { subId: 2, status: "assigned", subDate: "2026-12-30" },
        { subId: 3, status: "declined", subDate: "2026-12-30" },
        { subId: 4, status: "accepted", subDate: "2026-12-21" },
        { subId: 5, status: "accepted", subDate: "2026-12-20" },
        { subId: 6, status: "cancelled", subDate: "2026-12-30" },
        { subId: 7, status: "not_held", subDate: "2026-12-30" },
        { subId: 8, status: "not_needed", subDate: "2026-12-20" },
      ],
      "2026-12-21",
    );
    assert.deepEqual(ids, [1, 2, 3, 4, 7]);
  });
});

describe("planSlotEdit", () => {
  const base: SlotShape = {
    sectionId: null,
    staffId: 3,
    dayOfWeek: 1,
    startTime: "09:00:00",
    endTime: "10:00:00",
    slotTypeId: 688,
    validFrom: null,
    validTo: null,
  };
  const today = "2026-12-21";
  it("refuses a no-op and reversed dates", () => {
    assert.ok("error" in planSlotEdit({ before: base, after: { ...base, startTime: "09:00" }, hasHistory: false, today }));
    assert.ok("error" in planSlotEdit({ before: base, after: { ...base, staffId: 24, validTo: "2027-01-01" }, from: "2027-01-02", hasHistory: false, today }));
  });
  it("edits in place without history", () => {
    const p = planSlotEdit({ before: base, after: { ...base, staffId: 24 }, hasHistory: false, today });
    assert.deepEqual(p, { mode: "in_place", coversStale: true, validFrom: null, validTo: null });
  });
  it("edits dates in place even with history", () => {
    const p = planSlotEdit({ before: base, after: { ...base, validTo: "2027-03-31" }, hasHistory: true, today });
    assert.ok(!("error" in p) && p.mode === "in_place" && !p.coversStale);
  });
  it("splits at today when the class has history", () => {
    const p = planSlotEdit({ before: base, after: { ...base, slotTypeId: 689 }, hasHistory: true, today });
    assert.deepEqual(p, {
      mode: "split",
      coversStale: false,
      validFrom: today,
      validTo: null,
      oldValidTo: "2026-12-20",
    });
  });
  it("a split starting later ends the old row the day before", () => {
    const p = planSlotEdit({ before: base, after: { ...base, dayOfWeek: 2 }, from: "2027-01-04", hasHistory: false, today });
    assert.ok(!("error" in p) && p.mode === "split" && p.coversStale && p.oldValidTo === "2027-01-03");
  });
  it("starts the day after attendance was taken today", () => {
    const after = { ...base, staffId: 24 };
    const p = planSlotEdit({ before: base, after, hasHistory: true, lastHeld: today, today });
    assert.ok(!("error" in p) && p.validFrom === "2026-12-22" && p.oldValidTo === today);
    assert.ok("error" in planSlotEdit({ before: base, after, from: today, hasHistory: true, lastHeld: today, today }));
  });
  it("moves the first day of a class that has not begun", () => {
    const before = { ...base, validFrom: "2027-01-04" };
    const p = planSlotEdit({ before, after: before, from: "2027-01-11", hasHistory: false, today });
    assert.ok(!("error" in p) && p.mode === "in_place" && p.validFrom === "2027-01-11");
    const nextYear = planSlotEdit({ before: base, after: { ...base, staffId: 24 }, hasHistory: false, today, yearStart: "2027-08-04" });
    assert.ok(!("error" in nextYear) && nextYear.mode === "in_place" && nextYear.validFrom === null);
  });
  it("refuses a start in the past", () => {
    assert.ok("error" in planSlotEdit({ before: base, after: { ...base, staffId: 24 }, from: "2026-12-01", hasHistory: false, today }));
  });
  it("a removed class with records ends, one without goes", () => {
    assert.equal(lastDayWhenRemoved({ hasHistory: false, lastHeld: null, today }), null);
    assert.equal(lastDayWhenRemoved({ hasHistory: true, lastHeld: "2026-12-14", today }), "2026-12-20");
    assert.equal(lastDayWhenRemoved({ hasHistory: true, lastHeld: today, today }), today);
  });
  it("a split cannot end in the past", () => {
    assert.ok("error" in planSlotEdit({ before: base, after: { ...base, slotTypeId: 689, validTo: "2026-12-01" }, hasHistory: true, today }));
  });
});
