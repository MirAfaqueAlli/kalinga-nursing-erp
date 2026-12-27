import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  classState,
  dayCells,
  dayInYear,
  hoursAdvice,
  isExtraClass,
  studentWeek,
  weekColumns,
  weekHours,
  weeksLeft,
  yearHours,
  type HourClass,
} from "../timetable-grid-rules";

const at = (startTime: string, endTime: string) => ({ startTime: `${startTime}:00`, endTime: `${endTime}:00` });

const lunch = (day: number, start = "13:00", end = "14:00") => ({ day, name: "Lunch", start, end });
/** 9, 10, 11, 12, lunch, 14, 15 */
const DAY = weekColumns(
  ["09", "10", "11", "12", "14", "15"].map((h) => at(`${h}:00`, `${Number(h) + 1}:00`)),
  [lunch(1)],
);
const say = (columns: ReturnType<typeof weekColumns>) => columns.map((x) => `${x.label} ${x.start}-${x.end}`);

describe("the weekly grid", () => {
  it("takes its columns from the classes and breaks", () => {
    assert.deepEqual(say(DAY).slice(3), ["4 12:00-13:00", "Lunch 13:00-14:00", "5 14:00-15:00", "6 15:00-16:00"]);
    assert.deepEqual(weekColumns([], []), []);
  });
  it("follows the usual day when one day differs", () => {
    const usual = [at("09:00", "09:50"), at("09:50", "10:40")];
    const cols = weekColumns([...usual, ...usual, at("09:00", "10:00"), at("10:00", "10:45")], [lunch(1, "11:00", "11:30"), lunch(2, "11:00", "11:30"), lunch(6, "10:45", "11:15")]);
    assert.deepEqual(say(cols), ["1 09:00-09:50", "2 09:50-10:40", "Lunch 11:00-11:30"]);
  });
  it("splits a long class where shorter ones fill it", () => {
    const lab = at("14:00", "16:00");
    assert.deepEqual(say(weekColumns([lab, lab, lab, at("14:00", "15:00"), at("15:00", "16:00")], [])), ["1 14:00-15:00", "2 15:00-16:00"]);
    assert.deepEqual(say(weekColumns([lab, lab, at("14:00", "15:00")], [])), ["1 14:00-16:00"]);
  });
  it("gives a column to what is outside the others", () => {
    assert.deepEqual(say(weekColumns([at("09:00", "10:00"), at("17:00", "18:00")], [])), ["1 09:00-10:00", "2 17:00-18:00"]);
  });
  it("lets a long class span its columns, and fills the rest", () => {
    const cells = dayCells(DAY, [at("14:00", "16:00")]);
    assert.deepEqual(cells.map((c) => [c.from, c.span, c.items.length]), [
      [0, 1, 0], [1, 1, 0], [2, 1, 0], [3, 1, 0], [4, 1, 0], [5, 2, 1],
    ]);
  });
  it("keeps the shape of a day that runs a little late", () => {
    const day = [at("09:15", "10:15"), at("10:15", "11:15"), at("12:10", "13:10"), { ...at("13:10", "14:10"), isBreak: true }, at("14:10", "15:10")];
    assert.deepEqual(dayCells(DAY, day).map((c) => [c.from, c.span, c.items.length]), [
      [0, 1, 1], [1, 1, 1], [2, 1, 0], [3, 1, 1], [4, 1, 1], [5, 1, 1], [6, 1, 0],
    ]);
    // An extra break has no column: it stands with the class beside it.
    assert.equal(dayCells(DAY, [{ ...at("10:00", "10:10"), isBreak: true }, at("10:10", "11:00")])[1].items.length, 2);
  });
  it("puts classes that share a column into one cell", () => {
    const cells = dayCells(DAY, [at("09:30", "10:30"), at("10:00", "12:00"), at("09:00", "10:00")]);
    assert.deepEqual([cells[0].span, cells[0].items.length], [3, 3]);
    assert.equal(cells.reduce((n, c) => n + c.span, 0), 7);
  });
});

describe("classes of the week", () => {
  const year = { startDate: "2026-08-04", endDate: "2027-08-03" };
  it("tells running, coming and ended ones apart", () => {
    const day = "2026-12-23";
    assert.equal(classState({ validFrom: null, validTo: null }, year, day), "now");
    assert.equal(classState({ validFrom: "2027-01-04", validTo: null }, year, day), "coming");
    assert.equal(classState({ validFrom: null, validTo: "2026-12-22" }, year, day), "over");
    assert.equal(isExtraClass({ validFrom: day, validTo: day }), true);
    assert.equal(isExtraClass({ validFrom: null, validTo: null }), false);
  });
  it("shows a year to come from its first day", () => {
    assert.equal(dayInYear("2026-12-23", { startDate: "2027-08-04", endDate: "2028-08-03" }), "2027-08-04");
    assert.equal(dayInYear("2026-12-23", year), "2026-12-23");
  });
});

describe("hours by the end of the year", () => {
  const cls = (x: Partial<HourClass>): HourClass => ({
    slotId: 1, offeringId: 14, sectionId: null, dayOfWeek: 1, slotType: "theory", validFrom: null, validTo: null,
    ...at("09:00", "10:00"), ...x,
  });
  const run = (p: Partial<Parameters<typeof yearHours>[0]>) =>
    yearHours({ classes: [], held: [], from: "2026-12-23", to: "2027-01-19", isOff: () => false, sectionIds: [], ...p });

  it("adds classes held to those still to come, without days off", () => {
    // Mondays 28/12, 04/01, 11/01, 18/01; 11/01 is off.
    const res = run({
      classes: [cls({})],
      held: [{ slotId: 1, offeringId: 14, sectionId: null, date: "2026-12-21", hours: 1, part: "theory" }],
      isOff: (d) => d === "2027-01-11",
    });
    assert.deepEqual(res.get("14:theory")?.get(0), { held: 1, planned: 3 });
  });
  it("does not count a class twice on a day its attendance is taken", () => {
    const res = run({
      classes: [cls({ dayOfWeek: 3, validTo: "2026-12-30" })],
      held: [{ slotId: 1, offeringId: 14, sectionId: null, date: "2026-12-23", hours: 1, part: "theory" }],
    });
    assert.deepEqual(res.get("14:theory")?.get(0), { held: 1, planned: 1 });
  });
  it("counts each section by itself, with the classes of the whole batch", () => {
    const res = run({
      classes: [
        cls({ slotType: "lab", sectionId: 5, ...at("14:00", "16:00") }),
        cls({ slotId: 2, slotType: "lab", sectionId: 6 }),
        cls({ slotId: 3, slotType: "lab", dayOfWeek: 2 }),
      ],
      sectionIds: [5, 6],
      // Section 6 is on hospital duty on one of the Mondays.
      isOff: (d, section) => section === 6 && d === "2026-12-28",
    });
    assert.deepEqual(res.get("14:practical")?.get(5), { held: 0, planned: 12 });
    assert.deepEqual(res.get("14:practical")?.get(6), { held: 0, planned: 7 });
  });
  it("turns missing hours into classes a week", () => {
    const tell = (needed: number, got: number, weeks = 30) => hoursAdvice({ needed, got, weeks, classHours: 1 });
    assert.deepEqual(tell(120, 60), { kind: "add", classes: 2 });
    assert.deepEqual(tell(60, 120), { kind: "drop", classes: 2 });
    assert.deepEqual(tell(60, 52), { kind: "short", hours: 8 });
    assert.deepEqual(tell(60, 63), { kind: "enough" });
    assert.deepEqual(tell(60, 50, 1), { kind: "short", hours: 10 });
    assert.deepEqual(hoursAdvice({ needed: 60, got: 0, weeks: 30, classHours: null }), { kind: "short", hours: 60 });
  });
  it("counts the weeks left by days with classes", () => {
    // Mondays and Tuesdays from 21/12 to 03/01, one of them off.
    assert.equal(weeksLeft({ days: [1, 2], from: "2026-12-21", to: "2027-01-03", isOff: (d) => d === "2026-12-28" }), 1.5);
    assert.equal(weeksLeft({ days: [], from: "2026-12-21", to: "2027-01-03", isOff: () => false }), 0);
  });
  it("does not add the labs of two sections to one student's week", () => {
    const week = [
      { ...at("09:00", "10:00"), sectionId: null },
      { ...at("14:00", "16:00"), sectionId: 5 },
      { ...at("14:00", "15:00"), sectionId: 6 },
    ];
    assert.deepEqual(studentWeek(week, [5, 6]), { least: 2, most: 3 });
    assert.deepEqual(studentWeek(week, [5]), { least: 3, most: 3 });
  });
  it("leaves out free periods, and adds up a week", () => {
    assert.equal(run({ classes: [cls({ slotType: "free" })] }).size, 0);
    assert.equal(weekHours([at("09:00", "10:00"), at("10:00", "11:30")]), 2.5);
  });
});
