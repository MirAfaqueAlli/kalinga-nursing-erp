import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildHeadCandidates,
  initialsOf,
  matchesCandidate,
  rankCandidatesForDept,
  type HeadCandidateRow,
} from "../department-head-rules";

const rows: HeadCandidateRow[] = [
  { userId: 10, username: "kalvin", staffName: "Kalvin Clarke", designation: "Tutor", deptId: 6, deptName: "Community Health Nursing", hasHodRole: false },
  { userId: 55, username: "mir", staffName: null, designation: null, deptId: null, deptName: null, hasHodRole: true },
  { userId: 56, username: "hero", staffName: "Asha Rao", designation: "Professor", deptId: 3, deptName: "Medical-Surgical Nursing", hasHodRole: true },
];
const depts = [
  { deptId: 3, name: "Medical-Surgical Nursing", headUserId: 56 },
  { deptId: 6, name: "Community Health Nursing", headUserId: 55 },
  { deptId: 8, name: "Fundamentals of Nursing", headUserId: 55 },
];

describe("buildHeadCandidates", () => {
  it("uses staff names, falls back to username, and maps headships", () => {
    const list = buildHeadCandidates(rows, depts);
    assert.deepEqual(list.map((c) => c.displayName), ["Asha Rao", "Kalvin Clarke", "mir"]);
    const mir = list.find((c) => c.userId === 55)!;
    assert.deepEqual(mir.heads.map((h) => h.deptId), [6, 8]);
    assert.equal(list.find((c) => c.userId === 10)!.heads.length, 0);
  });

  it("merges duplicate rows for one user, keeping the HOD flag and staff details", () => {
    const list = buildHeadCandidates(
      [
        { userId: 1, username: "a", staffName: null, designation: null, deptId: null, deptName: null, hasHodRole: true },
        { userId: 1, username: "a", staffName: "Anita", designation: "Lecturer", deptId: 4, deptName: "OBG", hasHodRole: false },
      ],
      [],
    );
    assert.equal(list.length, 1);
    assert.equal(list[0].displayName, "Anita");
    assert.equal(list[0].hasHodRole, true);
    assert.equal(list[0].deptId, 4);
  });
});

describe("rankCandidatesForDept", () => {
  it("puts the department's own staff first, then HOD-role holders", () => {
    const list = buildHeadCandidates(rows, depts);
    const { own, others } = rankCandidatesForDept(list, 6);
    assert.deepEqual(own.map((c) => c.userId), [10]);
    assert.deepEqual(others.map((c) => c.hasHodRole), [true, true]);
  });
});

describe("matchesCandidate", () => {
  const [asha] = buildHeadCandidates(rows, depts);
  it("matches name, designation, department and username, case-insensitively", () => {
    for (const q of ["asha", "PROFESSOR", "surgical", "hero", "  "]) {
      assert.equal(matchesCandidate(asha, q), true, q);
    }
    assert.equal(matchesCandidate(asha, "paediatric"), false);
  });
});

describe("initialsOf", () => {
  it("skips filler words and symbols", () => {
    assert.equal(initialsOf("Obstetrics & Gynaecology"), "OG");
    assert.equal(initialsOf("Fundamentals of Nursing"), "FN");
    assert.equal(initialsOf("Medical-Surgical Nursing"), "MS");
    assert.equal(initialsOf("mir"), "MI");
    assert.equal(initialsOf(""), "?");
  });
});
