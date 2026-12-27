import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  followPlan,
  hoursText,
  nextTopic,
  offeredTopics,
  oneSection,
  readRows,
  rowsKey,
  spanText,
  standing,
  standingText,
  syllabusLines,
  topicsFromSyllabus,
  usualMinutes,
  whichClass,
  type Lesson,
  type PlannedClass,
  type PlannedTopic,
  type PlanTopic,
} from "../lesson-plan-rules";

const topic = (planId: number, over: Partial<PlanTopic> = {}): PlanTopic => ({
  planId,
  unitId: 1,
  topic: `T${planId}`,
  kind: "theory",
  classes: 1,
  taughtBefore: null,
  ...over,
});
const lesson = (planId: number, date: string, over: Partial<Lesson> = {}): Lesson => ({
  planId,
  sessionId: Number(date.slice(-2)),
  date,
  startTime: "09:00:00",
  sectionId: null,
  teacher: "Asha",
  ...over,
});
const cls = (date: string, over: Partial<PlannedClass> = {}): PlannedClass => ({
  date,
  startTime: "09:00:00",
  endTime: "10:00:00",
  kind: "theory",
  sectionId: null,
  ...over,
});

describe("lesson plan: which topics are taught and when the others come", () => {
  it("gives the classes to come one after the other", () => {
    const s = followPlan([topic(1), topic(2, { classes: 2 }), topic(3)], [], [cls("2027-01-03"), cls("2027-01-01"), cls("2027-01-02")]);
    assert.deepEqual(s.map((x) => x.dates), [["2027-01-01"], ["2027-01-02", "2027-01-03"], []]);
    assert.deepEqual(s.map((x) => x.left), [1, 2, 1]);
  });

  it("moves the dates when a class is lost, because only classes held count", () => {
    const [a, b] = followPlan([topic(1), topic(2)], [lesson(1, "2027-01-01")], [cls("2027-01-05")]);
    assert.equal(a.taught, true);
    assert.deepEqual(b.dates, ["2027-01-05"]);
  });

  it("keeps a topic open until it had its classes", () => {
    const [a] = followPlan([topic(1, { classes: 3 })], [lesson(1, "2027-01-01")], [cls("2027-01-02"), cls("2027-01-03"), cls("2027-01-04")]);
    assert.equal(a.taught, false);
    assert.equal(a.had, 1);
    assert.deepEqual(a.dates, ["2027-01-02", "2027-01-03"]);
  });

  it("counts a topic as taught when the next one of its kind was started later", () => {
    const topics = [topic(1, { classes: 3 }), topic(2, { classes: 2 })];
    assert.equal(followPlan(topics, [lesson(1, "2027-01-01"), lesson(2, "2027-01-02")], [])[0].taught, true);
    // Taught out of order: the first one was not finished afterwards.
    assert.equal(followPlan(topics, [lesson(2, "2027-01-01"), lesson(1, "2027-01-02")], [])[0].taught, false);
    // Of another kind.
    const mixed = [topic(1, { classes: 3 }), topic(2, { kind: "practical" })];
    assert.equal(followPlan(mixed, [lesson(1, "2027-01-01"), lesson(2, "2027-01-02")], [])[0].taught, false);
  });

  it("does not call a topic taught that never had a class, though a later one was", () => {
    assert.equal(followPlan([topic(1), topic(2)], [lesson(2, "2027-01-02")], [])[0].taught, false);
  });

  it("takes topics marked as taught before", () => {
    const [a, b] = followPlan([topic(1, { taughtBefore: "2026-12-01", classes: 2 }), topic(2)], [], [cls("2027-01-01")]);
    assert.equal(a.taught, true);
    assert.equal(a.from, "2026-12-01");
    assert.deepEqual(b.dates, ["2027-01-01"]);
  });

  it("counts sections side by side, not after each other", () => {
    const [a] = followPlan(
      [topic(1, { classes: 2 })],
      [lesson(1, "2027-01-01", { sectionId: 1 }), lesson(1, "2027-01-02", { sectionId: 2 })],
      [],
    );
    assert.equal(a.had, 1);
    assert.equal(a.taught, false);
    assert.equal(oneSection([cls("a", { sectionId: 2 }), cls("b", { sectionId: 1 }), cls("c")]).length, 2);
    // Practical by section, theory together.
    const p = (sectionId: number) => cls("a", { sectionId, kind: "practical" });
    assert.equal(oneSection([cls("b"), p(4), p(5)]).length, 2);
  });

  it("gives practical topics the practical classes", () => {
    const s = followPlan([topic(1, { kind: "practical" }), topic(2)], [], [cls("2027-01-01"), cls("2027-01-02", { kind: "practical" })]);
    assert.deepEqual(s.map((x) => x.dates), [["2027-01-02"], ["2027-01-01"]]);
  });
});

describe("lesson plan: how a subject stands", () => {
  const base = { past: { theory: 0, practical: 0 }, coming: { theory: 10, practical: 0 }, isOver: false };
  const plan = (n: number, taught = 0) =>
    followPlan(Array.from({ length: n }, (_, i) => topic(i + 1, i < taught ? { taughtBefore: "2026-12-01" } : {})), [], []);

  it("says each thing in plain words", () => {
    assert.equal(standingText(standing({ ...base, states: [] })), "No plan yet");
    assert.equal(standingText(standing({ ...base, states: plan(10) })), "On time");
    assert.equal(standingText(standing({ ...base, states: plan(12) })), "2 classes too few");
    assert.equal(standingText(standing({ ...base, states: plan(11) })), "1 class too few");
    assert.equal(standingText(standing({ ...base, states: plan(3, 3) })), "All taught");
    assert.equal(standingText(standing({ ...base, coming: { theory: 0, practical: 0 }, states: plan(3) })), "Not on timetable");
    assert.equal(standingText(standing({ ...base, isOver: true, states: plan(3, 2) })), "1 topic not taught");
  });

  it("is behind only from three classes, against an even pace", () => {
    const half = { past: { theory: 50, practical: 0 }, coming: { theory: 50, practical: 0 }, isOver: false };
    assert.equal(standingText(standing({ ...half, states: plan(40, 20) })), "On time");
    assert.equal(standingText(standing({ ...half, states: plan(40, 18) })), "On time");
    assert.equal(standingText(standing({ ...half, states: plan(40, 17) })), "3 classes behind");
  });

  it("does not let spare theory classes hide missing practical ones", () => {
    const states = followPlan([topic(1), topic(2, { kind: "practical" })], [], []);
    assert.deepEqual(standing({ ...base, states }), { key: "short", classes: 1 });
  });
});

describe("lesson plan: topics from the syllabus", () => {
  const hour = { theory: 60, practical: 60 };
  it("reads lines and practical ones", () => {
    assert.deepEqual(syllabusLines("Meaning\n\n  Practical: staining \n"), [
      { topic: "Meaning", kind: "theory" },
      { topic: "Staining", kind: "practical" },
    ]);
    assert.deepEqual(syllabusLines(null), []);
  });

  it("gives the hours of the unit to its topics", () => {
    const t = topicsFromSyllabus({ title: "U", hours: 7, practicalHours: 2, content: "A\nB\nPractical: c" }, hour);
    assert.deepEqual(t, [
      { topic: "A", kind: "theory", classes: 3 },
      { topic: "B", kind: "theory", classes: 2 },
      { topic: "C", kind: "practical", classes: 2 },
    ]);
  });

  it("counts by the length of the classes", () => {
    const t = topicsFromSyllabus({ title: "U", hours: 3, practicalHours: 0, content: "A" }, { theory: 90, practical: 60 });
    assert.deepEqual(t, [{ topic: "A", kind: "theory", classes: 2 }]);
  });

  it("teaches neighbours together when there are more topics than classes, and loses none", () => {
    const t = topicsFromSyllabus({ title: "U", hours: 2, practicalHours: 0, content: "A\nB\nC\nD\nE" }, hour);
    assert.deepEqual(t.map((x) => x.topic), ["A; B", "C; D; E"]);
    const long = Array.from({ length: 6 }, (_, i) => String(i).repeat(100)).join("\n");
    const l = topicsFromSyllabus({ title: "U", hours: 1, practicalHours: 0, content: long }, hour);
    assert.ok(l.every((x) => x.topic.length <= 255));
    assert.equal(l.flatMap((x) => x.topic.split("; ")).length, 6);
  });

  it("takes the title when a unit has no topics", () => {
    assert.deepEqual(topicsFromSyllabus({ title: "Eye", hours: 0, practicalHours: 0, content: null }, hour), [
      { topic: "Eye", kind: "theory", classes: 1 },
    ]);
    assert.deepEqual(topicsFromSyllabus({ title: "Eye", hours: 4, practicalHours: 3, content: null }, hour), [
      { topic: "Eye", kind: "theory", classes: 1 },
      { topic: "Eye", kind: "practical", classes: 3 },
    ]);
  });

  it("knows the usual length of a class", () => {
    const at = (endTime: string) => ({ kind: "theory" as const, startTime: "09:00:00", endTime });
    assert.deepEqual(usualMinutes([at("09:50:00"), at("09:50:00"), at("10:40:00")]), { theory: 50, practical: 60 });
  });
});

describe("lesson plan: changing and choosing topics", () => {
  const row = (planId: number | null, topic: string, classes = 1) => ({ planId, topic, kind: "theory" as const, classes });
  it("leaves empty new rows out and says what is wrong", () => {
    const ok = readRows([row(1, "  A  b "), row(null, " ")]);
    assert.deepEqual(ok, { ok: true, rows: [row(1, "A b")] });
    assert.match((readRows([row(1, "")]) as { error: string }).error, /Write topic 1/);
    assert.match((readRows([row(null, "A", 0)]) as { error: string }).error, /1 to 99/);
    assert.match((readRows([row(null, "x".repeat(256))]) as { error: string }).error, /too long/);
    assert.equal(readRows([row(1, "A"), row(1, "B")]).ok, false);
    assert.notEqual(rowsKey([row(1, "A")]), rowsKey([row(1, "A", 2)]));
  });

  it("offers the next topics, and those chosen before", () => {
    const p = (planId: number, taught = false, kind: "theory" | "practical" = "theory"): PlannedTopic => ({
      planId,
      topic: `T${planId}`,
      kind,
      unit: { unitId: 1, unitNo: 1, part: null, title: "U" },
      classes: 2,
      had: 1,
      taught,
    });
    const all = [p(1, true), p(2, false, "practical"), p(3), p(4), p(5), p(6)];
    assert.equal(nextTopic(all, "theory")?.planId, 3);
    assert.equal(nextTopic(all, "practical")?.planId, 2);
    assert.equal(nextTopic(all, null), null);
    assert.deepEqual(offeredTopics(all, "theory", [1]).map((x) => x.planId), [1, 3, 4]);
    assert.deepEqual(offeredTopics(all, "theory", [1, 3, 4]).map((x) => x.planId), [1, 3, 4, 5]);
    assert.equal(whichClass(all[2]), "class 2 of 2");
    assert.equal(whichClass(all[0]), null);
  });

  it("writes dates and hours", () => {
    const f = (x: string) => x.slice(8);
    assert.equal(spanText("2027-01-05", "2027-01-05", f), "05");
    assert.equal(spanText("2027-01-05", "2027-01-07", f), "05 to 07");
    assert.equal(spanText(null, null, f), null);
    assert.equal(hoursText(90), "1.5");
    assert.equal(hoursText(120), "2");
  });
});
