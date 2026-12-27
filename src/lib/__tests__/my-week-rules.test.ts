import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { daysShown, forStudent, forTeacher, isWithin, myWeekColumns, weekOf, type OwnClass } from "../my-week-rules";

const own: OwnClass = {
  isNotHeld: false,
  needsCover: false,
  isExtra: false,
  substitutionStatus: null,
  originalStaffId: 1,
  originalStaffName: "Sarita Mishra",
  effectiveStaffId: 1,
  effectiveStaffName: "Sarita Mishra",
};
const covered = (status: string): OwnClass => ({ ...own, substitutionStatus: status, effectiveStaffId: 2, effectiveStaffName: "Hero" });
const at = (startTime: string, endTime: string) => ({ startTime, endTime });

describe("the week", () => {
  it("runs from Monday to Sunday, also across a new year", () => {
    assert.equal(weekOf("2026-12-28")[0], "2026-12-28");
    assert.deepEqual([weekOf("2027-01-03")[0], weekOf("2027-01-03")[6]], ["2026-12-28", "2027-01-03"]);
  });
  it("shows Sunday only with something in it", () => {
    const days = weekOf("2026-12-28").map((date) => ({ date, banners: [] as string[], items: [] as never[] }));
    assert.equal(daysShown(days).length, 6);
    assert.equal(daysShown(days.map((d) => ({ ...d, items: [1] as never[] }))).length, 7);
  });
});

describe("columns", () => {
  const classes = [at("09:00:00", "10:00:00"), at("10:00:00", "11:00:00")];
  it("a paper during classes adds none", () => {
    assert.equal(myWeekColumns(classes, [at("09:00", "11:00")], []).length, 2);
  });
  it("an afternoon paper gets its own", () => {
    assert.deepEqual(myWeekColumns(classes, [at("14:00", "17:00")], []).map((x) => x.start), ["09:00", "10:00", "14:00"]);
  });
  it("a week with only a paper has that one", () => {
    assert.equal(myWeekColumns([], [at("09:00", "12:00")], []).length, 1);
  });
});

describe("classes at the time of a paper", () => {
  it("only those wholly within it are left to the paper", () => {
    const papers = [at("09:00", "11:00")];
    assert.equal(isWithin(at("10:00:00", "11:00:00"), papers), true);
    assert.equal(isWithin(at("10:30:00", "11:30:00"), papers), false);
  });
});

describe("for a student", () => {
  it("names the teacher", () => assert.deepEqual(forStudent(own, false), { teacher: "Sarita Mishra", notes: [], muted: false }));
  it("names a substitute once they agreed", () => {
    assert.equal(forStudent(covered("accepted"), false).teacher, "Hero");
    assert.equal(forStudent(covered("accepted"), false).notes[0].text, "Substitute");
    assert.equal(forStudent(covered("assigned"), false).teacher, "Teacher to be decided");
  });
  it("without a substitute the absent teacher isn't named", () => {
    assert.equal(forStudent({ ...own, needsCover: true }, false).teacher, "Teacher to be decided");
    assert.equal(forStudent({ ...own, needsCover: true }, true).teacher, null);
  });
  it("not held", () => assert.equal(forStudent({ ...own, isNotHeld: true }, false).muted, true));
});

describe("for a teacher", () => {
  it("own class", () => assert.deepEqual(forTeacher(own, 1, false), { notes: [], muted: false, mine: true, asked: false }));
  it("asked to take another's class, until it is over", () => {
    assert.equal(forTeacher(covered("assigned"), 2, false).asked, true);
    assert.equal(forTeacher(covered("assigned"), 2, true).asked, false);
    assert.equal(forTeacher(covered("accepted"), 2, false).notes[0].text, "For Sarita Mishra");
  });
  it("somebody else takes it", () => {
    const x = forTeacher(covered("accepted"), 1, false);
    assert.deepEqual([x.notes[0].text, x.muted, x.mine], ["Hero takes it", true, false]);
    assert.equal(forTeacher(covered("assigned"), 1, false).notes[0].text, "Hero was asked");
  });
  it("needs a substitute", () => {
    assert.equal(forTeacher({ ...own, needsCover: true }, 1, false).notes[0].text, "Needs a substitute");
    assert.equal(forTeacher({ ...own, needsCover: true }, 1, true).notes[0].text, "No substitute");
  });
  it("not held", () => assert.equal(forTeacher({ ...own, isNotHeld: true }, 1, false).mine, false));
});
