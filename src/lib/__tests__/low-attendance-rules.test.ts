import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { evaluateEnrollmentEligibility } from "../attendance-rules";
import {
  byLowest,
  isOverallLow,
  judgedSubject,
  pctText,
  readShow,
  showLabels,
  studentStanding,
  subjectText,
  warnedLately,
  warningAddresses,
} from "../low-attendance-rules";

const min = { theory: 80, practical: 80 };
const s = (title: string, theory: number | null, practical: number | null = null) => ({ title, theory, practical });

describe("how a student stands", () => {
  it("lists only the low subjects, weakest first", () => {
    const r = studentStanding([s("Anatomy", 95), s("Sociology", 60), s("Nursing", 85, 70)], min, 5);
    assert.equal(r.level, "low");
    assert.deepEqual(r.subjects.map(subjectText), ["Sociology 60%", "Nursing, practical 70%"]);
  });
  it("close is from the minimum up to the margin, not including it", () => {
    assert.equal(studentStanding([s("A", 80)], min, 5).level, "close");
    assert.equal(studentStanding([s("A", 84.99), s("B", 99)], min, 5).level, "close");
    const ok = studentStanding([s("A", 85), s("B", 99)], min, 5);
    assert.equal(ok.level, "ok");
    assert.deepEqual(ok.subjects.map((x) => x.title), ["A"]);
  });
  it("a low subject counts more than a close one", () => {
    assert.deepEqual(studentStanding([s("A", 82), s("B", 79.99)], min, 5).subjects.map((x) => x.title), ["B"]);
  });
  it("measures each part against its own minimum", () => {
    const r = studentStanding([s("A", 76, 85)], { theory: 75, practical: 90 }, 5);
    assert.equal(r.level, "low");
    assert.equal(subjectText(r.subjects[0]), "A, practical 85%");
  });
  it("no class yet", () => {
    assert.deepEqual(studentStanding([s("A", null)], min, 5), { level: "none", subjects: [] });
  });
  it("is not judged before enough classes", () => {
    const of = (theory: number, practical: number) =>
      judgedSubject({ title: "A", theory: { classesHeld: theory, percentage: 60 }, practical: { classesHeld: practical, percentage: 0 } }, 5);
    assert.deepEqual(of(4, 1), { title: "A", theory: null, practical: null });
    assert.deepEqual(of(5, 4), { title: "A", theory: 60, practical: null });
    assert.equal(studentStanding([of(4, 1)], min, 5).level, "none");
    assert.equal(studentStanding([of(5, 1)], min, 5).level, "low");
  });
  it("agrees with exam eligibility", () => {
    for (let t = 70; t <= 90; t += 0.5) {
      for (const p of [null, 60, 79.99, 80, 95]) {
        const { eligible } = evaluateEnrollmentEligibility({
          theoryPercentage: t,
          practicalPercentage: p,
          minTheoryPct: 80,
          minPracticalPct: 80,
          offerings: [
            {
              offeringId: 1,
              courseCode: "A",
              courseTitle: "A",
              theoryHoursHeld: 10,
              theoryPercentage: t,
              practicalHoursHeld: p === null ? 0 : 10,
              practicalPercentage: p,
              overallPercentage: t,
            },
          ],
        });
        assert.equal(studentStanding([s("A", t, p)], min, 5).level === "low", !eligible, `${t} ${p}`);
      }
    }
  });
});

describe("percentages in words", () => {
  it("never rounds up to the minimum", () => {
    assert.equal(pctText(79.96), "79.9%");
    assert.equal(pctText(80), "80%");
    assert.equal(pctText(56.9), "56.9%");
    assert.equal(pctText(66.67), "66.6%");
    assert.equal(pctText(null), "–");
  });
  it("the overall number is low only when it is below what was asked", () => {
    assert.equal(isOverallLow({ overall: 90, theory: 95, practical: 70 }, min), false);
    assert.equal(isOverallLow({ overall: 79, theory: 79, practical: null }, min), true);
    assert.equal(isOverallLow({ overall: 78, theory: 78, practical: null }, { theory: 75, practical: 80 }), false);
    assert.equal(isOverallLow({ overall: null, theory: null, practical: null }, min), false);
  });
  it("lowest first, no class last", () => {
    const list = [
      { overall: null, name: "D" },
      { overall: 90, name: "C" },
      { overall: 50, name: "B" },
      { overall: 50, name: "A" },
    ];
    assert.deepEqual([...list].sort(byLowest).map((x) => x.name), ["A", "B", "C", "D"]);
  });
});

describe("the two choices", () => {
  it("reads the choice, below the minimum when unknown", () => {
    assert.deepEqual([readShow("close"), readShow("x"), readShow(undefined)], ["close", "low", "low"]);
  });
  it("names them with the numbers when there is one minimum", () => {
    assert.deepEqual(showLabels(min, 5), { low: "Below 80%", close: "Close to 80% (80–85%)" });
    assert.equal(showLabels({ theory: 75, practical: 80 }, 5).low, "Below the minimum");
  });
});

describe("warnings", () => {
  it("left out for so many days", () => {
    assert.equal(warnedLately("2026-12-24", "2026-12-24", 7), true);
    assert.equal(warnedLately("2026-12-18", "2026-12-24", 7), true);
    assert.equal(warnedLately("2026-12-17", "2026-12-24", 7), false);
    assert.equal(warnedLately(null, "2026-12-24", 7), false);
    assert.equal(warnedLately("2026-12-24", "2026-12-24", 0), false);
  });
  it("one email when parent and student share an address", () => {
    assert.deepEqual(warningAddresses({ studentEmail: "a@x.in", parentEmail: "A@x.in " }, true), { student: "a@x.in", parent: null });
    assert.deepEqual(warningAddresses({ studentEmail: null, parentEmail: "p@x.in" }, true), { student: null, parent: "p@x.in" });
    assert.deepEqual(warningAddresses({ studentEmail: " ", parentEmail: "p@x.in" }, false), { student: null, parent: null });
  });
});
