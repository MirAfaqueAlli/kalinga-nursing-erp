import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { batchDisplayName, batchState, batchYearOfStudy, duplicateBatchProblem, isOpenBatch, ordinalYear } from "../batch-rules";

const batches = [
  { batchId: 35, programmeId: 24, startYear: 2026, name: "BSC Nursing 2026-2030", isActive: true },
  { batchId: 36, programmeId: 24, startYear: 2026, name: "BSC Nursing 2026-2030", isActive: false },
  { batchId: 50, programmeId: 44, startYear: 2025, name: "GNM 2025-2028", isActive: false },
];

describe("duplicateBatchProblem", () => {
  it("refuses a second batch for the same programme and start year", () => {
    assert.match(duplicateBatchProblem(batches, { programmeId: 24, startYear: 2026 })!, /already has a batch starting in 2026/);
    assert.match(duplicateBatchProblem(batches, { programmeId: 44, startYear: 2025 })!, /Reopen it instead/);
    assert.equal(duplicateBatchProblem(batches, { programmeId: 24, startYear: 2027 }), null);
    assert.equal(duplicateBatchProblem(batches, { programmeId: 44, startYear: 2026 }), null);
  });
  it("lets a batch keep its own year when edited", () => {
    assert.equal(duplicateBatchProblem(batches.slice(0, 1), { programmeId: 24, startYear: 2026, batchId: 35 }), null);
    assert.ok(duplicateBatchProblem(batches, { programmeId: 24, startYear: 2026, batchId: 35 }));
  });
  it("refuses reopening while another batch for that year is open", () => {
    assert.match(duplicateBatchProblem(batches, { programmeId: 24, startYear: 2026, batchId: 36, reopening: true })!, /already open/);
    assert.equal(duplicateBatchProblem(batches, { programmeId: 44, startYear: 2025, batchId: 50, reopening: true }), null);
  });
});

describe("batchYearOfStudy", () => {
  it("counts the year of the course", () => {
    assert.equal(batchYearOfStudy(2026, 2026, 4), 1);
    assert.equal(batchYearOfStudy(2024, 2026, 4), 3);
    assert.equal(batchYearOfStudy(2027, 2026, 4), "not_started");
    assert.equal(batchYearOfStudy(2022, 2026, 4), "finished");
    assert.equal(batchYearOfStudy(2026, null, 4), null);
  });
});

describe("display", () => {
  it("names years and batches", () => {
    assert.equal(ordinalYear(1), "1st year");
    assert.equal(ordinalYear(2), "2nd year");
    assert.equal(ordinalYear(3), "3rd year");
    assert.equal(ordinalYear(4), "4th year");
    assert.equal(batchDisplayName({ name: "BSC Nursing 2026-2030", startYear: 2026, endYear: 2030 }), "BSC Nursing 2026-2030");
    assert.equal(batchDisplayName({ name: "Batch A", startYear: 2026, endYear: 2030 }), "Batch A (2026–2030)");
  });
});

describe("batchState", () => {
  const year = { startDate: "2026-08-04", endDate: "2027-08-03" };
  const at = (p: Partial<Parameters<typeof batchState>[0]>) =>
    batchState({ isActive: true, startYear: 2024, durationYears: 4, students: 30, year, today: "2026-12-24", ...p });

  it("is current while the course runs, also before it starts and without students", () => {
    assert.equal(at({}), "current");
    assert.equal(at({ startYear: 2023 }), "current");
    assert.equal(at({ startYear: 2027, students: 0 }), "current");
    assert.equal(at({ students: 0 }), "current");
  });
  it("is over while students are left, and passes out by itself with the last one", () => {
    assert.equal(at({ startYear: 2022, students: 12 }), "course_over");
    assert.equal(at({ startYear: 2022, students: 0 }), "passed_out");
    assert.equal(at({ startYear: 2023, durationYears: 3, students: 0 }), "passed_out");
  });
  it("counts the last year as ended even when the next one isn't current yet", () => {
    assert.equal(at({ startYear: 2023, today: "2027-08-03" }), "current");
    assert.equal(at({ startYear: 2023, today: "2027-08-04" }), "course_over");
    assert.equal(at({ startYear: 2023, today: "2027-08-04", students: 0 }), "passed_out");
  });
  it("needs an academic year to say a course is over, and off stays off", () => {
    assert.equal(at({ startYear: 2010, students: 0, year: null }), "current");
    assert.equal(at({ startYear: 2010, isActive: false }), "off");
  });
  it("takes new work only while it has students to come or to finish", () => {
    assert.deepEqual((["current", "course_over", "passed_out", "off"] as const).map(isOpenBatch), [true, true, false, false]);
    assert.equal(isOpenBatch(undefined), false);
  });
});
