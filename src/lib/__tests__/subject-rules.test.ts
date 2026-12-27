import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  chooseYear,
  joinRoles,
  partForHours,
  partsToTeach,
  partsWithoutTeacher,
  planTeachers,
  roleForClass,
  rolesOf,
  rolesText,
  splitChosen,
  teacherStatus,
  teachersKey,
} from "../subject-rules";

const order = ["theory", "practical", "clinical"];
const parts = [
  { code: "theory", label: "Theory" },
  { code: "practical", label: "Practical / Lab" },
];

describe("what a teacher does in a subject", () => {
  it("reads one or several parts, and old single values", () => {
    assert.deepEqual(rolesOf("theory"), ["theory"]);
    assert.deepEqual(rolesOf("theory,practical"), ["theory", "practical"]);
    assert.deepEqual(rolesOf(null), []);
  });

  it("stores them in the order of the list, once each, only if they fit", () => {
    assert.equal(joinRoles(["clinical", "theory", "practical", "theory"], order), "theory,practical,clinical");
    assert.equal(joinRoles(["theory", "a_very_long_code_somebody_added"], order), null);
  });

  it("names them", () => {
    assert.equal(rolesText("theory,practical", parts), "Theory, Practical / Lab");
    assert.equal(rolesText("guest_talk", parts), "guest talk");
  });

  it("follows from the kind of class", () => {
    assert.equal(roleForClass("lab"), "practical");
    assert.equal(roleForClass("theory"), "theory");
    assert.equal(roleForClass("free"), null);
  });
});

describe("changing the teachers of a subject", () => {
  const current = [
    { staffId: 1, name: "Asha", role: "theory", classes: 2 },
    { staffId: 2, name: "Bina", role: "practical", classes: 0 },
  ];
  const names = new Map([[3, "Chitra"]]);
  const plan = (keep: Parameters<typeof planTeachers>[0]["keep"], leaving: Parameters<typeof planTeachers>[0]["leaving"] = []) =>
    planTeachers({ current, keep, leaving, names });

  it("tells who is new, changed and unchanged", () => {
    assert.deepEqual(
      plan([
        { staffId: 1, roles: ["theory"] },
        { staffId: 2, roles: ["practical", "clinical"] },
        { staffId: 3, roles: ["theory"] },
      ]),
      { added: [{ staffId: 3, roles: ["theory"] }], changed: [{ staffId: 2, roles: ["practical", "clinical"] }], removed: [] },
    );
  });

  it("asks who takes the classes of someone removed", () => {
    const res = plan([{ staffId: 2, roles: ["practical"] }], [{ staffId: 1, to: null }]);
    assert.ok("error" in res && res.error.includes("Asha has 2 classes"));
  });

  it("hands the classes to a teacher who stays, or to nobody", () => {
    const keep = [{ staffId: 2, roles: ["practical"] }];
    const to2 = plan(keep, [{ staffId: 1, to: 2 }]);
    assert.ok(!("error" in to2) && to2.removed[0].to === 2);
    const none = plan(keep, [{ staffId: 1, to: "none" }]);
    assert.ok(!("error" in none) && none.removed[0].to === null);
    assert.ok("error" in plan(keep, [{ staffId: 1, to: 3 }]));
  });

  it("lets someone without classes go without asking", () => {
    const res = plan([{ staffId: 1, roles: ["theory"] }], [{ staffId: 2, to: null }]);
    assert.ok(!("error" in res) && res.removed.length === 1);
  });

  it("refuses a teacher without a part, or listed twice", () => {
    assert.ok("error" in plan([{ staffId: 1, roles: [] }]));
    assert.ok("error" in plan([{ staffId: 1, roles: ["theory"] }], [{ staffId: 1, to: null }]));
  });
});

describe("parts of a subject that need a teacher", () => {
  it("asks for the parts with hours in the Curriculum, and those someone already does", () => {
    assert.deepEqual(partsToTeach(new Map([["theory", 45], ["practical", 15]]), [], order), ["theory", "practical"]);
    assert.deepEqual(partsToTeach(new Map([["theory", 120]]), ["clinical"], order), ["theory", "clinical"]);
  });
  it("leaves every part open when no hours are written", () => {
    assert.deepEqual(partsToTeach(new Map(), [], order), order);
    assert.deepEqual(partsToTeach(new Map([["theory", 0]]), [], order), order);
  });
  it("still misses a part whose only teacher left", () => {
    const hours = new Map([["theory", 45], ["practical", 15]]);
    const got = partsWithoutTeacher(hours, [{ role: "theory", status: "active" }, { role: "practical", status: "left" }], order);
    assert.deepEqual(got, ["practical"]);
  });
  it("counts tutorials as theory and internship as clinical", () => {
    assert.deepEqual(["tutorial", "internship", "practical"].map(partForHours), ["theory", "clinical", "practical"]);
  });
});

describe("teachersKey", () => {
  it("is the same whatever the order, and changes with a part or a person", () => {
    const one = teachersKey([{ staffId: 1, role: "theory,practical" }, { staffId: 2, role: "theory" }]);
    assert.equal(one, teachersKey([{ staffId: 2, role: "theory" }, { staffId: 1, role: "practical,theory" }]));
    assert.notEqual(one, teachersKey([{ staffId: 1, role: "theory" }, { staffId: 2, role: "theory" }]));
    assert.notEqual(one, teachersKey([{ staffId: 1, role: "theory,practical" }, { staffId: 3, role: "theory" }]));
  });
});

describe("teacherStatus", () => {
  const hours = new Map([["theory", 45], ["practical", 15]]);
  it("counts who works here and names the parts without a teacher", () => {
    assert.deepEqual(teacherStatus(hours, [{ role: "theory", status: "active" }, { role: "practical", status: "left" }], order), {
      count: 1,
      missing: ["practical"],
      none: false,
    });
    assert.deepEqual(teacherStatus(hours, [{ role: "theory,practical", status: "active" }], order), { count: 1, missing: [], none: false });
  });
  it("says when nobody is assigned", () => {
    assert.deepEqual(teacherStatus(hours, [], order), { count: 0, missing: ["theory", "practical"], none: true });
  });
});

describe("chooseYear", () => {
  const courses = [{ programmeId: 1, years: 4 }, { programmeId: 2, years: 3 }];
  const batches = [
    { batchId: 10, programmeId: 2, yearNo: 2 },
    { batchId: 11, programmeId: 2, yearNo: 3 },
    { batchId: 12, programmeId: 1, yearNo: null },
  ];
  it("opens the course and year asked for, also through a batch", () => {
    assert.deepEqual(chooseYear(courses, batches, { batchId: 11 }), { programmeId: 2, yearNo: 3, batchId: null });
    assert.deepEqual(chooseYear(courses, batches, { batchId: 12 }), { programmeId: 1, yearNo: null, batchId: 12 });
    assert.deepEqual(chooseYear(courses, batches, { programmeId: 1, yearNo: 4 }), { programmeId: 1, yearNo: 4, batchId: null });
  });
  it("opens the first year with a batch otherwise", () => {
    assert.deepEqual(chooseYear(courses, batches, { programmeId: 2, yearNo: 9 }), { programmeId: 2, yearNo: 2, batchId: null });
    assert.deepEqual(chooseYear(courses, [], {}), { programmeId: 1, yearNo: 1, batchId: null });
    assert.equal(chooseYear([], [], {}), null);
  });
});

describe("splitChosen", () => {
  it("puts the subject's teachers first and keeps everyone else", () => {
    const people = [{ staffId: 1 }, { staffId: 2 }, { staffId: 3 }];
    assert.deepEqual(splitChosen(people, [3, 9]), { first: [{ staffId: 3 }], rest: [{ staffId: 1 }, { staffId: 2 }] });
  });
});
