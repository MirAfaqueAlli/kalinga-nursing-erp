import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_CLINICAL_MARKS,
  clinicalMark,
  clinicalMarkParts,
  parseClinicalMarksConfig,
  readSplit,
  splitError,
  splitForCourse,
  type PostingMarks,
} from "../clinical-marks-rules";

const split = { evaluation: 60, caseStudies: 40 };
const posting = (p: Partial<PostingMarks> = {}): PostingMarks => ({
  signedOff: true,
  evaluation: { score: 80, max: 100 },
  markedWork: [{ score: 70, max: 100 }],
  openWork: 0,
  ...p,
});
const mark = (postings: PostingMarks[], more: Partial<Parameters<typeof clinicalMark>[0]> = {}) =>
  clinicalMark({ postings, split, maxMarks: 50, roundToWhole: true, ...more });

describe("clinicalMark", () => {
  it("weights evaluations and case studies", () => {
    const m = mark([posting()]);
    assert.equal(m.mark, 38);
    assert.deepEqual(m.missing, []);
    assert.equal(clinicalMarkParts(m, split), "evaluation 80%, case studies 70%");
    assert.equal(mark([posting()], { maxMarks: 100 }).mark, 76);
  });
  it("averages several postings as percentages, whatever they were marked out of", () => {
    const m = mark([
      posting({ evaluation: { score: 45, max: 50 }, markedWork: [{ score: 20, max: 25 }, { score: 60, max: 100 }] }),
      posting({ evaluation: { score: 70, max: 100 }, markedWork: [] }),
    ]);
    assert.equal(m.evaluationPercent, 80);
    assert.equal(m.caseStudyPercent, 70);
    assert.equal(m.mark, 38);
  });
  it("rounds half up, or keeps two decimals", () => {
    const p = [posting({ evaluation: { score: 81, max: 100 }, markedWork: [{ score: 81, max: 100 }] })];
    assert.equal(mark(p).mark, 41);
    assert.equal(mark(p, { roundToWhole: false }).mark, 40.5);
    assert.equal(mark([posting({ evaluation: { score: 100, max: 100 }, markedWork: [{ score: 5, max: 5 }] })]).mark, 50);
  });
  it("gives a real zero only when zero was scored", () => {
    assert.equal(mark([posting({ evaluation: { score: 0, max: 100 }, markedWork: [{ score: 0, max: 10 }] })]).mark, 0);
  });
  it("never counts a missing part as zero", () => {
    assert.deepEqual([mark([]).mark, mark([]).missing], [null, ["No signed-off rotation for this course"]]);
    assert.deepEqual(mark([posting(), posting({ evaluation: null })]).missing, ["A rotation has no evaluation"]);
    assert.deepEqual(mark([posting({ markedWork: [] })]).missing, ["No marked case study"]);
    const open = mark([posting({ openWork: 2 })]);
    assert.deepEqual([open.mark, open.missing], [null, ["2 case studies are not marked yet"]]);
  });
  it("ignores a part that counts for nothing", () => {
    const m = mark([posting({ markedWork: [], openWork: 1 })], { split: { evaluation: 100, caseStudies: 0 } });
    assert.equal(m.mark, 40);
    assert.equal(mark([posting({ evaluation: null })], { split: { evaluation: 0, caseStudies: 100 } }).mark, 35);
  });
  it("leaves out postings that are not signed off and says how many", () => {
    const m = mark([posting(), posting({ signedOff: false, evaluation: { score: 10, max: 100 } })]);
    assert.deepEqual([m.mark, m.notSignedOff], [38, 1]);
  });
});

describe("clinical marks configuration", () => {
  it("needs whole percentages that add up to 100", () => {
    assert.equal(splitError(split), null);
    assert.match(splitError({ evaluation: 60, caseStudies: 30 })!, /add up to 100/);
    assert.match(splitError({ evaluation: 50.5, caseStudies: 49.5 })!, /whole numbers/);
    assert.match(splitError({ evaluation: 120, caseStudies: -20 })!, /0 to 100/);
  });
  it("reads the form boxes", () => {
    assert.deepEqual(readSplit(" ", ""), { split: null });
    assert.deepEqual(readSplit("70", "30"), { split: { evaluation: 70, caseStudies: 30 } });
    assert.ok("error" in readSplit("70", ""));
    assert.ok("error" in readSplit("abc", "30"));
  });
  it("falls back to the default for anything unusable", () => {
    assert.deepEqual(parseClinicalMarksConfig(null), DEFAULT_CLINICAL_MARKS);
    assert.deepEqual(parseClinicalMarksConfig("x"), DEFAULT_CLINICAL_MARKS);
    const cfg = parseClinicalMarksConfig({
      enabled: false,
      split: { evaluation: 90, caseStudies: 90 },
      courses: { "20": { evaluation: 70, caseStudies: 30 }, "21": { evaluation: 1 }, x: split },
    });
    assert.equal(cfg.enabled, false);
    assert.deepEqual(cfg.split, split);
    assert.deepEqual(Object.keys(cfg.courses), ["20"]);
    assert.deepEqual(splitForCourse(cfg, 20), { evaluation: 70, caseStudies: 30 });
    assert.deepEqual(splitForCourse(cfg, 99), split);
  });
});
