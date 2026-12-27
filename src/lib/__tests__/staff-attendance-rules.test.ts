import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  dayResult,
  isOwnMark,
  readMark,
  readMonth,
  readTime,
  shiftDate,
  shiftMonth,
  startingMark,
  summariseAttendance,
  timesError,
  workDateError,
  type AttendanceDay,
} from "../staff-attendance-rules";

describe("staff attendance register", () => {
  it("nobody on approved leave, and nobody on a holiday, starts as present", () => {
    assert.equal(startingMark({ leave: null, dayOff: false }), "present");
    assert.equal(startingMark({ leave: "full", dayOff: false }), "leave");
    assert.equal(startingMark({ leave: "half", dayOff: false }), "half_day");
    assert.equal(startingMark({ leave: null, dayOff: true }), null);
    assert.equal(startingMark({ leave: "full", dayOff: true }), null);
  });
  it("nobody marks themselves, only the admin login may", () => {
    assert.equal(isOwnMark({ userId: 7, isSuper: false }, 7), true);
    assert.equal(isOwnMark({ userId: 7, isSuper: false }, 8), false);
    assert.equal(isOwnMark({ userId: 7, isSuper: false }, null), false);
    assert.equal(isOwnMark({ userId: 7, isSuper: true }, 7), false);
  });
  it("refuses days to come and dates that don't exist", () => {
    assert.equal(workDateError("2026-12-23", "2026-12-23"), null);
    assert.match(workDateError("2026-12-24", "2026-12-23") ?? "", /before the day/);
    assert.match(workDateError("2026-02-30", "2026-12-23") ?? "", /Choose a date/);
    assert.match(workDateError("0206-01-01", "2026-12-23") ?? "", /Choose a date/);
  });
  it("knows only its own marks", () => {
    assert.equal(readMark("half_day"), "half_day");
    assert.equal(readMark("none"), null);
    assert.equal(readMark("<b>"), null);
    assert.equal(readMark(undefined), null);
  });
  it("reads times and their order", () => {
    assert.equal(readTime("09:05"), "09:05");
    assert.equal(readTime("09:05:00"), "09:05");
    assert.equal(readTime(""), null);
    assert.equal(readTime("25:00"), undefined);
    assert.equal(timesError("09:00", "17:00"), null);
    assert.equal(timesError("09:00", null), null);
    assert.match(timesError("17:00", "09:00") ?? "", /after/);
    assert.match(timesError(null, "17:00") ?? "", /missing/);
  });
});

describe("monthly attendance", () => {
  const day = (o: Partial<AttendanceDay>): AttendanceDay => ({
    date: "2026-12-01",
    mark: null,
    leave: null,
    dayOff: false,
    ...o,
  });
  it("approved leave wins over absent and over no mark, but not over working", () => {
    assert.equal(dayResult(day({ mark: "absent", leave: "full" })), "leave");
    assert.equal(dayResult(day({ leave: "full" })), "leave");
    assert.equal(dayResult(day({ mark: "present", leave: "full" })), "present");
    assert.equal(dayResult(day({ mark: "absent", leave: "half" })), "absent");
    assert.equal(dayResult(day({ leave: "half" })), "unmarked");
  });
  it("a Sunday or holiday counts only when worked", () => {
    assert.equal(dayResult(day({ dayOff: true })), "off");
    assert.equal(dayResult(day({ dayOff: true, mark: "absent" })), "off");
    assert.equal(dayResult(day({ dayOff: true, leave: "full" })), "off");
    assert.equal(dayResult(day({ dayOff: true, mark: "on_duty" })), "on_duty");
  });
  it("adds up", () => {
    const s = summariseAttendance([
      day({ mark: "present" }),
      day({ mark: "present" }),
      day({ mark: "half_day", leave: "half" }),
      day({ mark: "on_duty" }),
      day({ mark: "leave" }),
      day({ mark: "leave", leave: "full" }),
      day({ mark: "absent" }),
      day({}),
      day({ dayOff: true }),
      day({ dayOff: true, mark: "present" }),
      day({ dayOff: true, mark: "half_day" }),
    ]);
    assert.deepEqual(s, {
      workingDays: 8,
      present: 2,
      halfDay: 1,
      onDuty: 1,
      leave: 2,
      absent: 1,
      unmarked: 1,
      extra: 1.5,
      noRequest: 1,
      worked: 5,
    });
    assert.equal(s.present + s.halfDay + s.onDuty + s.leave + s.absent + s.unmarked, s.workingDays);
  });
  it("moves between days and months, never past this month", () => {
    assert.equal(readMonth("2026-11", "2026-12-23"), "2026-11");
    assert.equal(readMonth("2027-01", "2026-12-23"), "2026-12");
    assert.equal(readMonth("x", "2026-12-23"), "2026-12");
    assert.equal(shiftMonth("2026-12", 1), "2027-01");
    assert.equal(shiftDate("2026-12-31", 1), "2027-01-01");
    assert.equal(shiftDate("2026-03-01", -1), "2026-02-28");
  });
});
