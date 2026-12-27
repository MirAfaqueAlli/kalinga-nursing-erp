import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  computeAttendanceStats,
  computeDurationHours,
  doesStatusCountAsPresent,
  evaluateEnrollmentEligibility,
  evaluateOfferingEligibility,
  hospitalDutyCode,
  isCorrectionOver,
  matchLeaveStatusFromLeaveType,
  resolveSessionCategory,
  withHospitalRule,
} from "../attendance-rules";

describe("classes missed for hospital duty", () => {
  const master = [
    { code: "present", extra: { counts_as_present: true } },
    { code: "absent", extra: { counts_as_present: false } },
    { code: "hospital_duty", extra: { counts_as_present: false } },
  ];
  const stats = (countsAsPresent: boolean, codes: string[]) => {
    const statuses = withHospitalRule(master, countsAsPresent);
    return computeAttendanceStats(
      codes.map((statusCode) => ({
        offeringId: 1,
        sessionTypeCode: "theory",
        durationHours: 1,
        statusCode,
        statusExtra: statuses.find((x) => x.code === statusCode)?.extra,
      })),
      { countLeaveAsPresent: false },
    );
  };
  const codes = ["present", "present", "present", "absent", "hospital_duty", "hospital_duty"];
  it("are neither held nor attended", () => {
    const s = stats(false, codes);
    assert.deepEqual([s.classesHeld, s.classesAttended, s.hoursHeld, s.hoursAttended, s.percentage], [4, 3, 4, 3, 75]);
    assert.equal(stats(false, ["hospital_duty"]).percentage, null);
  });
  it("count as present when the college says so", () => {
    const s = stats(true, codes);
    assert.deepEqual([s.classesHeld, s.classesAttended], [6, 5]);
  });
  it("are marked on duty, as before, until the mark is there", () => {
    assert.equal(hospitalDutyCode(master), "hospital_duty");
    assert.equal(hospitalDutyCode([{ code: "present" }]), "on_duty");
  });
});

describe("attendance duration & category helpers", () => {
  it("computes duration in decimal hours accurately from slot times with safe fallback", () => {
    assert.equal(computeDurationHours("09:00:00", "10:00:00"), 1);
    assert.equal(computeDurationHours("09:00", "10:30"), 1.5);
    assert.equal(computeDurationHours("14:00:00", "17:15:00"), 3.25);
    assert.equal(computeDurationHours("11:00", "10:00", 2), 2);
    assert.equal(computeDurationHours(null, null, 1.5), 1.5);
  });

  it("classifies theory vs practical/clinical sessions via master metadata or code", () => {
    assert.equal(resolveSessionCategory("theory", { category: "theory" }), "theory");
    assert.equal(
      resolveSessionCategory("practical", { category: "practical" }),
      "practical",
    );
    assert.equal(
      resolveSessionCategory("clinical", { category: "practical" }),
      "practical",
    );
    assert.equal(
      resolveSessionCategory("ward_round", { category: "clinical" }),
      "practical",
    );
    assert.equal(resolveSessionCategory("clinical", null), "practical");
    assert.equal(resolveSessionCategory(null, null), "theory");
  });

  it("distinguishes On-Duty leave types from standard student leave types", () => {
    assert.equal(matchLeaveStatusFromLeaveType("On Duty (OD)"), "on_duty");
    assert.equal(matchLeaveStatusFromLeaveType("College OD Leave"), "on_duty");
    assert.equal(matchLeaveStatusFromLeaveType("Medical Leave"), "leave");
    assert.equal(matchLeaveStatusFromLeaveType(null), "leave");
  });
});

describe("status counts_as_present & count_leave_as_present rules", () => {
  it("respects extra.counts_as_present for custom statuses and leave setting override", () => {
    assert.equal(
      doesStatusCountAsPresent({
        statusCode: "present",
        statusExtra: { counts_as_present: true },
        countLeaveAsPresent: false,
      }),
      true,
    );
    assert.equal(
      doesStatusCountAsPresent({
        statusCode: "absent",
        statusExtra: { counts_as_present: false },
        countLeaveAsPresent: true,
      }),
      false,
    );
    assert.equal(
      doesStatusCountAsPresent({
        statusCode: "on_duty",
        statusExtra: { counts_as_present: true, is_on_duty: true },
        countLeaveAsPresent: false,
      }),
      true,
    );
    // Approved leave depends on attendance.count_leave_as_present setting
    assert.equal(
      doesStatusCountAsPresent({
        statusCode: "leave",
        statusExtra: { counts_as_present: false, is_leave: true },
        countLeaveAsPresent: false,
      }),
      false,
    );
    assert.equal(
      doesStatusCountAsPresent({
        statusCode: "leave",
        statusExtra: { counts_as_present: false, is_leave: true },
        countLeaveAsPresent: true,
      }),
      true,
    );
    // Custom admin-added status flagged counts_as_present: true
    assert.equal(
      doesStatusCountAsPresent({
        statusCode: "symposium",
        statusExtra: { counts_as_present: true },
        countLeaveAsPresent: false,
      }),
      true,
    );
    // Custom admin-added status flagged counts_as_present: false
    assert.equal(
      doesStatusCountAsPresent({
        statusCode: "suspended",
        statusExtra: { counts_as_present: false },
        countLeaveAsPresent: true,
      }),
      false,
    );
  });
});

describe("percentage math & theory/practical split calculations", () => {
  it("computes class counts, weighted hours, and theory/practical percentages accurately", () => {
    const entries = [
      // Subject 1: Theory 2h present, Theory 1h leave, Practical 3h absent, Practical 3h on_duty
      {
        offeringId: 10,
        sessionTypeCode: "theory",
        sessionTypeExtra: { category: "theory" },
        durationHours: 2,
        statusCode: "present",
        statusExtra: { counts_as_present: true },
      },
      {
        offeringId: 10,
        sessionTypeCode: "theory",
        sessionTypeExtra: { category: "theory" },
        durationHours: 1,
        statusCode: "leave",
        statusExtra: { counts_as_present: false, is_leave: true },
      },
      {
        offeringId: 10,
        sessionTypeCode: "practical",
        sessionTypeExtra: { category: "practical" },
        durationHours: 3,
        statusCode: "absent",
        statusExtra: { counts_as_present: false },
      },
      {
        offeringId: 10,
        sessionTypeCode: "clinical",
        sessionTypeExtra: { category: "practical" },
        durationHours: 3,
        statusCode: "on_duty",
        statusExtra: { counts_as_present: true, is_on_duty: true },
      },
    ];

    // With countLeaveAsPresent = false:
    // Total held: 9h (4 classes), attended: 2 + 3 = 5h (2 classes) -> 5/9 = 55.56%
    // Theory: 2/3h = 66.67%, Practical: 3/6h = 50%
    const statsNoLeave = computeAttendanceStats(entries, {
      countLeaveAsPresent: false,
    });
    assert.equal(statsNoLeave.classesHeld, 4);
    assert.equal(statsNoLeave.classesAttended, 2);
    assert.equal(statsNoLeave.hoursHeld, 9);
    assert.equal(statsNoLeave.hoursAttended, 5);
    assert.equal(statsNoLeave.percentage, 55.56);
    assert.equal(statsNoLeave.theory.percentage, 66.67);
    assert.equal(statsNoLeave.practical.percentage, 50);

    // With countLeaveAsPresent = true:
    // Total attended becomes 6/9h (3/4 classes) -> 66.67%, Theory becomes 3/3h = 100%
    const statsWithLeave = computeAttendanceStats(entries, {
      countLeaveAsPresent: true,
    });
    assert.equal(statsWithLeave.classesAttended, 3);
    assert.equal(statsWithLeave.hoursAttended, 6);
    assert.equal(statsWithLeave.percentage, 66.67);
    assert.equal(statsWithLeave.theory.percentage, 100);
    assert.equal(statsWithLeave.practical.percentage, 50);
  });
});

describe("locking & exam eligibility rules", () => {
  it("lets saved attendance be corrected for some hours after saving", () => {
    const savedAt = Date.parse("2026-12-05T10:00:00+05:30");
    const at = (iso: string, isLocked = 0, correctHours = 24) =>
      isCorrectionOver({ isLocked, savedAt, correctHours, now: Date.parse(iso) });
    assert.equal(at("2026-12-06T09:59:00+05:30"), false);
    assert.equal(at("2026-12-06T10:00:00+05:30"), true);
    // Locked by hand earlier: stays locked.
    assert.equal(at("2026-12-05T10:01:00+05:30", 1), true);
    assert.equal(at("2026-12-05T10:00:00+05:30", 0, 0), true);
  });

  it("evaluates offering & enrollment eligibility with clear failure reasons", () => {
    const passOffering = evaluateOfferingEligibility({
      theoryHoursHeld: 10,
      theoryPercentage: 80,
      practicalHoursHeld: 10,
      practicalPercentage: 80,
      minTheoryPct: 75,
      minPracticalPct: 80,
    });
    assert.equal(passOffering.eligible, true);
    assert.deepEqual(passOffering.reasons, []);

    const failPractical = evaluateEnrollmentEligibility({
      theoryPercentage: 82,
      practicalPercentage: 78,
      minTheoryPct: 75,
      minPracticalPct: 80,
      offerings: [
        {
          offeringId: 5,
          courseCode: "NUR102",
          courseTitle: "Fundamentals of Nursing",
          theoryHoursHeld: 10,
          theoryPercentage: 82,
          practicalHoursHeld: 10,
          practicalPercentage: 78,
          overallPercentage: 80,
        },
      ],
    });
    assert.equal(failPractical.eligible, false);
    assert.equal(failPractical.reasons.length, 2);
    assert.match(failPractical.reasons[0], /practical attendance is 78\.00%/i);
    assert.match(failPractical.reasons[1], /NUR102.*Practical 78\.00%/i);
  });
});
