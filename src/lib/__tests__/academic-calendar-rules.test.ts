import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  eventTone,
  examSpan,
  isSameEvent,
  monthsOf,
  monthWeeks,
  offFor,
  placeEvent,
  spanToReopen,
  staffAreOff,
  stopsClasses,
  usualHolidays,
  usuallyNoClasses,
} from "../academic-calendar-rules";

const years = [
  { ayId: 1, label: "2026-27", startDate: "2026-08-04", endDate: "2027-08-03" },
  { ayId: 2, label: "2025-26", startDate: "2025-08-04", endDate: "2026-08-03" },
];
const today = "2026-12-23";
const place = (startDate: string, endDate = startDate) => placeEvent({ startDate, endDate }, years, today);

describe("academic calendar", () => {
  it("stops classes on every holiday, and elsewhere only when ticked", () => {
    assert.equal(stopsClasses("holiday", false), true);
    assert.equal(stopsClasses("exam_window", true), true);
    assert.equal(stopsClasses("programme", false), false);
  });

  it("ticks No classes by itself only for holidays and vacations", () => {
    assert.equal(usuallyNoClasses("holiday"), true);
    assert.equal(usuallyNoClasses("vacation"), true);
    assert.equal(usuallyNoClasses("programme"), false);
  });

  it("gives staff the day off on holidays, on a vacation when ticked, never for some batches", () => {
    const e = { eventType: "holiday", noClasses: true, batchIds: null, staffOff: false };
    assert.equal(staffAreOff(e), true);
    assert.equal(staffAreOff({ ...e, eventType: null }), true);
    assert.equal(staffAreOff({ ...e, noClasses: false }), false);
    assert.equal(staffAreOff({ ...e, batchIds: [3] }), false);
    assert.equal(staffAreOff({ ...e, eventType: "vacation" }), false);
    assert.equal(staffAreOff({ ...e, eventType: "vacation", staffOff: true }), true);
    assert.equal(staffAreOff({ ...e, eventType: "vacation", staffOff: true, batchIds: [3] }), false);
    assert.equal(staffAreOff({ ...e, eventType: "programme", staffOff: true }), false);
  });

  it("stops classes only for the batches an entry is for", () => {
    const spans = [
      { title: "Exam", from: "2027-01-10", to: "2027-01-15", batchIds: [3] },
      { title: "Holiday", from: "2027-01-14", to: "2027-01-14", batchIds: null },
    ];
    assert.equal(offFor(spans, "2027-01-10", 3), "Exam");
    assert.equal(offFor(spans, "2027-01-10", 4), null);
    assert.equal(offFor(spans, "2027-01-10", null), null);
    assert.equal(offFor(spans, "2027-01-14", 3), "Holiday");
    assert.equal(offFor(spans, "2027-01-14", null), "Holiday");
    assert.equal(offFor(spans, "2027-01-16", 3), null);
  });

  it("takes an exam's days from its dates, else from its papers", () => {
    const none = { startDate: null, endDate: null };
    assert.equal(examSpan(none, []), null);
    assert.deepEqual(examSpan(none, ["2027-02-05", "2027-02-01"]), { startDate: "2027-02-01", endDate: "2027-02-05" });
    assert.deepEqual(examSpan({ startDate: "2027-02-01", endDate: "2027-02-09" }, ["2027-02-03"]), {
      startDate: "2027-02-01",
      endDate: "2027-02-09",
    });
    assert.deepEqual(examSpan({ startDate: "2027-02-08", endDate: null }, ["2027-02-03"]), {
      startDate: "2027-02-08",
      endDate: "2027-02-08",
    });
  });

  it("draws an entry as one bar per week, in the first free lane", () => {
    const e = (id: string, startDate: string, endDate = startDate) => ({ id, startDate, endDate });
    const items = [e("a", "2026-11-28", "2026-12-08"), e("b", "2026-12-02"), e("c", "2026-12-02"), e("d", "2026-12-08")];
    const weeks = monthWeeks("2026-12", items, 2);
    // 1 December 2026 is a Tuesday.
    assert.equal(weeks.length, 5);
    assert.deepEqual(weeks[0].days.slice(0, 3), [null, "2026-12-01", "2026-12-02"]);
    const [a, b] = weeks[0].bars;
    assert.deepEqual([a.item.id, a.lane, a.col, a.span, a.starts, a.ends], ["a", 0, 1, 6, false, false]);
    assert.deepEqual([b.item.id, b.lane, b.col, b.span, b.starts, b.ends], ["b", 1, 2, 1, true, true]);
    assert.deepEqual(weeks[0].hidden, [0, 0, 1, 0, 0, 0, 0]);
    assert.deepEqual(
      weeks[1].bars.map((x) => [x.item.id, x.lane, x.col, x.span, x.starts, x.ends]),
      [["a", 0, 0, 2, false, true], ["d", 1, 1, 1, true, true]],
    );
    assert.deepEqual(weeks[4].days.slice(3), ["2026-12-31", null, null, null]);
  });

  it("finds the academic year from the dates", () => {
    assert.deepEqual(place("2027-01-26"), { ayId: 1 });
    assert.deepEqual(place("2026-10-15", "2026-10-22"), { ayId: 1 });
  });

  it("refuses wrong dates", () => {
    const msg = (r: ReturnType<typeof place>) => r.error ?? "";
    assert.match(msg(place("0226-12-17", "2026-12-18")), /not in any academic year/);
    assert.match(msg(place("2026-02-30")), /correct first day/);
    assert.match(msg(place("2027-01-26", "2027-01-25")), /before the first day/);
    assert.match(msg(place("2027-08-01", "2027-08-10")), /past the end of 2026-27/);
    assert.match(msg(place("2026-01-26")), /2025-26 is over/);
  });

  it("spots the same entry typed twice", () => {
    const a = { title: "Republic Day", startDate: "2027-01-26", endDate: "2027-01-26" };
    assert.equal(isSameEvent(a, { title: " republic  day", startDate: "2027-01-26", endDate: null }), true);
    assert.equal(isSameEvent(a, { ...a, endDate: "2027-01-27" }), false);
  });

  it("re-checks cover only for days from today on that had no classes", () => {
    const e = { startDate: "2026-12-20", endDate: "2026-12-28", noClasses: true, isActive: true };
    assert.deepEqual(spanToReopen(e, today), { from: today, to: "2026-12-28" });
    assert.equal(spanToReopen({ ...e, endDate: "2026-12-22" }, today), null);
    assert.equal(spanToReopen({ ...e, noClasses: false }, today), null);
    assert.equal(spanToReopen({ ...e, isActive: false }, today), null);
  });

  it("offers the usual holidays of the year, without those already entered", () => {
    const y = { startDate: "2026-08-04", endDate: "2027-08-03" };
    const all = usualHolidays(y, []);
    assert.equal(all.fixed[0].startDate, "2026-08-15");
    assert.equal(all.fixed.find((h) => h.title === "Republic Day")?.startDate, "2027-01-26");
    assert.equal(all.fixed.length, 7);
    assert.ok(all.moving.every((h) => h.startDate === ""));
    const left = usualHolidays(y, [
      { title: "republic day", startDate: "2027-01-26", endDate: "2027-01-26", isHoliday: true },
      { title: "Ambedkar Jayanti", startDate: "2027-04-14", endDate: "2027-04-14", isHoliday: true },
      { title: "Diwali", startDate: "2026-11-08", endDate: "2026-11-08", isHoliday: true },
      // Exams over a holiday don't replace it: staff work on exam days.
      { title: "Exams", startDate: "2027-03-30", endDate: "2027-04-05", isHoliday: false },
    ]);
    assert.equal(left.fixed.length, 5);
    assert.ok(!left.moving.some((h) => h.title === "Diwali"));
  });

  it("lists the months of a year and the look of each kind", () => {
    const m = monthsOf("2026-08-04", "2027-08-03");
    assert.equal(m.length, 13);
    assert.deepEqual([m[0], m[5], m[12]], ["2026-08", "2027-01", "2027-08"]);
    assert.equal(eventTone("exam_window"), "exam");
    assert.equal(eventTone("sports"), "event");
  });
});
