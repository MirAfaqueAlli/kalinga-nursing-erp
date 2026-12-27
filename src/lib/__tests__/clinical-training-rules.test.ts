import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addDaysIso,
  areaSeatsLeft,
  canActOnRotation,
  canReviewLog,
  clinicalComponentForCourse,
  clinicalHoursShortages,
  computeProcedureProgress,
  countDutyDays,
  defaultRotationHours,
  dutyDateError,
  dutyHoursFor,
  eachDateIso,
  findPostingClash,
  isOccupyingPosting,
  isSundayIso,
  laterPostingForCourse,
  logDateError,
  mouCoversPeriod,
  patientRefError,
  peakOccupancy,
  postingCompletionCheck,
  postingHoursFromAttendance,
  rotationPhase,
  summariseDuty,
  validateRotationInput,
  canPlanForBatch,
  isWithinDates,
  rescheduleError,
  emailNoticeText,
  mergeEmailNotices,
  rotationChanges,
} from "../clinical-training-rules";
import { ALL_PERMISSIONS, ROLE_PERMISSIONS } from "../permissions";

describe("dates and duty days", () => {
  it("recognises Sundays", () => {
    assert.equal(isSundayIso("2026-12-20"), true);
    assert.equal(isSundayIso("2026-12-19"), false);
  });

  it("walks inclusive ranges across month ends", () => {
    assert.deepEqual(eachDateIso("2026-12-30", "2027-01-02"), [
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
    ]);
    assert.deepEqual(eachDateIso("2026-12-02", "2026-12-01"), []);
    assert.equal(addDaysIso("2028-02-28", 1), "2028-02-29");
  });

  it("skips Sundays and holidays when counting duty days", () => {
    // Mon 14 Dec .. Sun 27 Dec 2026: 14 days, 2 Sundays
    assert.equal(countDutyDays("2026-12-14", "2026-12-27"), 12);
    assert.equal(countDutyDays("2026-12-14", "2026-12-27", { includeSundays: true }), 14);
    assert.equal(
      countDutyDays("2026-12-14", "2026-12-27", { holidays: new Set(["2026-12-25", "2026-12-20"]) }),
      11,
    );
  });

  it("defaults required hours to duty days × hours per day", () => {
    assert.equal(defaultRotationHours("2026-12-14", "2026-12-27", 6), 72);
    assert.equal(defaultRotationHours("2026-12-14", "2026-12-19", 7.5), 45);
  });
});

describe("rotations", () => {
  const base = { startDate: "2027-01-04", endDate: "2027-01-30", hoursPerDay: 6, hoursRequired: 138 };

  it("accepts a valid rotation", () => {
    assert.equal(validateRotationInput(base), null);
  });

  it("rejects bad dates and hours", () => {
    assert.match(validateRotationInput({ ...base, endDate: "2027-01-01" })!, /on or after/);
    assert.match(validateRotationInput({ ...base, startDate: "2027-02-30" })!, /valid/);
    assert.match(validateRotationInput({ ...base, endDate: "2028-03-01" })!, /more than a year/);
    assert.match(validateRotationInput({ ...base, hoursPerDay: 0 })!, /Hours per day/);
    assert.match(validateRotationInput({ ...base, hoursPerDay: 25 })!, /Hours per day/);
    assert.match(validateRotationInput({ ...base, hoursRequired: -1 })!, /Required hours/);
    assert.match(validateRotationInput({ ...base, hoursRequired: 1.5 })!, /Required hours/);
  });

  it("derives the phase from dates and status", () => {
    const r = { status: "active", startDate: "2027-01-04", endDate: "2027-01-30" };
    assert.equal(rotationPhase(r, "2027-01-03"), "upcoming");
    assert.equal(rotationPhase(r, "2027-01-04"), "ongoing");
    assert.equal(rotationPhase(r, "2027-01-30"), "ongoing");
    assert.equal(rotationPhase(r, "2027-01-31"), "completed");
    assert.equal(rotationPhase({ ...r, status: "cancelled" }, "2027-01-10"), "cancelled");
  });

  it("needs the MoU to cover the whole rotation", () => {
    assert.equal(mouCoversPeriod("2026-01-01", "2027-12-31", "2027-01-04", "2027-01-30"), true);
    assert.equal(mouCoversPeriod(null, "2027-01-30", "2027-01-04", "2027-01-30"), true);
    assert.equal(mouCoversPeriod("2026-01-01", "2027-01-20", "2027-01-04", "2027-01-30"), false);
    assert.equal(mouCoversPeriod("2027-01-10", "2027-12-31", "2027-01-04", "2027-01-30"), false);
    assert.equal(mouCoversPeriod("2026-01-01", null, "2027-01-04", "2027-01-30"), false);
  });
});

describe("postings", () => {
  const existing = [
    { postingId: 1, startDate: "2027-01-04", endDate: "2027-01-30", status: "active" },
    { postingId: 2, startDate: "2027-02-01", endDate: "2027-02-27", status: "withdrawn" },
  ];

  it("finds an overlapping active posting", () => {
    assert.equal(findPostingClash(existing, "2027-01-30", "2027-02-10")?.postingId, 1);
    assert.equal(findPostingClash(existing, "2027-01-31", "2027-02-10"), null);
    assert.equal(findPostingClash(existing, "2027-01-10", "2027-01-12", 1), null);
  });

  it("ignores withdrawn postings", () => {
    assert.equal(findPostingClash(existing, "2027-02-05", "2027-02-06"), null);
  });

  it("treats a completed posting as still holding its dates", () => {
    const done = [{ postingId: 9, startDate: "2027-03-01", endDate: "2027-03-10", status: "completed" }];
    assert.equal(findPostingClash(done, "2027-03-10", "2027-03-12")?.postingId, 9);
    assert.ok(isOccupyingPosting("completed"));
    assert.ok(!isOccupyingPosting("withdrawn"));
  });

  it("computes peak daily occupancy within a window", () => {
    const spans = [
      { startDate: "2027-01-01", endDate: "2027-01-10" },
      { startDate: "2027-01-05", endDate: "2027-01-15" },
      { startDate: "2027-01-11", endDate: "2027-01-20" },
      { startDate: "2027-03-01", endDate: "2027-03-05" },
    ];
    assert.equal(peakOccupancy(spans, "2027-01-01", "2027-01-31"), 2);
    assert.equal(peakOccupancy(spans, "2027-01-01", "2027-01-04"), 1);
    assert.equal(peakOccupancy(spans, "2027-02-01", "2027-02-28"), 0);
    assert.equal(areaSeatsLeft(5, spans, "2027-01-01", "2027-01-31"), 3);
    assert.equal(areaSeatsLeft(1, spans, "2027-01-01", "2027-01-31"), 0);
  });
});

describe("duty attendance", () => {
  const rot = { startDate: "2027-01-04", endDate: "2027-01-30" };

  it("allows dates inside the rotation up to today", () => {
    assert.equal(dutyDateError("2027-01-05", rot, "2027-01-10"), null);
    assert.match(dutyDateError("2027-01-03", rot, "2027-01-10")!, /outside/);
    assert.match(dutyDateError("2027-01-11", rot, "2027-01-10")!, /future/);
    assert.match(dutyDateError("bad", rot, "2027-01-10")!, /valid/);
  });

  it("gives hours only to present-type statuses", () => {
    const present = { code: "present", countsAsPresent: true };
    const absent = { code: "absent", countsAsPresent: false };
    assert.equal(dutyHoursFor(present, null, 6), 6);
    assert.equal(dutyHoursFor(present, 4.5, 6), 4.5);
    assert.equal(dutyHoursFor(present, 30, 6), 24);
    assert.equal(dutyHoursFor(absent, 6, 6), 0);
    assert.equal(dutyHoursFor(undefined, 6, 6), 0);
  });

  it("sums hours on present days", () => {
    const rows = [
      { status: "present", hours: "6.00" },
      { status: "late", hours: 5 },
      { status: "absent", hours: 6 },
      { status: "leave", hours: null },
    ];
    const present = new Set(["present", "late", "on_duty"]);
    assert.equal(postingHoursFromAttendance(rows, present), 11);
    assert.deepEqual(summariseDuty(rows, present), { daysMarked: 4, daysPresent: 2, hours: 11 });
  });
});

describe("procedure log book", () => {
  it("only lets pending entries be reviewed", () => {
    assert.equal(canReviewLog("pending"), true);
    assert.equal(canReviewLog("verified"), false);
    assert.equal(canReviewLog("cancelled"), false);
  });

  it("accepts bed numbers and initials only", () => {
    assert.equal(patientRefError(""), null);
    assert.equal(patientRefError("Bed 12"), null);
    assert.equal(patientRefError("R.K."), null);
    assert.equal(patientRefError("Ward 3 / Bed 7"), null);
    assert.match(patientRefError("Ramesh Kumar")!, /initials/);
    assert.match(patientRefError("98765 43210")!, /phone or ID/);
    assert.match(patientRefError("<script>")!, /bed number or initials/);
    assert.match(patientRefError("x".repeat(31))!, /30 characters/);
  });

  it("checks log dates against the posting and today", () => {
    const p = { startDate: "2027-01-04", endDate: "2027-01-30" };
    assert.equal(logDateError("2027-01-05", p, "2027-01-10"), null);
    assert.match(logDateError("2027-01-12", p, "2027-01-10")!, /future/);
    assert.match(logDateError("2027-01-02", p, "2027-01-10")!, /outside/);
  });

  it("counts verified entries at counting levels toward the requirement", () => {
    const progress = computeProcedureProgress(
      [
        { procedureId: 1, requiredCount: 3 },
        { procedureId: 2, requiredCount: 0 },
      ],
      [
        { procedureId: 1, status: "verified", performanceLevel: "performed" },
        { procedureId: 1, status: "verified", performanceLevel: "assisted" },
        { procedureId: 1, status: "pending", performanceLevel: "performed" },
        { procedureId: 1, status: "rejected", performanceLevel: "performed" },
        { procedureId: 1, status: "verified", performanceLevel: "performed" },
      ],
      new Set(["performed"]),
    );
    assert.deepEqual(progress[0], {
      procedureId: 1,
      requiredCount: 3,
      verifiedCount: 3,
      countedCount: 2,
      pendingCount: 1,
      remaining: 1,
      complete: false,
    });
    assert.equal(progress[1].complete, true);
  });
});

describe("who may act on a rotation", () => {
  it("lets managers act on any rotation and supervisors on their own", () => {
    assert.equal(canActOnRotation({ hasAny: true, hasOwn: false, staffId: null, supervisorStaffId: 4 }), true);
    assert.equal(canActOnRotation({ hasAny: false, hasOwn: true, staffId: 4, supervisorStaffId: 4 }), true);
    assert.equal(canActOnRotation({ hasAny: false, hasOwn: true, staffId: 5, supervisorStaffId: 4 }), false);
    assert.equal(canActOnRotation({ hasAny: false, hasOwn: true, staffId: 4, supervisorStaffId: null }), false);
    assert.equal(canActOnRotation({ hasAny: false, hasOwn: false, staffId: 4, supervisorStaffId: 4 }), false);
  });
});

describe("hours integration", () => {
  it("routes hours to internship when a course only recommends internship", () => {
    assert.equal(clinicalComponentForCourse({ 29: 200 }, 29, 30), 29);
    assert.equal(clinicalComponentForCourse({ 30: 960 }, 29, 30), 30);
    assert.equal(clinicalComponentForCourse({}, 29, 30), 29);
    assert.equal(clinicalComponentForCourse({}, null, 30), 30);
  });
});

describe("clinical role grants", () => {
  const perms = (role: string) => new Set<string>(ROLE_PERMISSIONS[role] ?? []);

  it("registers every clinical training permission", () => {
    for (const code of [
      "clinical.posting.view",
      "clinical.posting.manage",
      "clinical.attendance.mark",
      "clinical.attendance.manage",
      "clinical.logbook.view",
      "clinical.logbook.verify",
      "clinical.logbook.manage",
    ]) {
      assert.ok((ALL_PERMISSIONS as readonly string[]).includes(code), code);
    }
  });

  it("lets instructors mark and verify only their own rotations", () => {
    const ci = perms("Clinical Instructor");
    assert.ok(ci.has("clinical.attendance.mark"));
    assert.ok(ci.has("clinical.logbook.verify"));
    assert.ok(!ci.has("clinical.attendance.manage"));
    assert.ok(!ci.has("clinical.logbook.manage"));
    assert.ok(!ci.has("clinical.posting.manage"));
  });

  it("lets the Principal run every rotation and an HOD their departments' rotations", () => {
    for (const role of ["Principal", "Vice-Principal"]) {
      const p = perms(role);
      assert.ok(p.has("clinical.posting.manage"), role);
      assert.ok(p.has("clinical.logbook.manage"), role);
    }
    const hod = perms("HOD");
    assert.ok(hod.has("clinical.posting.department"));
    assert.ok(!hod.has("clinical.posting.manage"));
    for (const code of ["clinical.logbook", "clinical.attendance"]) {
      assert.ok(hod.has(`${code}.department`), code);
      assert.ok(!hod.has(`${code}.manage`), code);
    }
    // The procedure catalogue has no department: it stays with the Principal and VP.
    assert.ok(!hod.has("clinical.procedure.add"));
    assert.ok(!hod.has("clinical.procedure.edit"));
  });

  it("lets instructors and faculty sign off postings but not override", () => {
    for (const role of ["Clinical Instructor", "Faculty"]) {
      const p = perms(role);
      assert.ok(p.has("clinical.posting.complete"), role);
      assert.ok(!p.has("clinical.posting.manage"), role);
    }
    assert.ok(perms("HOD").has("clinical.posting.complete"));
  });

  it("gives students no clinical staff permission", () => {
    assert.ok(![...perms("Student")].some((c) => c.startsWith("clinical.")));
  });
});

describe("posting completion", () => {
  const base = {
    status: "active",
    endDate: "2027-01-31",
    hoursRequired: 72,
    hoursCompleted: 72,
    todayIso: "2027-01-31",
    procedures: null,
  };

  it("is ready on the last day when hours are met", () => {
    const c = postingCompletionCheck(base);
    assert.equal(c.ready, true);
    assert.equal(c.blocker, null);
    assert.deepEqual(c.shortfalls, []);
  });

  it("cannot be completed before the posting's last day, even when hours are met", () => {
    const c = postingCompletionCheck({ ...base, todayIso: "2027-01-30" });
    assert.equal(c.ready, false);
    assert.match(c.blocker ?? "", /runs until 31\/01\/2027/);
  });

  it("refuses postings that are not active", () => {
    assert.match(postingCompletionCheck({ ...base, status: "completed" }).blocker ?? "", /already complete/);
    assert.match(postingCompletionCheck({ ...base, status: "withdrawn" }).blocker ?? "", /Only an active/);
  });

  it("lists an hours shortfall using exact hours", () => {
    const c = postingCompletionCheck({ ...base, hoursCompleted: 71.5 });
    assert.equal(c.ready, false);
    assert.equal(c.blocker, null);
    assert.deepEqual(c.shortfalls, ["Duty hours 71.5 of 72 (short by 0.5 h)"]);
  });

  it("lists each procedure below its required count", () => {
    const c = postingCompletionCheck({
      ...base,
      procedures: [
        { name: "Conduct normal delivery", requiredCount: 10, countedCount: 6 },
        { name: "Antenatal examination", requiredCount: 30, countedCount: 30 },
        { name: "Observation only", requiredCount: 0, countedCount: 0 },
      ],
    });
    assert.deepEqual(c.shortfalls, ["Conduct normal delivery: 6 of 10"]);
  });

  it("explains when procedure counts are checked at a later posting", () => {
    const c = postingCompletionCheck({
      ...base,
      deferredTo: { areaName: "Labour room", endDate: "2027-03-15" },
      courseCode: "BSN304",
    });
    assert.equal(c.ready, true);
    assert.match(c.procedureNote ?? "", /BSN304.*Labour room, ends 15\/03\/2027/);
  });
});

describe("laterPostingForCourse", () => {
  const siblings = [
    { postingId: 1, courseId: 7, endDate: "2027-01-31", status: "active", areaName: "Antenatal ward" },
    { postingId: 2, courseId: 7, endDate: "2027-03-15", status: "active", areaName: "Labour room" },
    { postingId: 3, courseId: 7, endDate: "2027-05-01", status: "withdrawn", areaName: "Postnatal" },
    { postingId: 4, courseId: 8, endDate: "2027-06-01", status: "active", areaName: "Paediatrics" },
  ];

  it("finds the student's later posting for the same course", () => {
    assert.equal(laterPostingForCourse(siblings, siblings[0])?.postingId, 2);
  });

  it("returns null at the last posting, ignoring withdrawn ones and other courses", () => {
    assert.equal(laterPostingForCourse(siblings, siblings[1]), null);
  });

  it("returns null when the rotation names no course", () => {
    assert.equal(laterPostingForCourse(siblings, { postingId: 9, courseId: null, endDate: "2027-01-01" }), null);
  });
});

describe("clinicalHoursShortages", () => {
  const p = (over: Partial<{ status: string; endDate: string; hoursRequired: number; hoursCompleted: number; courseCode: string | null }>) => ({
    status: "active",
    endDate: "2027-02-28",
    hoursRequired: 100,
    hoursCompleted: 100,
    courseCode: "BSN101",
    ...over,
  });

  it("reports a course below the minimum percentage", () => {
    const r = clinicalHoursShortages([p({ hoursCompleted: 70 })], "2027-03-10", 80);
    assert.deepEqual(r, [{ label: "BSN101", required: 100, obtained: 70, percent: 70 }]);
  });

  it("passes at exactly the minimum and does not round up to it", () => {
    assert.deepEqual(clinicalHoursShortages([p({ hoursCompleted: 80 })], "2027-03-10", 80), []);
    assert.equal(clinicalHoursShortages([p({ hoursCompleted: 79.99 })], "2027-03-10", 80).length, 1);
  });

  it("judges only postings that ended before the cutoff", () => {
    assert.deepEqual(clinicalHoursShortages([p({ endDate: "2027-03-10", hoursCompleted: 0 })], "2027-03-10", 80), []);
    assert.equal(clinicalHoursShortages([p({ endDate: "2027-03-09", hoursCompleted: 0 })], "2027-03-10", 80).length, 1);
  });

  it("counts a completed posting as fully done and ignores withdrawn ones", () => {
    assert.deepEqual(clinicalHoursShortages([p({ status: "completed", hoursCompleted: 50 })], "2027-03-10", 100), []);
    assert.deepEqual(clinicalHoursShortages([p({ status: "withdrawn", hoursCompleted: 0 })], "2027-03-10", 80), []);
  });

  it("sums postings per course but does not let extra hours in one ward cover another", () => {
    const r = clinicalHoursShortages(
      [p({ hoursCompleted: 150 }), p({ hoursCompleted: 50 })],
      "2027-03-10",
      80,
    );
    assert.deepEqual(r, [{ label: "BSN101", required: 200, obtained: 150, percent: 75 }]);
  });

  it("groups postings with no course under one label", () => {
    const r = clinicalHoursShortages([p({ courseCode: null, hoursCompleted: 10 })], "2027-03-10", 80);
    assert.equal(r[0].label, "Postings with no course");
  });
});

describe("planning for a batch", () => {
  const base = { hasAny: false, hasOwn: true, staffId: 3, coordinatorStaffId: 3 };
  it("lets coordinators plan their own batches and managers any", () => {
    assert.ok(canPlanForBatch(base));
    assert.ok(!canPlanForBatch({ ...base, coordinatorStaffId: 4 }));
    assert.ok(!canPlanForBatch({ ...base, hasOwn: false }));
    assert.ok(canPlanForBatch({ hasAny: true, hasOwn: false, staffId: null, coordinatorStaffId: null }));
  });
  it("never matches a missing staff record to a batch without a coordinator", () => {
    assert.ok(!canPlanForBatch({ ...base, staffId: null, coordinatorStaffId: null }));
  });
  it("is granted to faculty and instructors, without the manager's powers", () => {
    for (const role of ["Faculty", "Clinical Instructor"]) {
      const p = new Set<string>(ROLE_PERMISSIONS[role] ?? []);
      assert.ok(p.has("clinical.posting.coordinate"), role);
      assert.ok(!p.has("clinical.posting.manage"), role);
    }
    assert.ok((ALL_PERMISSIONS as readonly string[]).includes("clinical.posting.coordinate"));
  });
});

describe("rescheduleError", () => {
  const base = {
    status: "active",
    current: { startDate: "2027-01-04", endDate: "2027-01-16" },
    next: { startDate: "2027-01-11", endDate: "2027-01-23" },
    hoursPerDay: 6,
    hoursRequired: 72,
    recordedFrom: null as string | null,
    recordedTo: null as string | null,
  };
  it("allows a rotation with nothing recorded to move anywhere", () => assert.equal(rescheduleError(base), null));
  it("keeps recorded work inside the rotation, up to its exact first and last day", () => {
    assert.match(rescheduleError({ ...base, recordedFrom: "2027-01-05" })!, /05\/01\/2027.*cannot start after/);
    assert.equal(rescheduleError({ ...base, recordedFrom: "2027-01-11", recordedTo: "2027-01-23" }), null);
    assert.match(rescheduleError({ ...base, recordedTo: "2027-01-24" })!, /24\/01\/2027.*cannot end before/);
  });
  it("refuses cancelled rotations, unchanged, reversed and invalid dates", () => {
    assert.match(rescheduleError({ ...base, status: "cancelled" })!, /cancelled/);
    assert.match(rescheduleError({ ...base, next: base.current })!, /already/);
    assert.match(rescheduleError({ ...base, next: { startDate: "2027-01-20", endDate: "2027-01-10" } })!, /on or after/);
    assert.match(rescheduleError({ ...base, next: { startDate: "", endDate: "2027-01-10" } })!, /valid date/);
    assert.match(rescheduleError({ ...base, next: { startDate: "2027-01-01", endDate: "2028-01-05" } })!, /more than a year/);
  });
  it("knows when dates only shrink", () => {
    assert.ok(isWithinDates({ startDate: "2027-01-05", endDate: "2027-01-16" }, base.current));
    assert.ok(!isWithinDates(base.next, base.current));
  });
});

describe("rotationChanges", () => {
  const was = { shift: "Morning", supervisor: "Asha", hoursPerDay: 6, hoursRequired: 72 };
  it("lists only what changed", () => {
    assert.deepEqual(rotationChanges(was, was), []);
    assert.deepEqual(rotationChanges(was, { ...was, shift: "Night", hoursPerDay: 7.5 }), [
      "Shift: Night (was Morning)",
      "Hours per day: 7.5 (was 6)",
    ]);
    assert.deepEqual(rotationChanges(was, { ...was, shift: null, hoursRequired: 60, supervisor: null }), [
      "Shift: Not set (was Morning)",
      "Required hours: 60 (was 72)",
      "Supervisor: Not assigned (was Asha)",
    ]);
  });
});

describe("mergeEmailNotices", () => {
  const some = { skipped: null, students: 2, studentsWithoutEmail: ["Asha"], supervisor: "none" as const };
  const sup = { skipped: null, students: 0, studentsWithoutEmail: [], supervisor: "emailed" as const, previousSupervisor: "emailed" as const };
  const off = { skipped: "off" as const, students: 0, studentsWithoutEmail: [], supervisor: "none" as const };
  it("keeps both halves, or the one that is switched on", () => {
    assert.deepEqual(mergeEmailNotices(some, sup), { ...sup, students: 2, studentsWithoutEmail: ["Asha"] });
    assert.equal(mergeEmailNotices(off, sup), sup);
    assert.equal(mergeEmailNotices(some, off), some);
  });
});

describe("emailNoticeText", () => {
  const base = { skipped: null, students: 2, studentsWithoutEmail: [] as string[], supervisor: "emailed" as const };
  it("says who is emailed", () => {
    assert.equal(emailNoticeText(base), "Emailing 2 students and the supervisor.");
    assert.equal(emailNoticeText({ ...base, students: 1, supervisor: "self" }), "Emailing 1 student.");
    assert.equal(emailNoticeText({ ...base, students: 0, supervisor: "none" }), "");
  });
  it("names the people who have no address", () => {
    assert.equal(
      emailNoticeText({ ...base, studentsWithoutEmail: ["Asha"], supervisor: "no_email" }),
      "Emailing 2 students. No email address for Asha and the supervisor; please tell them yourself.",
    );
    assert.match(emailNoticeText({ ...base, studentsWithoutEmail: ["A", "B", "C", "D"] }), /A, B, C and 1 more student;/);
  });
  it("covers a change of supervisor", () => {
    const n = { ...base, students: 0 };
    assert.equal(
      emailNoticeText({ ...n, previousSupervisor: "emailed" }),
      "Emailing the supervisor and the previous supervisor.",
    );
    assert.equal(
      emailNoticeText({ ...n, previousSupervisor: "no_email" }),
      "Emailing the supervisor. No email address for the previous supervisor; please tell them yourself.",
    );
    assert.equal(emailNoticeText({ ...n, supervisor: "self", previousSupervisor: "none" }), "");
  });
  it("explains why nobody was emailed, unless emails are off", () => {
    assert.equal(emailNoticeText({ ...base, skipped: "off" }), "");
    assert.equal(emailNoticeText(null), "");
    assert.match(emailNoticeText({ ...base, skipped: "past" }), /already over/);
  });
});
