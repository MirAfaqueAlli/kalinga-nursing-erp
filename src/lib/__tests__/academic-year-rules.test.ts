import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  defaultEndDate,
  formatDdMmYyyy,
  planLeaveRuleCopy,
  previousYear,
  sortYears,
  suggestLabel,
  suggestNextYear,
  switchWarnings,
  type YearFacts,
  yearDetailsProblem,
  yearPhase,
  yearReadiness,
  type YearSpan,
} from "../academic-year-rules";

const y2026: YearSpan = { ayId: 1, label: "2026-27", startDate: "2026-08-04", endDate: "2027-08-03", isCurrent: true };
const y2027: YearSpan = { ayId: 2, label: "2027-28", startDate: "2027-08-04", endDate: "2028-08-03", isCurrent: false };
const y2025: YearSpan = { ayId: 3, label: "2025-26", startDate: "2025-08-04", endDate: "2026-08-03", isCurrent: false };

describe("labels and dates", () => {
  it("suggests labels and end dates", () => {
    assert.equal(suggestLabel("2027-08-01", "2028-07-31"), "2027-28");
    assert.equal(suggestLabel("2027-01-01", "2027-12-31"), "2027");
    assert.equal(defaultEndDate("2027-08-04"), "2028-08-03");
    assert.equal(defaultEndDate("2028-02-29"), "2029-02-28");
    assert.equal(defaultEndDate("2027-01-01"), "2027-12-31");
  });

  it("suggests the year after the latest one", () => {
    assert.deepEqual(suggestNextYear([y2026, y2025]), { startDate: "2027-08-04", endDate: "2028-08-03", label: "2027-28" });
    assert.equal(suggestNextYear([]), null);
  });

  it("checks dates and names", () => {
    assert.equal(yearDetailsProblem({ label: "", startDate: "2027-08-04", endDate: "2028-08-03" }), null);
    assert.equal(yearDetailsProblem({ label: "2027-2028", startDate: "2027-08-04", endDate: "2028-08-03" }), null);
    assert.match(yearDetailsProblem({ label: "2030-31", startDate: "2027-08-04", endDate: "2028-08-03" })!, /should be 2027-28/);
    assert.match(yearDetailsProblem({ label: "", startDate: "", endDate: "2028-08-03" })!, /both/);
    assert.match(yearDetailsProblem({ label: "", startDate: "2027-08-04", endDate: "2027-08-01" })!, /after/);
    assert.match(yearDetailsProblem({ label: "", startDate: "2027-08-04", endDate: "2028-08-04" })!, /longer than one year/);
    assert.match(yearDetailsProblem({ label: "", startDate: "2027-08-04", endDate: "2028-01-31" })!, /about a year/);
  });

  it("formats dates", () => {
    assert.equal(formatDdMmYyyy("2027-08-04"), "04/08/2027");
    assert.equal(formatDdMmYyyy(null), "—");
  });
});

describe("year order", () => {
  it("sorts newest first and finds the year before", () => {
    assert.deepEqual(sortYears([y2025, y2027, y2026]).map((y) => y.ayId), [2, 1, 3]);
    assert.equal(previousYear([y2025, y2026, y2027], 2)?.ayId, 1);
    assert.equal(previousYear([y2025, y2026, y2027], 3), null);
  });
  it("tells current, upcoming and past apart", () => {
    assert.equal(yearPhase(y2026, y2026), "current");
    assert.equal(yearPhase(y2027, y2026), "upcoming");
    assert.equal(yearPhase(y2025, y2026), "past");
  });
});

const emptyFacts: YearFacts = {
  ayId: 2,
  students: 0,
  classOfferings: 0,
  staffLeaveRules: 0,
  studentLeaveRules: 0,
  holidays: 0,
  programmesWithoutFees: ["GNM"],
  programmesWithoutNewBatch: ["GNM"],
  batchesToPromote: [{ batchId: 35, name: "BSC Nursing 2026-2030", students: 40 }],
  previousYear: { ayId: 1, label: "2026-27" },
};

const readyFacts: YearFacts = {
  ...emptyFacts,
  students: 40,
  classOfferings: 12,
  staffLeaveRules: 20,
  studentLeaveRules: 29,
  holidays: 15,
  programmesWithoutFees: [],
  programmesWithoutNewBatch: [],
  batchesToPromote: [],
};

describe("yearReadiness", () => {
  it("lists what a new year still needs", () => {
    const items = yearReadiness(y2027, emptyFacts);
    assert.ok(items.every((i) => i.status !== "done"));
    const promo = items.find((i) => i.id === "promotions")!;
    assert.match(promo.detail, /BSC Nursing 2026-2030 \(40\)/);
    assert.equal(promo.href, "/students/promotions?batchId=35&fromAyId=1");
    assert.equal(items.find((i) => i.id === "intake")!.status, "warn");
  });
  it("is all done when the year is set up", () => {
    assert.ok(yearReadiness(y2027, readyFacts).every((i) => i.status === "done"));
  });
});

describe("switchWarnings", () => {
  it("warns about everything missing", () => {
    const w = switchWarnings({ target: y2027, current: y2026, today: "2027-06-01", facts: emptyFacts });
    assert.match(w[0], /has not started yet \(it starts on 04\/08\/2027\)/);
    assert.ok(w.some((x) => /40 students in BSC Nursing 2026-2030 are still in 2026-27/.test(x)));
    assert.ok(w.some((x) => /Leave rules/.test(x)));
    assert.ok(w.some((x) => /GNM/.test(x)));
    assert.ok(w.some((x) => /timetable and attendance/.test(x)));
  });
  it("is quiet when ready and in season", () => {
    assert.deepEqual(switchWarnings({ target: y2027, current: y2026, today: "2027-08-10", facts: readyFacts }), []);
  });
  it("warns when going back to an earlier year", () => {
    const w = switchWarnings({ target: { ...y2025 }, current: y2026, today: "2026-12-22", facts: readyFacts });
    assert.match(w[0], /earlier than 2026-27/);
    assert.ok(w.some((x) => /already ended/.test(x)));
  });
});

describe("planLeaveRuleCopy", () => {
  const staffRule = { id: 1, leaveTypeId: 1, designationId: 6, programmeId: null, yearNo: null };
  const studentRule = { id: 2, leaveTypeId: 2, designationId: null, programmeId: 24, yearNo: 1 };
  const odd = { id: 3, leaveTypeId: 3, designationId: null, programmeId: 24, yearNo: null };

  it("copies only missing rules of the allowed kinds", () => {
    const res = planLeaveRuleCopy([staffRule, studentRule, odd], [], { staff: true, student: true });
    assert.deepEqual(res.copy.map((r) => r.id), [1, 2]);
    const onlyStaff = planLeaveRuleCopy([staffRule, studentRule], [], { staff: true, student: false });
    assert.deepEqual(onlyStaff.copy.map((r) => r.id), [1]);
  });
  it("skips rules the year already has", () => {
    const res = planLeaveRuleCopy([staffRule, studentRule], [{ leaveTypeId: 1, designationId: 6, programmeId: null, yearNo: null }], {
      staff: true,
      student: true,
    });
    assert.deepEqual(res.copy.map((r) => r.id), [2]);
    assert.equal(res.alreadyThere, 1);
  });
});
