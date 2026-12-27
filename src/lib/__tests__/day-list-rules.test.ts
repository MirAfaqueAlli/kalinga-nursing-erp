import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addRow,
  breakInTheWay,
  changeEnd,
  changeLength,
  changeMinutes,
  changeStart,
  checkBreaks,
  classesWanted,
  classNumbers,
  closeFree,
  copyRows,
  emptyRow,
  freeTimes,
  inOrder,
  missingIn,
  readLengths,
  swapRow,
  weekChanges,
  weekProblems,
  weekStamp,
  type DayRow,
  type OtherClass,
} from "../day-list-rules";

const row = (key: string, start: string, end: string, more: Partial<DayRow> = {}) =>
  emptyRow(key, 1, { start, end, offeringId: 14, typeId: 688, staffId: 3, ...more });
const pause = (key: string, start: string, end: string, name = "Lunch") => emptyRow(key, 1, { isBreak: true, name, start, end });
const show = (rows: readonly DayRow[]) => rows.map((x) => `${x.key} ${x.start}-${x.end}`);

/** 9–10, 10–11, lunch 11–11:30, 11:30–12:30, free hour, 13:30–14:30 */
const DAY = [row("a", "09:00", "10:00"), row("b", "10:00", "11:00"), pause("l", "11:00", "11:30"), row("c", "11:30", "12:30"), row("d", "13:30", "14:30")];

describe("a day's list fills its own times", () => {
  it("needs only the first start", () => {
    let day = addRow([], emptyRow("a", 1), 50);
    assert.deepEqual(show(day), ["a -"]);
    day = changeStart(day, "a", "09:00", 50);
    day = addRow(day, emptyRow("b", 1), 50);
    day = addRow(day, pause("l", "", ""), null);
    assert.deepEqual(show(day), ["a 09:00-09:50", "b 09:50-10:40", "l 10:40-"]);
    day = changeMinutes(day, "l", 20);
    day = addRow(day, emptyRow("c", 1), 100);
    assert.deepEqual(show(day), ["a 09:00-09:50", "b 09:50-10:40", "l 10:40-11:00", "c 11:00-12:40"]);
  });
  it("leaves the end open when the length isn't known", () => {
    assert.deepEqual(show(addRow([row("a", "09:00", "10:00")], emptyRow("b", 1), null)), ["a 09:00-10:00", "b 10:00-"]);
  });
  it("pushes the rows below down, until a free hour takes it up", () => {
    assert.deepEqual(show(changeEnd(DAY, "a", "10:15")), ["a 09:00-10:15", "b 10:15-11:15", "l 11:15-11:45", "c 11:45-12:45", "d 13:30-14:30"]);
    assert.deepEqual(show(changeEnd(DAY, "b", "12:30")).slice(1), ["b 10:00-12:30", "l 12:30-13:00", "c 13:00-14:00", "d 14:00-15:00"]);
  });
  it("pulls them up until the first free time", () => {
    assert.deepEqual(show(changeEnd(DAY, "a", "09:50")), ["a 09:00-09:50", "b 09:50-10:50", "l 10:50-11:20", "c 11:20-12:20", "d 13:30-14:30"]);
  });
  it("moves the day when the first class starts at another time", () => {
    assert.deepEqual(show(changeStart(DAY, "a", "09:30", 60)), ["a 09:30-10:30", "b 10:30-11:30", "l 11:30-12:00", "c 12:00-13:00", "d 13:30-14:30"]);
    assert.deepEqual(show(changeStart(DAY, "a", "08:30", 60)).slice(0, 2), ["a 08:30-09:30", "b 09:30-10:30"]);
  });
  it("leaves the others alone when a class goes before one above it", () => {
    assert.deepEqual(show(changeStart(DAY, "d", "08:00", 60)), ["d 08:00-09:00", "a 09:00-10:00", "b 10:00-11:00", "l 11:00-11:30", "c 11:30-12:30"]);
  });
  it("makes room for a class or a break in between", () => {
    assert.deepEqual(show(addRow(DAY, emptyRow("n", 1), 60, "a")), [
      "a 09:00-10:00", "n 10:00-11:00", "b 11:00-12:00", "l 12:00-12:30", "c 12:30-13:30", "d 13:30-14:30",
    ]);
    const short = changeMinutes(addRow(DAY, pause("t", "", "", "Tea"), null, "a"), "t", 10);
    assert.deepEqual(show(short), ["a 09:00-10:00", "t 10:00-10:10", "b 10:10-11:10", "l 11:10-11:40", "c 11:40-12:40", "d 13:30-14:30"]);
  });
  it("does not move anyone up while another section is still in class", () => {
    const day = [row("a", "10:00", "12:00", { sectionId: 1 }), row("b", "10:00", "12:00", { sectionId: 2 }), row("c", "12:00", "13:00")];
    assert.deepEqual(show(changeEnd(day, "a", "11:00")), ["a 10:00-11:00", "b 10:00-12:00", "c 12:00-13:00"]);
    assert.deepEqual(show(changeEnd(day, "a", "12:30")), ["a 10:00-12:30", "b 10:00-12:00", "c 12:30-13:30"]);
    assert.deepEqual(show(addRow(day, emptyRow("n", 1), 60, "a")), ["a 10:00-12:00", "b 10:00-12:00", "n 12:00-13:00", "c 13:00-14:00"]);
    assert.deepEqual([...classNumbers(day).values()], [1, 1, 2]);
  });
  it("shows free times and closes them", () => {
    const [free, ...more] = freeTimes(DAY);
    assert.deepEqual([free, more.length], [{ after: "c", start: "12:30", end: "13:30" }, 0]);
    assert.deepEqual(show(closeFree(DAY, free)).at(-1), "d 12:30-13:30");
  });
  it("changes places, keeping lengths and the free time between", () => {
    assert.deepEqual(show(swapRow(DAY, "c", -1)).slice(1, 4), ["b 10:00-11:00", "c 11:00-12:00", "l 12:00-12:30"]);
    assert.deepEqual(show(swapRow(DAY, "c", 1)).slice(3), ["d 11:30-12:30", "c 13:30-14:30"]);
    assert.deepEqual(show(swapRow(DAY, "a", -1)), show(DAY));
  });
  it("numbers classes, not breaks", () => {
    assert.deepEqual([...classNumbers(DAY)], [["a", 1], ["b", 2], ["c", 3], ["d", 4]]);
  });
  it("gives a new length to the classes that had the old one", () => {
    const day = [row("a", "09:00", "10:00"), row("b", "10:00", "12:00"), row("x", "12:00", "13:00", { typeId: 689 }), row("c", "13:00", "14:00")];
    assert.deepEqual(show(changeLength(day, 688, 60, 50)), ["a 09:00-09:50", "b 09:50-11:50", "x 11:50-12:50", "c 12:50-13:40"]);
    assert.deepEqual(show(changeLength([row("a", "09:00", "")], 688, null, 50)), ["a 09:00-09:50"]);
  });
  it("copies a day as new classes", () => {
    let n = 0;
    const copy = copyRows([row("a", "09:00", "10:00", { slotId: 7 }), pause("l", "10:00", "10:30")], 2, () => `n${(n += 1)}`);
    assert.deepEqual(copy.map((x) => [x.key, x.day, x.slotId, x.start, x.name]), [["n1", 2, null, "09:00", ""], ["n2", 2, null, "10:00", "Lunch"]]);
  });
  it("keeps a row without a time below the one it was added to", () => {
    assert.deepEqual(inOrder([row("a", "09:00", "10:00"), row("n", "", ""), row("b", "08:00", "09:00")]).map((x) => x.key), ["b", "a", "n"]);
  });
});

describe("what is in the way", () => {
  const names = {
    subject: (id: number | null) => (id === 14 ? "Anatomy" : "English"),
    teacher: () => "Hero",
    section: (id: number | null) => (id === 1 ? "A" : "B"),
  };
  const other = (more: Partial<OtherClass>): OtherClass => ({
    day: 1, start: "09:00", end: "10:00", staffId: 3, ofBatch: false, sectionId: null, label: "GNM, 2nd year", validFrom: null, validTo: null, ...more,
  });
  const run = (rows: DayRow[], others: OtherClass[] = [], changed: string[] | null = null) =>
    Object.fromEntries(weekProblems({ rows, others, names, isChanged: (x) => changed === null || changed.includes(x.key) }));

  it("names the teacher's class in another batch", () => {
    assert.deepEqual(run([row("a", "09:30", "10:30")], [other({})]), { a: ["Hero is teaching GNM, 2nd year at this time (09:00–10:00)"] });
    assert.deepEqual(run([row("a", "10:00", "11:00")], [other({})]), {});
    assert.deepEqual(run([row("a", "09:00", "10:00", { staffId: 4 })], [other({})]), {});
  });
  it("tells classes, breaks and sections apart", () => {
    assert.deepEqual(run([row("a", "09:00", "10:00"), row("b", "09:30", "10:30", { offeringId: 15, staffId: 4 })]), {
      a: ["English is at this time too (09:30–10:30)"],
      b: ["Anatomy is at this time too (09:00–10:00)"],
    });
    assert.deepEqual(run([row("a", "10:30", "11:30"), pause("l", "11:00", "11:30")]), { a: ["Runs into Lunch (11:00–11:30)"] });
    const labs = [row("a", "09:00", "10:00", { sectionId: 1 }), row("b", "09:00", "10:00", { sectionId: 2, staffId: 4 })];
    assert.deepEqual(run(labs), {});
    assert.deepEqual(run([labs[0], { ...labs[1], staffId: 3 }]), {
      a: ["Hero is with Section B at this time"],
      b: ["Hero is with Section A at this time"],
    });
  });
  it("looks at the dates too, and at extra classes", () => {
    const until = row("a", "09:00", "10:00", { validTo: "2027-01-31" });
    assert.deepEqual(run([until, row("b", "09:00", "10:00", { validFrom: "2027-02-01" })]), {});
    const extra = other({ ofBatch: true, staffId: 9, label: "English", validFrom: "2026-12-28", validTo: "2026-12-28" });
    assert.deepEqual(run([row("a", "09:00", "10:00")], [extra]), { a: ["Extra class of English on 28/12/2026 at this time (09:00–10:00)"] });
  });
  it("leaves out what was there before", () => {
    const rows = [row("a", "09:00", "10:00"), row("b", "09:00", "10:00")];
    assert.deepEqual(run(rows, [other({})], []), {});
    assert.equal(run([row("a", "10:00", "09:00")]).a[0], "Ends before it starts");
  });
  it("knows what is still missing", () => {
    const p = { canTeach: (id: number) => id !== 9, needsTeacher: () => true };
    assert.deepEqual(missingIn(emptyRow("a", 1), p), ["subject", "type", "teacher", "start", "end"]);
    assert.deepEqual(missingIn(row("a", "09:00", "10:00", { staffId: 9 }), p), ["teacher"]);
    assert.deepEqual(missingIn(pause("l", "09:00", "", ""), p), ["name", "end"]);
  });
});

describe("saving the week", () => {
  const old = [row("s1", "09:00", "10:00", { slotId: 1 }), row("s2", "10:00", "11:00", { slotId: 2 }), row("s3", "11:00", "12:00", { slotId: 3 })];
  it("finds what was added, changed and taken off", () => {
    const res = weekChanges(old, [old[0], { ...old[1], staffId: 8 }, row("n", "12:00", "13:00"), pause("l", "13:00", "14:00")]);
    assert.deepEqual([res?.added.map((x) => x.key), res?.changed.map((x) => x.to.key), res?.removed.map((x) => x.key)], [["n"], ["s2"], ["s3"]]);
  });
  it("leaves a class alone that was taken off and put back", () => {
    assert.deepEqual(weekChanges(old, [...old.slice(0, 2), row("n", "11:00", "12:00")]), { removed: [], changed: [], added: [] });
    assert.equal(weekChanges(old, [row("x", "09:00", "10:00", { slotId: 9 })]), null);
  });
  it("notices what others changed", () => {
    assert.equal(weekStamp(old), weekStamp([old[2], old[0], old[1]]));
    assert.notEqual(weekStamp(old), weekStamp([old[0], old[1], { ...old[2], staffId: 8 }]));
    assert.notEqual(weekStamp(old), weekStamp([...old, pause("l", "13:00", "14:00")]));
  });
  it("checks breaks and lengths", () => {
    assert.ok("breaks" in checkBreaks([{ day: 1, name: "Tea", start: "10:00", end: "10:10" }]));
    for (const bad of [null, [{ day: 8, name: "Tea", start: "10:00", end: "10:10" }], [{ day: 1, name: " ", start: "10:00", end: "10:10" }], [{ day: 1, name: "Tea", start: "10:00", end: "10:00" }]]) {
      assert.ok("error" in checkBreaks(bad));
    }
    assert.deepEqual(readLengths({ theory: 50, lab: 0, clinical: "60", x: 7.5 }), { theory: 50 });
    assert.deepEqual(readLengths(null), {});
    const lunch = [{ day: 1, name: "Lunch", start: "13:00", end: "14:00" }];
    assert.equal(breakInTheWay(lunch, { dayOfWeek: 1, startTime: "12:30:00", endTime: "13:30:00" })?.name, "Lunch");
    assert.equal(breakInTheWay(lunch, { dayOfWeek: 1, startTime: "12:00:00", endTime: "13:00:00" }), null);
  });
  it("counts the classes a subject needs", () => {
    assert.equal(classesWanted({ needed: 120, held: 20, weeks: 30, minutes: 50 }), 4);
    assert.equal(classesWanted({ needed: 20, held: 30, weeks: 30, minutes: 50 }), 0);
    assert.equal(classesWanted({ needed: 120, held: 0, weeks: 1, minutes: 50 }), null);
    assert.equal(classesWanted({ needed: 120, held: 0, weeks: 30, minutes: null }), null);
  });
});
