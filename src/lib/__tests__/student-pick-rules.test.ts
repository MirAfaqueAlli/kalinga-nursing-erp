import assert from "node:assert/strict";
import { test } from "node:test";

import { pickLabel, pickStudent } from "../student-pick-rules";

const person = (studentId: number, name: string, rollNo: string | null, admissionNo: string, batchName: string | null) => ({
  studentId, rollNo, admissionNo, label: pickLabel({ name, rollNo, admissionNo, batchName }),
});
const list = [
  person(1, "Asha Das", "001", "KNC-1", "GNM 2026-2029"),
  person(2, "Asha Das", "001", "KNC-2", "BSC 2026-2030"),
  person(3, "Bina (Rani) Rao", "GNM-2", "KNC-3", "GNM 2026-2029"),
  person(4, "Chitra", null, "KNC-4", null),
];

test("the list shows the roll no. and batch, the admission no. only without one", () => {
  assert.equal(list[0].label, "Asha Das (001, GNM 2026-2029)");
  assert.equal(list[3].label, "Chitra (KNC-4)");
});

test("a student is found by the line of the list or by a number", () => {
  assert.equal(pickStudent("Asha Das (001, BSC 2026-2030)", list)?.studentId, 2);
  assert.equal(pickStudent("  bina (rani)  rao (GNM-2, gnm 2026-2029) ", list)?.studentId, 3);
  assert.equal(pickStudent("gnm-2", list)?.studentId, 3);
  assert.equal(pickStudent("KNC-1", list)?.studentId, 1);
});

test("nobody is taken when the text fits two students or none", () => {
  assert.equal(pickStudent("001", list), null);
  assert.equal(pickStudent("Asha Das", list), null);
  assert.equal(pickStudent(" ", list), null);
});
