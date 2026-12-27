import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  absentRun,
  classesNotTaken,
  classKey,
  countText,
  daysAfter,
  markAfterLeave,
  markOf,
  registerCell,
  sameTimeClass,
  settleMark,
  startingMark,
  timesProblem,
  type AwayMark,
  type Mark,
  type PlannedClass,
  countAbsentAllDay,
  weekdayWithoutClass,
} from "../attendance-day-rules";

describe("markOf", () => {
  it("reads the built-in and the college's own statuses", () => {
    assert.equal(markOf("present"), "present");
    assert.equal(markOf("late"), "present");
    assert.equal(markOf("Absent"), "absent");
    assert.equal(markOf("leave", { counts_as_present: true }), "leave");
    assert.equal(markOf("on_duty"), "on_duty");
    assert.equal(markOf("hospital_duty", { counts_as_present: true }), "hospital_duty");
    assert.equal(markOf("sports", { counts_as_present: true }), "present");
    assert.equal(markOf("medical", { is_leave: true }), "leave");
    assert.equal(markOf("something"), "absent");
  });
});

describe("classesNotTaken", () => {
  // 21/12/2026 is a Monday.
  const monday: PlannedClass = {
    slotId: 1,
    batchId: 35,
    dayOfWeek: 1,
    validFrom: null,
    validTo: null,
    ayStart: "2026-08-04",
    ayEnd: "2027-08-03",
    addedOn: "2026-12-01",
  };
  const run = (x: Partial<PlannedClass> = {}, p: { settled?: string[]; off?: string[]; until?: string } = {}) =>
    classesNotTaken({
      classes: [{ ...monday, ...x }],
      until: p.until ?? "2026-12-23",
      isOff: (d) => (p.off ?? []).includes(d),
      settled: new Set(p.settled ?? []),
    }).map((r) => r.date);

  it("counts every week since it is on the timetable, latest first", () => {
    assert.deepEqual(run(), ["2026-12-21", "2026-12-14", "2026-12-07"]);
  });
  it("includes the last day itself", () => {
    assert.deepEqual(run({}, { until: "2026-12-21" })[0], "2026-12-21");
    assert.deepEqual(run({}, { until: "2026-12-20" })[0], "2026-12-14");
  });
  it("leaves out taken, called-off and free days", () => {
    assert.deepEqual(run({}, { settled: [classKey(1, "2026-12-14")], off: ["2026-12-21"] }), ["2026-12-07"]);
  });
  it("stays inside the class's own dates and the academic year", () => {
    assert.deepEqual(run({ validFrom: "2026-12-08", validTo: "2026-12-14" }), ["2026-12-14"]);
    assert.deepEqual(run({ ayStart: "2026-12-20" }), ["2026-12-21"]);
    assert.deepEqual(run({ addedOn: "2026-12-22" }), []);
  });
});

describe("absentRun", () => {
  const days = (x: Record<string, Mark[]>) => new Map(Object.entries(x));
  it("counts back from the last day with attendance", () => {
    assert.deepEqual(
      absentRun(days({ "2026-12-18": ["present"], "2026-12-21": ["absent"], "2026-12-22": ["absent", "absent"], "2026-12-23": ["absent"] })),
      { days: 3, since: "2026-12-21" },
    );
  });
  it("a day with one class attended is not an absent day", () => {
    assert.deepEqual(absentRun(days({ "2026-12-21": ["absent"], "2026-12-22": ["absent", "present"], "2026-12-23": ["absent"] })), {
      days: 1,
      since: "2026-12-23",
    });
  });
  it("is nothing when the student came back, or is on leave", () => {
    assert.equal(absentRun(days({ "2026-12-22": ["absent"], "2026-12-23": ["present"] })), null);
    assert.equal(absentRun(days({ "2026-12-22": ["absent"], "2026-12-23": ["absent", "leave"] })), null);
    assert.equal(absentRun(days({ "2026-12-23": ["absent"] }), () => true), null);
    assert.equal(absentRun(new Map()), null);
  });
  it("a day at the hospital ends it, one class missed for it does not", () => {
    assert.equal(absentRun(days({ "2026-12-22": ["absent"], "2026-12-23": ["hospital_duty"] })), null);
    assert.equal(absentRun(days({ "2026-12-22": ["absent"], "2026-12-23": ["hospital_duty", "absent"] }))?.days, 2);
  });
});

describe("registerCell", () => {
  it("one letter when the day is the same in every class", () => {
    assert.equal(registerCell([]), null);
    assert.equal(registerCell(["present", "present"])?.text, "P");
    assert.equal(registerCell(["present", "on_duty"])?.text, "P");
    assert.equal(registerCell(["on_duty"])?.text, "D");
    assert.equal(registerCell(["absent"])?.text, "A");
    assert.equal(registerCell(["leave", "leave"])?.text, "L");
  });
  it("else how many were attended", () => {
    assert.deepEqual(registerCell(["present", "absent", "on_duty"]), { text: "2/3", tone: "some" });
    assert.equal(registerCell(["leave", "absent"])?.text, "0/2");
  });
  it("leaves hospital duty out of the count", () => {
    assert.deepEqual(registerCell(["hospital_duty", "hospital_duty"]), { text: "H", tone: "leave" });
    assert.equal(registerCell(["hospital_duty", "present"])?.text, "P");
    assert.equal(registerCell(["hospital_duty", "present", "absent"])?.text, "1/2");
  });
});

describe("extra classes", () => {
  it("need a start and a later end", () => {
    assert.equal(timesProblem("09:00", "10:00"), null);
    assert.equal(timesProblem("09:00:00", "10:00:00"), null);
    assert.ok(timesProblem("", "10:00"));
    assert.ok(timesProblem("10:00", "10:00"));
    assert.ok(timesProblem("25:00", "26:00"));
  });
  it("find a class at the same time for the same students", () => {
    const at = (startTime: string, endTime: string, sectionId: number | null = null) => ({ startTime, endTime, sectionId });
    assert.ok(sameTimeClass(at("09:30", "10:30"), [at("09:00:00", "10:00:00")]));
    assert.equal(sameTimeClass(at("10:00", "11:00"), [at("09:00", "10:00")]), null);
    assert.equal(sameTimeClass(at("09:00", "10:00", 1), [at("09:00", "10:00", 2)]), null);
    assert.ok(sameTimeClass(at("09:00", "10:00", 1), [at("09:00", "10:00")]));
    assert.equal(sameTimeClass(at("09:00", "10:00"), [{ startTime: null, endTime: null, sectionId: null }]), null);
  });
});

describe("weekdayWithoutClass", () => {
  const slots = [
    { dayOfWeek: 1, validFrom: null, validTo: "2026-12-10" },
    { dayOfWeek: 2, validFrom: "2026-12-11", validTo: null },
  ];
  it("is a weekday the timetable of that day leaves free", () => {
    assert.equal(weekdayWithoutClass("2026-12-07", 1, slots), false);
    assert.equal(weekdayWithoutClass("2026-12-08", 2, slots), true);
    assert.equal(weekdayWithoutClass("2026-12-14", 1, slots), true);
    assert.equal(weekdayWithoutClass("2026-12-15", 2, slots), false);
  });
  it("says nothing without a timetable", () => {
    assert.equal(weekdayWithoutClass("2026-12-06", 7, []), false);
    assert.equal(weekdayWithoutClass("2026-12-06", 7, [{ dayOfWeek: 1, validFrom: "2026-12-07", validTo: null }]), false);
  });
});

describe("countAbsentAllDay", () => {
  const away = (enrollmentId: number, mark: "absent" | "leave" = "absent") => ({ enrollmentId, mark });
  it("counts only who missed every class without leave", () => {
    const classes = [
      { there: [1], away: [away(2), away(3), away(4)] },
      { there: [1, 3], away: [away(2), away(4, "leave")] },
      { there: [], away: [away(5)] },
    ];
    assert.equal(countAbsentAllDay(classes), 2);
    assert.equal(countAbsentAllDay([]), 0);
  });
});

describe("marking one class", () => {
  it("starts from approved leave, then hospital duty, else present", () => {
    assert.equal(startingMark({ leave: null, hospital: null }), "present");
    assert.equal(startingMark({ leave: null, hospital: "hospital_duty" }), "hospital_duty");
    assert.equal(startingMark({ leave: "leave", hospital: "hospital_duty" }), "leave");
  });
  it("takes leave only from approved leave", () => {
    const base = { code: "present", mark: "present", leave: null, onHospitalDuty: false, was: null } as const;
    assert.equal(settleMark(base), "present");
    assert.equal(settleMark({ ...base, code: "leave", mark: "leave" }), null);
    assert.equal(settleMark({ ...base, code: "leave", mark: "leave", was: "leave" }), "leave");
    assert.equal(settleMark({ ...base, code: "absent", mark: "absent", leave: "leave" }), "leave");
    assert.equal(settleMark({ ...base, code: "absent", mark: "absent", leave: "on_duty" }), "on_duty");
    // On leave, but came to class.
    assert.equal(settleMark({ ...base, leave: "leave" }), "present");
  });
  it("gives hospital duty only to who is on it", () => {
    const base = { code: "hospital_duty", mark: "hospital_duty", leave: null, onHospitalDuty: false, was: null } as const;
    assert.equal(settleMark(base), null);
    assert.equal(settleMark({ ...base, onHospitalDuty: true }), "hospital_duty");
    assert.equal(settleMark({ ...base, was: "hospital_duty" }), "hospital_duty");
    // Had time to come to class, and came or did not.
    assert.equal(settleMark({ ...base, code: "present", mark: "present", onHospitalDuty: true }), "present");
    assert.equal(settleMark({ ...base, code: "absent", mark: "absent", onHospitalDuty: true }), "absent");
  });
  it("follows leave approved or cancelled later", () => {
    const f = (mark: Mark, approved: boolean, other: AwayMark | null = null) =>
      markAfterLeave({ mark, leave: "leave", approved, other });
    assert.equal(f("absent", true), "leave");
    assert.equal(f("present", true), null);
    assert.equal(f("leave", false), "absent");
    assert.equal(f("leave", false, "leave"), null);
    assert.equal(f("leave", false, "on_duty"), "on_duty");
    assert.equal(f("leave", false, "hospital_duty"), "hospital_duty");
    assert.equal(f("hospital_duty", true), null);
    assert.equal(f("present", false), null);
    assert.equal(f("absent", false), null);
  });
  it("says the count in one line", () => {
    assert.equal(countText({ there: 33, onDuty: 0, late: 0, absent: 5, onLeave: 0, atHospital: 0 }), "33 present, 5 absent");
    assert.equal(
      countText({ there: 0, onDuty: 0, late: 0, absent: 0, onLeave: 0, atHospital: 60 }),
      "0 present, 0 absent, 60 on hospital duty",
    );
    assert.equal(countText({ there: 36, onDuty: 2, late: 1, absent: 0, onLeave: 1, atHospital: 0 }), "36 present (2 on duty, 1 late), 0 absent, 1 on leave");
  });
  it("counts days between two days", () => {
    assert.equal(daysAfter("2027-01-02", "2026-12-30"), 3);
    assert.equal(daysAfter("2026-12-30", "2026-12-30"), 0);
  });
});

describe("suspended by a discipline case", () => {
  it("starts as absent, but approved leave and hospital duty go first", () => {
    assert.equal(startingMark({ leave: null, hospital: null, suspended: true }), "absent");
    assert.equal(startingMark({ leave: null, hospital: null, suspended: false }), "present");
    assert.equal(startingMark({ leave: "leave", hospital: null, suspended: true }), "leave");
    assert.equal(startingMark({ leave: null, hospital: "hospital_duty", suspended: true }), "hospital_duty");
  });
});
