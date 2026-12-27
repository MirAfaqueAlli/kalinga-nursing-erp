import assert from "node:assert/strict";
import { test } from "node:test";

import {
  checkDutyAssignment,
  checkDutyRemoval,
  coversDuring,
  dutyWarnings,
  findClashes,
  formatWindow,
  invigilationRoleLabel,
  isInvigilationRole,
  leaveOnDate,
  paperWindow,
  windowsOverlap,
  type DutyCheckInput,
} from "../invigilation-rules";

const morning = { examDate: "2027-03-10", startTime: "10:00:00", durationMin: 180 };

test("paper window needs date, start time and a duration", () => {
  assert.deepEqual(paperWindow(morning), { date: "2027-03-10", startMin: 600, endMin: 780 });
  assert.equal(paperWindow({ ...morning, examDate: null }), null);
  assert.equal(paperWindow({ ...morning, startTime: null }), null);
  assert.equal(paperWindow({ ...morning, durationMin: 0 }), null);
  assert.equal(formatWindow(paperWindow(morning)!), "10:00–13:00");
});

test("overlap: same day and intersecting times only; back-to-back is fine", () => {
  const a = paperWindow(morning)!;
  assert.equal(windowsOverlap(a, paperWindow({ ...morning, startTime: "12:59" })!), true);
  assert.equal(windowsOverlap(a, paperWindow({ ...morning, startTime: "13:00" })!), false);
  assert.equal(windowsOverlap(a, paperWindow({ ...morning, startTime: "08:00", durationMin: 120 })!), false);
  assert.equal(windowsOverlap(a, paperWindow({ ...morning, examDate: "2027-03-11" })!), false);
});

test("clashes ignore the same paper and unscheduled papers", () => {
  const a = paperWindow(morning)!;
  const others = [
    { scheduleId: 1, label: "same paper", ...morning },
    { scheduleId: 2, label: "overlaps", ...morning, startTime: "11:00" },
    { scheduleId: 3, label: "no time", ...morning, startTime: null },
    { scheduleId: 4, label: "afternoon", ...morning, startTime: "14:00" },
  ];
  assert.deepEqual(findClashes(a, others, 1).map((c) => c.label), ["overlaps"]);
});

test("leave: approved full day blocks; half day and waiting requests only warn", () => {
  const day = "2027-03-10";
  assert.equal(leaveOnDate(day, [{ fromDate: "2027-03-09", toDate: "2027-03-11", status: "approved", halfDay: false }]).blocking, true);
  const half = leaveOnDate(day, [{ fromDate: day, toDate: day, status: "approved", halfDay: true }]);
  assert.equal(half.blocking, false);
  assert.deepEqual(half.warnings, ["half-day leave that day"]);
  const waiting = leaveOnDate(day, [
    { fromDate: day, toDate: day, status: "pending", halfDay: false },
    { fromDate: day, toDate: day, status: "hod_approved", halfDay: false },
  ]);
  assert.equal(waiting.blocking, false);
  assert.equal(waiting.warnings.length, 2);
  assert.deepEqual(leaveOnDate(day, [{ fromDate: "2027-03-11", toDate: "2027-03-12", status: "approved", halfDay: false }]), {
    blocking: false,
    warnings: [],
  });
  assert.equal(leaveOnDate(day, [{ fromDate: day, toDate: day, status: "rejected", halfDay: false }]).warnings.length, 0);
});

const okInput: DutyCheckInput = {
  examStatus: "scheduled",
  paperActive: true,
  window: paperWindow(morning),
  staffActive: true,
  clashes: [],
  covers: [],
  approvedLeaveThatDay: false,
};

test("assignment allowed when everything is in order, including an ongoing exam", () => {
  assert.deepEqual(checkDutyAssignment(okInput), { ok: true });
  assert.deepEqual(checkDutyAssignment({ ...okInput, examStatus: "ongoing" }), { ok: true });
});

test("assignment blocked: closed exam, removed paper, unscheduled paper, inactive staff, clash, leave", () => {
  const reason = (i: DutyCheckInput) => {
    const r = checkDutyAssignment(i);
    return r.ok ? "" : r.reason;
  };
  assert.match(reason({ ...okInput, examStatus: "published" }), /exam is published/);
  assert.match(reason({ ...okInput, examStatus: "cancelled" }), /exam is cancelled/);
  assert.match(reason({ ...okInput, paperActive: false }), /removed/);
  assert.match(reason({ ...okInput, window: null }), /date, start time and duration/);
  assert.match(reason({ ...okInput, staffActive: false }), /not active/);
  assert.match(
    reason({ ...okInput, clashes: [{ scheduleId: 9, label: "BSN102 (Mid-term) 11:00–12:00", ...morning }] }),
    /Already on duty at that time: BSN102/,
  );
  assert.match(reason({ ...okInput, approvedLeaveThatDay: true }), /approved leave/);
});

test("a class taken for an absent teacher at that time blocks", () => {
  const cover = (startTime: string, endTime: string, date = "2027-03-10") => ({ date, startTime, endTime, label: `Anatomy ${startTime}` });
  const during = coversDuring(paperWindow(morning)!, [cover("12:30:00", "13:20:00"), cover("13:00:00", "14:00:00"), cover("10:00", "11:00", "2027-03-11")]);
  assert.deepEqual(during.map((c) => c.label), ["Anatomy 12:30:00"]);
  const r = checkDutyAssignment({ ...okInput, covers: during });
  assert.match(r.ok ? "" : r.reason, /Substitute teacher at that time: Anatomy/);
});

test("warnings: teaches the course, plus leave notes", () => {
  assert.deepEqual(dutyWarnings({ teachesCourse: true, leaveWarnings: ["half-day leave that day"] }), [
    "teaches this subject",
    "half-day leave that day",
  ]);
  assert.deepEqual(dutyWarnings({ teachesCourse: false, leaveWarnings: [] }), []);
});

test("removal only while the exam is open", () => {
  assert.equal(checkDutyRemoval({ examStatus: "ongoing" }).ok, true);
  assert.equal(checkDutyRemoval({ examStatus: "published" }).ok, false);
});

test("roles", () => {
  assert.equal(isInvigilationRole("chief"), true);
  assert.equal(isInvigilationRole("toString"), false);
  assert.equal(isInvigilationRole("squad"), false);
  assert.equal(invigilationRoleLabel("relief"), "Relief invigilator");
  assert.equal(invigilationRoleLabel(null), "Invigilator");
});
