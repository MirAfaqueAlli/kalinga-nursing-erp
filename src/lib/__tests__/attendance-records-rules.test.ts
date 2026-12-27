import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  classesNeeded,
  findsStudent,
  forStudent,
  markChanges,
  marksShare,
  marksToChoose,
  monthsOf,
  neededIn,
  neededText,
  toneOf,
  type MarkStatus,
} from "../attendance-records-rules";
import { roundAttendancePct } from "../attendance-rules";

const bucket = (attended: number, held: number, hours = 1) => ({
  classesHeld: held,
  classesAttended: attended,
  hoursHeld: held * hours,
  hoursAttended: attended * hours,
  percentage: roundAttendancePct(attended, held),
});

describe("finding a student", () => {
  const asha = { name: "Asha Rani Das", numbers: ["ADM-2025-014", "GNM-014", null] };
  it("by part of the name or a number, in any order", () => {
    for (const x of ["asha", "das asha", "  Rani ", "gnm-014", "2025-014", ""]) assert.equal(findsStudent(x, asha), true, x);
    assert.equal(findsStudent("asha roy", asha), false);
  });
});

describe("classes needed to reach the minimum", () => {
  it("is the smallest number that is enough", () => {
    for (let held = 1; held <= 60; held++) {
      for (let attended = 0; attended <= held; attended++) {
        for (const least of [75, 80, 90]) {
          const n = classesNeeded(bucket(attended, held, 1.5), least)!;
          assert.ok((attended + n) / (held + n) >= least / 100 - 1e-9, `${attended}/${held} ${least}`);
          if (n > 0) assert.ok((attended + n - 1) / (held + n - 1) < least / 100, `${attended}/${held} ${least}: too many`);
        }
      }
    }
  });
  it("nothing held, and a minimum of 100%", () => {
    assert.equal(classesNeeded(bucket(0, 0), 80), 0);
    assert.equal(classesNeeded(bucket(9, 10), 100), null);
    assert.equal(classesNeeded(bucket(10, 10), 100), 0);
  });
  it("names the part only when the subject has both", () => {
    const min = { theory: 80, practical: 80 };
    assert.deepEqual(neededIn({ theory: bucket(7, 10), practical: bucket(0, 0) }, min).map(neededText), ["Attend the next 5 classes"]);
    assert.deepEqual(neededIn({ theory: bucket(9, 10), practical: bucket(3, 4) }, min).map(neededText), [
      "Attend the next practical class",
    ]);
    assert.deepEqual(neededIn({ theory: bucket(8, 10), practical: bucket(4, 4) }, min), []);
    assert.equal(neededText({ part: null, classes: null }), "Can't reach the minimum any more");
  });
});

describe("attendance by month", () => {
  const entry = (date: string, statusCode: string, durationHours = 1) => ({
    date,
    offeringId: 1,
    sessionTypeCode: "theory",
    sessionTypeExtra: null,
    durationHours,
    statusCode,
    statusExtra: null,
  });
  it("earliest first, counted in hours like the rest", () => {
    const list = [entry("2026-12-02", "present", 3), entry("2026-11-30", "absent"), entry("2026-12-05", "absent")];
    assert.deepEqual(monthsOf(list, false), [
      { month: "2026-11", held: 1, attended: 0, percentage: 0 },
      { month: "2026-12", held: 2, attended: 1, percentage: 75 },
    ]);
  });
});

describe("colours, the circle and classes without attendance", () => {
  it("red below, yellow close, blue above", () => {
    assert.deepEqual([79.99, 80, 84.99, 85].map((x) => toneOf(x, 80, 5)), ["low", "close", "close", "ok"]);
    assert.equal(toneOf(80, 80, 0), "ok");
  });
  it("on duty counts as present", () => {
    const of = (mark: "present" | "on_duty" | "leave" | "absent", durationHours: number) => ({ mark, durationHours });
    assert.deepEqual(marksShare([of("present", 1), of("on_duty", 2), of("leave", 1), of("absent", 3)]), {
      present: { classes: 2, hours: 3 },
      leave: { classes: 1, hours: 1 },
      absent: { classes: 1, hours: 3 },
    });
  });
  it("hospital duty is outside the circle, unless it counts as present", () => {
    const of = (counts_as_present: boolean) => [
      { mark: "present" as const, durationHours: 1 },
      { mark: "hospital_duty" as const, durationHours: 1, statusExtra: { counts_as_present } },
    ];
    assert.equal(marksShare(of(false)).present.classes, 1);
    assert.equal(marksShare(of(true)).present.classes, 2);
  });
  it("only classes of the student's section, since they joined", () => {
    const of = (date: string, sectionId: number | null) => ({ date, sectionId });
    const list = [of("2026-12-01", null), of("2026-12-02", 1), of("2026-12-02", 2)];
    assert.deepEqual(forStudent(list, { sectionId: 1, joinedOn: null }), [list[0], list[1]]);
    assert.deepEqual(forStudent(list, { sectionId: null, joinedOn: "2026-12-02" }), []);
  });
});

describe("what a mark may become", () => {
  const statuses: MarkStatus[] = [
    { code: "present", label: "Present", mark: "present", isActive: true },
    { code: "absent", label: "Absent", mark: "absent", isActive: true },
    { code: "late", label: "Late", mark: "present", isActive: false },
    { code: "leave", label: "Leave", mark: "leave", isActive: true },
    { code: "on_duty", label: "On duty", mark: "on_duty", isActive: true },
  ];
  const codes = (current: string, leave: "leave" | "on_duty" | null) => marksToChoose(statuses, current, leave).map((x) => x.code);
  it("leave only when it was approved, and then not absent", () => {
    assert.deepEqual(codes("absent", null), ["present", "on_duty"]);
    assert.deepEqual(codes("present", null), ["absent", "on_duty"]);
    assert.deepEqual(codes("present", "leave"), ["leave", "on_duty"]);
    assert.deepEqual(codes("leave", null), ["present", "absent", "on_duty"]);
    assert.deepEqual(codes("present", "on_duty"), ["on_duty"]);
  });
  it("hospital duty only for who is on it", () => {
    const hospital: MarkStatus = { code: "hospital_duty", label: "Hospital duty", mark: "hospital_duty", isActive: true };
    const own = (onDuty: boolean) => marksToChoose([...statuses, hospital], "absent", null, onDuty).map((x) => x.code);
    assert.deepEqual(own(false), ["present", "on_duty"]);
    assert.deepEqual(own(true), ["present", "on_duty", "hospital_duty"]);
  });
});

describe("who changed a mark", () => {
  const step = (action: string, oldValue: unknown, newValue: unknown, date = "2026-12-20") => ({
    sessionId: 5,
    action,
    oldValue,
    newValue,
    by: "Mita Rao",
    date,
  });
  const all = (a: string, b: string) => ({ records: [{ enrollmentId: 1, status: a }, { enrollmentId: 2, status: b }] });
  it("a single change, and a whole class saved again only where this mark changed", () => {
    const steps = [
      step("attendance.records.save", null, all("absent", "present")),
      step("attendance.records.save", all("absent", "present"), all("absent", "absent")),
      step("attendance.records.change", { enrollmentId: 1, status: "absent" }, { enrollmentId: 1, status: "present", reason: "Was there" }),
    ];
    assert.deepEqual(markChanges(steps, 1).get(5), [{ was: "absent", by: "Mita Rao", date: "2026-12-20", reason: "Was there" }]);
    assert.deepEqual(markChanges(steps, 2).get(5), [{ was: "present", by: "Mita Rao", date: "2026-12-20", reason: null }]);
    assert.equal(markChanges(steps, 3).size, 0);
  });
  it("forgets what was before the class was marked afresh", () => {
    const steps = [
      step("attendance.records.change", { enrollmentId: 1, status: "absent" }, { enrollmentId: 1, status: "present" }),
      step("attendance.session.reactivate", null, null),
    ];
    assert.equal(markChanges(steps, 1).size, 0);
  });
});
