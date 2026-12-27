import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  batchDays,
  batchStanding,
  minutesToChange,
  needsClasses,
  whenIs,
  type ClassToday,
  type OverviewClass,
  type OverviewSubject,
} from "../academics-overview-rules";

const year = { startDate: "2026-08-04", endDate: "2027-08-03" };
const parts = ["theory", "practical", "clinical"];
const subject = (offeringId: number, p: Partial<OverviewSubject> = {}): OverviewSubject => ({
  offeringId,
  batchId: 1,
  isActive: true,
  hours: new Map([["theory", 60]]),
  teachers: [{ role: "theory", status: "active" }],
  ...p,
});
const cls = (offeringId: number, p: Partial<OverviewClass> = {}): OverviewClass => ({
  offeringId,
  batchId: 1,
  staffId: 5,
  staffLeft: false,
  kind: "theory",
  validFrom: null,
  validTo: null,
  ...p,
});
const standing = (subjects: OverviewSubject[], classes: OverviewClass[], today = "2026-12-24") =>
  batchStanding({ batchId: 1, subjects, classes, parts, year, today });

describe("needsClasses", () => {
  it("leaves out subjects taught only in the hospital", () => {
    assert.equal(needsClasses(new Map([["clinical", 300]])), false);
    assert.equal(needsClasses(new Map([["clinical", 300], ["theory", 20]])), true);
    assert.equal(needsClasses(new Map([["practical", 20]])), true);
    assert.equal(needsClasses(new Map()), true);
  });
});

describe("batchStanding", () => {
  it("counts only the batch's own subjects in use", () => {
    const x = standing([subject(1), subject(2, { isActive: false }), subject(3, { batchId: 2 })], [cls(1), cls(3, { batchId: 2 })]);
    assert.deepEqual(x, { subjects: 1, teachersMissing: 0, weekly: 1, noTimetable: false, withoutClasses: 0, withoutTeacher: 0 });
  });
  it("finds subjects without a teacher, also when the teacher left", () => {
    const left = subject(2, { teachers: [{ role: "theory", status: "left" }] });
    assert.equal(standing([subject(1, { teachers: [] }), left, subject(3)], []).teachersMissing, 2);
  });
  it("sees a batch without a timetable", () => {
    const x = standing([subject(1), subject(2, { hours: new Map([["clinical", 100]]) })], []);
    assert.equal(x.noTimetable, true);
    assert.equal(x.withoutClasses, 1);
  });
  it("counts classes without a teacher and those of one who left", () => {
    assert.equal(standing([subject(1)], [cls(1, { staffId: null }), cls(1, { staffLeft: true }), cls(1)]).withoutTeacher, 2);
  });
  it("leaves out free periods, extra classes and the old version of a changed class", () => {
    const x = standing(
      [subject(1), subject(2)],
      [
        cls(1, { kind: "free", staffId: null }),
        cls(1, { validFrom: "2026-12-30", validTo: "2026-12-30", staffId: null }),
        cls(2, { validTo: "2026-12-24", staffId: null }),
        cls(2, { validFrom: "2026-12-25" }),
      ],
    );
    assert.deepEqual(x, { subjects: 2, teachersMissing: 0, weekly: 1, noTimetable: false, withoutClasses: 1, withoutTeacher: 0 });
  });
  it("knows a class that starts later, without counting it in this week", () => {
    const x = standing([subject(1)], [cls(1, { validFrom: "2027-01-10" })]);
    assert.equal(x.weekly, 0);
    assert.equal(x.noTimetable, false);
    assert.equal(x.withoutClasses, 0);
  });
  it("shows the first week before the year begins and the last one after it", () => {
    assert.equal(standing([subject(1)], [cls(1)], "2026-07-01").weekly, 1);
    assert.equal(standing([subject(1)], [cls(1)], "2027-09-01").weekly, 1);
  });
});

const at = (batchId: number, from: string, to: string, p: Partial<ClassToday> = {}): ClassToday => ({
  batchId,
  startTime: `${from}:00`,
  endTime: `${to}:00`,
  needsCover: false,
  isNotHeld: false,
  noTeacher: false,
  attendanceTaken: false,
  ...p,
});

describe("today", () => {
  it("knows what is on at the first and the last minute", () => {
    const x = at(1, "09:00", "10:00");
    assert.equal(whenIs(x, "08:59"), "later");
    assert.equal(whenIs(x, "09:00"), "now");
    assert.equal(whenIs(x, "09:59"), "now");
    assert.equal(whenIs(x, "10:00"), "over");
  });
  it("groups by batch in the order given, unknown batches last", () => {
    const days = batchDays([at(3, "09:00", "10:00"), at(1, "11:00", "12:00"), at(1, "09:00", "10:00")], [1, 2], "08:00");
    assert.deepEqual(days.map((d) => d.batchId), [1, 3]);
    assert.deepEqual(days[0].classes.map((x) => x.startTime), ["09:00:00", "11:00:00"]);
  });
  it("finds what is on now and what comes next, for each section", () => {
    const [d] = batchDays(
      [at(1, "09:00", "10:00"), at(1, "10:00", "11:00"), at(1, "10:00", "12:00"), at(1, "12:00", "13:00")],
      [1],
      "09:30",
    );
    assert.equal(d.now.length, 1);
    assert.equal(d.next.length, 2);
  });
  it("a class that is not held is neither on nor next", () => {
    const [d] = batchDays([at(1, "09:00", "10:00", { isNotHeld: true }), at(1, "10:00", "11:00", { isNotHeld: true })], [1], "09:30");
    assert.deepEqual([d.held, d.now.length, d.next.length, d.notHeld], [0, 0, 0, 2]);
  });
  it("only what is not over yet still needs somebody", () => {
    const [d] = batchDays(
      [at(1, "09:00", "10:00", { needsCover: true }), at(1, "10:00", "11:00", { needsCover: true }), at(1, "11:00", "12:00", { noTeacher: true })],
      [1],
      "10:30",
    );
    assert.deepEqual([d.toCover, d.withoutTeacher], [1, 1]);
  });
  it("is read again when a class begins or ends, else at midnight", () => {
    const list = [at(1, "09:00", "10:00"), at(1, "11:00", "12:00")];
    assert.equal(minutesToChange(list, "08:30"), 30);
    assert.equal(minutesToChange(list, "09:00"), 60);
    assert.equal(minutesToChange(list, "10:15"), 45);
    assert.equal(minutesToChange(list, "12:00"), 720);
    assert.equal(minutesToChange([], "23:59"), 1);
  });
});

describe("attendance on the overview", () => {
  it("counts classes that are over, held and without attendance", () => {
    const [day] = batchDays(
      [
        at(1, "09:00", "10:00"),
        at(1, "10:00", "11:00", { attendanceTaken: true }),
        at(1, "11:00", "12:00", { isNotHeld: true }),
        at(1, "12:00", "13:00"),
      ],
      [1],
      "12:30",
    );
    assert.equal(day.withoutAttendance, 1);
  });
});
