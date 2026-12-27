import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  detectSlotClashes,
  getIsoDayOfWeek,
  isDateWithinValidity,
  timesOverlap,
  validityRangesOverlap,
  type ExistingTimetableSlotInfo,
} from "../timetable-rules";

const baseSlot: ExistingTimetableSlotInfo = {
  slotId: 10,
  batchId: 1,
  sectionId: 1,
  staffId: 101,
  dayOfWeek: 1,
  startTime: "09:00:00",
  endTime: "10:00:00",
  validFrom: "2026-07-01",
  validTo: "2026-12-31",
  sectionLabel: "2026-30 · Sec A",
  courseLabel: "NUR101 Anatomy",
  staffName: "Dr. Priya",
  isActive: true,
};

describe("timetable date and overlap math", () => {
  it("computes ISO weekday consistently in UTC", () => {
    assert.equal(getIsoDayOfWeek("2026-12-07"), 1); // Monday
    assert.equal(getIsoDayOfWeek("2026-12-12"), 6); // Saturday
    assert.equal(getIsoDayOfWeek("2026-12-13"), 7); // Sunday
  });

  it("handles back-to-back vs overlapping slot times and validity windows", () => {
    assert.equal(timesOverlap("09:00", "10:00", "10:00", "11:00"), false);
    assert.equal(timesOverlap("09:00", "10:00", "09:30", "10:30"), true);
    assert.equal(
      validityRangesOverlap("2026-07-01", "2026-09-30", "2026-10-01", "2026-12-31"),
      false,
    );
    assert.equal(validityRangesOverlap(null, null, "2026-08-01", "2026-08-31"), true);
    assert.equal(isDateWithinValidity("2026-08-15", "2026-07-01", "2026-12-31"), true);
    assert.equal(isDateWithinValidity("2027-01-05", "2026-07-01", "2026-12-31"), false);
  });
});

describe("timetable clash detection", () => {
  it("flags section and faculty clashes independently with clear messages", () => {
    const clashRes = detectSlotClashes(
      {
        batchId: 1,
        sectionId: 1,
        staffId: 101,
        dayOfWeek: 1,
        startTime: "09:30",
        endTime: "10:30",
        validFrom: "2026-08-01",
        validTo: "2026-10-31",
      },
      [baseSlot],
    );

    assert.equal(clashRes.hasClash, true);
    assert.equal(clashRes.clashes.length, 2);
    assert.deepEqual(
      clashRes.clashes.map((c) => c.kind),
      ["section", "faculty"],
    );
    assert.ok(clashRes.clashes[1].message.includes("is already teaching"));
  });

  it("permits non-overlapping times, disjoint validity ranges, inactive slots, and editing self", () => {
    // Disjoint time
    assert.equal(
      detectSlotClashes(
        {
          batchId: 1,
          sectionId: 1,
          staffId: 101,
          dayOfWeek: 1,
          startTime: "10:00",
          endTime: "11:00",
          validFrom: "2026-07-01",
          validTo: "2026-12-31",
        },
        [baseSlot],
      ).hasClash,
      false,
    );

    // Disjoint validity dates
    assert.equal(
      detectSlotClashes(
        {
          batchId: 1,
          sectionId: 1,
          staffId: 101,
          dayOfWeek: 1,
          startTime: "09:00",
          endTime: "10:00",
          validFrom: "2027-01-01",
          validTo: "2027-06-30",
        },
        [baseSlot],
      ).hasClash,
      false,
    );

    // Same slotId ignored during update
    assert.equal(
      detectSlotClashes(
        {
          slotId: 10,
          batchId: 1,
          sectionId: 1,
          staffId: 101,
          dayOfWeek: 1,
          startTime: "09:00",
          endTime: "10:00",
          validFrom: "2026-07-01",
          validTo: "2026-12-31",
        },
        [baseSlot],
      ).hasClash,
      false,
    );

    // Inactive slot ignored
    assert.equal(
      detectSlotClashes(
        {
          batchId: 1,
          sectionId: 1,
          staffId: 101,
          dayOfWeek: 1,
          startTime: "09:00",
          endTime: "10:00",
          validFrom: null,
          validTo: null,
        },
        [{ ...baseSlot, isActive: false }],
      ).hasClash,
      false,
    );
  });

  it("handles whole-batch (sectionId = null) vs split sections cleanly", () => {
    const wholeBatchSlot: ExistingTimetableSlotInfo = {
      ...baseSlot,
      slotId: 11,
      sectionId: null,
      sectionLabel: "2026-30 (Whole Batch)",
    };

    // Another whole-batch slot on same batch clashes
    assert.equal(
      detectSlotClashes(
        {
          batchId: 1,
          sectionId: null,
          staffId: 109,
          dayOfWeek: 1,
          startTime: "09:15",
          endTime: "09:45",
          validFrom: null,
          validTo: null,
        },
        [wholeBatchSlot],
      ).hasClash,
      true,
    );

    // Specific section on same batch ALSO clashes with a whole-batch slot at the same time
    assert.equal(
      detectSlotClashes(
        {
          batchId: 1,
          sectionId: 2,
          staffId: 109,
          dayOfWeek: 1,
          startTime: "09:15",
          endTime: "09:45",
          validFrom: null,
          validTo: null,
        },
        [wholeBatchSlot],
      ).hasClash,
      true,
    );

    // Two different split sections (Sec 1 vs Sec 2) in same batch do NOT cohort-clash if staff differ
    assert.equal(
      detectSlotClashes(
        {
          batchId: 1,
          sectionId: 2,
          staffId: 109,
          dayOfWeek: 1,
          startTime: "09:15",
          endTime: "09:45",
          validFrom: null,
          validTo: null,
        },
        [baseSlot],
      ).hasClash,
      false,
    );
  });
});
