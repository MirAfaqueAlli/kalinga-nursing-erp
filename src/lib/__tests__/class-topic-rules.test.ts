import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { asInput, backWithNotice, byTeacher, countClasses, isShown, plannedText, readShow, readTopic, sameTopic, taughtText } from "../class-topic-rules";

const units = [
  { unitId: 1, part: null, unitNo: 1, title: "Vital signs" },
  { unitId: 2, part: "Nursing", unitNo: 2, title: "First aid" },
];
const taught = { unit: units[0], topic: null, planIds: [] };

describe("class topic", () => {
  it("needs a unit or words", () => {
    assert.deepEqual(readTopic({ unitId: null, topic: "  " }, units), { ok: false, error: "Choose the unit or write the topic." });
    assert.deepEqual(readTopic({ unitId: null, topic: "" }, []), { ok: false, error: "Write the topic." });
    assert.deepEqual(readTopic({ unitId: 1, topic: "" }, units), { ok: true, unitId: 1, topic: null });
    assert.deepEqual(readTopic({ unitId: null, topic: " Taking  a\npulse " }, []), { ok: true, unitId: null, topic: "Taking a pulse" });
  });
  it("refuses a unit of another subject, but keeps a saved one that was switched off", () => {
    assert.equal(readTopic({ unitId: 9, topic: "x" }, units).ok, false);
    assert.equal(readTopic({ unitId: 9, topic: "x" }, units, 9).ok, true);
  });
  it("refuses a topic longer than the column", () => {
    assert.equal(readTopic({ unitId: null, topic: "a".repeat(256) }, units).ok, false);
    assert.equal(readTopic({ unitId: null, topic: "a".repeat(255) }, units).ok, true);
  });
  it("says it in one line", () => {
    assert.equal(taughtText({ unit: units[0], topic: "Pulse", planIds: [] }), "Unit 1: Vital signs, Pulse");
    assert.equal(taughtText({ unit: null, topic: "Pulse", planIds: [] }), "Pulse");
    assert.equal(taughtText({ unit: units[1], topic: null, planIds: [] }), "Nursing, Unit 2: First aid");
  });
  it("keeps topics of the plan as the unit of the first and their words", () => {
    const t = (topic: string, unitId = 1) => ({ topic, unitId, unitTitle: "Eye" });
    assert.deepEqual(plannedText([t("Pulse"), t("Breathing", 2)]), { unitId: 1, topic: "Pulse; Breathing" });
    // A unit planned as one topic says its name once.
    assert.deepEqual(plannedText([t("Eye")]), { unitId: 1, topic: null });
    assert.equal(plannedText([t("a".repeat(250)), t("b".repeat(250))]).topic!.length, 255);
  });
  it("fills the fields with what was saved", () => {
    assert.deepEqual(asInput(null), { planIds: [], unitId: null, topic: "" });
    assert.deepEqual(asInput({ unit: units[0], topic: "Pulse", planIds: [7] }), { planIds: [7], unitId: null, topic: "" });
    assert.deepEqual(asInput({ unit: units[0], topic: "Pulse", planIds: [] }), { planIds: [], unitId: 1, topic: "Pulse" });
    const a = { planIds: [1, 2], unitId: null, topic: "" };
    assert.equal(sameTopic(a, { ...a, planIds: [2, 1] }), true);
    assert.equal(sameTopic(a, { ...a, planIds: [2] }), false);
  });
});

describe("classes of a month", () => {
  const list = [
    { state: "taken" as const, taught, staffId: 2, teacher: "Mita" },
    { state: "taken" as const, taught: null, staffId: 1, teacher: "Asha" },
    { state: "not_marked" as const, taught: null, staffId: 1, teacher: "Asha" },
    { state: "not_held" as const, taught: null, staffId: null, teacher: null },
  ];
  it("counts them; only a class that was taken can miss its topic", () => {
    assert.deepEqual(countClasses(list), { classes: 4, taken: 2, notMarked: 1, notHeld: 1, withoutTopic: 1 });
  });
  it("has a line per teacher, without a teacher last", () => {
    assert.deepEqual(byTeacher(list).map((x) => [x.teacher, x.classes, x.withoutTopic]), [["Asha", 2, 1], ["Mita", 1, 0], [null, 1, 0]]);
  });
  it("shows the chosen ones", () => {
    assert.equal(list.filter((x) => isShown(x, "")).length, 4);
    assert.equal(list.filter((x) => isShown(x, "no_topic")).length, 1);
    assert.equal(list.filter((x) => isShown(x, "taken")).length, 2);
    assert.equal(readShow("nonsense"), "");
  });
});

describe("the way back", () => {
  it("keeps the page and its filters, with the new message", () => {
    assert.equal(backWithNotice("/attendance/taken?staffId=3&notice=old", "Saved", "/attendance/classes"), "/attendance/taken?staffId=3&notice=Saved");
  });
  it("never leaves the attendance pages", () => {
    for (const x of ["https://evil.example/", "//evil.example", "/attendance/taken/../../x", ""]) {
      assert.equal(backWithNotice(x, "Saved", "/attendance/classes"), "/attendance/classes?notice=Saved");
    }
  });
});
