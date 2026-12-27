import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  averageOf,
  canShowResults,
  countAnswers,
  countByBatch,
  formDetailsError,
  formPhase,
  isFinished,
  overallAverage,
  parseAnswers,
  parseQuestionLines,
  parseTargetKey,
  phaseFilterOf,
  publishError,
  READY_QUESTIONS,
  resultSheet,
  summarizeRatings,
  targetKey,
  targetTypeFor,
} from "../feedback-rules";

describe("feedback-rules", () => {
  it("maps form types to what a response is about", () => {
    assert.equal(targetTypeFor("course"), "offering");
    assert.equal(targetTypeFor("faculty"), "staff");
    assert.equal(targetTypeFor("general"), "none");
  });

  it("works out the phase of a form", () => {
    const t = "2026-12-19";
    assert.equal(formPhase({ status: "draft", opensOn: null, closesOn: null }, t), "draft");
    assert.equal(formPhase({ status: "published", opensOn: "2026-12-20", closesOn: "2026-12-30" }, t), "scheduled");
    assert.equal(formPhase({ status: "published", opensOn: "2026-12-19", closesOn: "2026-12-19" }, t), "open");
    assert.equal(formPhase({ status: "published", opensOn: null, closesOn: "2026-12-18" }, t), "ended");
    assert.equal(formPhase({ status: "closed", opensOn: null, closesOn: "2026-12-30" }, t), "closed");
    assert.equal(isFinished("ended"), true);
    assert.equal(isFinished("open"), false);
  });

  it("checks form details and publishing", () => {
    assert.match(formDetailsError({ title: "abc", opensOn: null, closesOn: null })!, /name/);
    assert.match(formDetailsError({ title: "Course feedback", opensOn: "2026-12-20", closesOn: "2026-12-19" })!, /before it opens/);
    assert.equal(formDetailsError({ title: "Course feedback", opensOn: null, closesOn: "2026-12-30" }), null);
    const base = { activeQuestions: 3, opensOn: null, closesOn: "2026-12-30", today: "2026-12-19" };
    assert.equal(publishError(base), null);
    assert.match(publishError({ ...base, activeQuestions: 0 })!, /at least one question/);
    assert.match(publishError({ ...base, closesOn: null })!, /closing date/);
    assert.match(publishError({ ...base, closesOn: "2026-12-18" })!, /already passed/);
  });

  it("parses one question per line, stripping list markers", () => {
    const r = parseQuestionLines("1. Explains clearly\n\n- Is punctual\n• Encourages questions", 0);
    assert.deepEqual(r, { questions: ["Explains clearly", "Is punctual", "Encourages questions"] });
    assert.match((parseQuestionLines("  \n ", 0) as { error: string }).error, /at least one/);
    assert.match((parseQuestionLines("ok", 0) as { error: string }).error, /5 letters/);
    assert.match((parseQuestionLines("Question one\nQuestion two", 39) as { error: string }).error, /at most 40/);
  });

  it("parses answers", () => {
    const qs = [
      { questionId: 1, answerType: "rating", isRequired: true, questionText: "Clarity" },
      { questionId: 2, answerType: "rating", isRequired: false, questionText: "Pace" },
      { questionId: 3, answerType: "text", isRequired: false, questionText: "Comments" },
    ];
    assert.deepEqual(parseAnswers(qs, { q1: "5", q3: " Good " }), {
      answers: [
        { questionId: 1, rating: 5, comment: null },
        { questionId: 3, rating: null, comment: "Good" },
      ],
    });
    assert.match((parseAnswers(qs, { q2: "3" }) as { error: string }).error, /Clarity/);
    assert.match((parseAnswers(qs, { q1: "6" }) as { error: string }).error, /1 to 5/);
    assert.match((parseAnswers(qs, { q1: "2.5" }) as { error: string }).error, /1 to 5/);
    assert.match((parseAnswers(qs, { q1: "4", q3: "x".repeat(2001) }) as { error: string }).error, /2000/);
    const textOnly = [{ questionId: 9, answerType: "text", isRequired: false, questionText: "Anything else" }];
    assert.match((parseAnswers(textOnly, {}) as { error: string }).error, /at least one/);
  });

  it("summarises ratings", () => {
    assert.deepEqual(summarizeRatings([5, 4, 4, 1, 9]), { count: 4, average: 3.5, distribution: [1, 0, 0, 2, 1] });
    assert.deepEqual(summarizeRatings([]), { count: 0, average: null, distribution: [0, 0, 0, 0, 0] });
    assert.equal(summarizeRatings([5, 4, 4]).average, 4.33);
  });

  it("hides results below the minimum ", () => {
    assert.equal(canShowResults(2, 3), false);
    assert.equal(canShowResults(3, 3), true);
    assert.equal(canShowResults(1, 0), true);
  });

  it("round-trips target keys", () => {
    assert.equal(targetKey("staff", 3), "staff-3");
    assert.equal(targetKey("none", 0), "none");
    assert.deepEqual(parseTargetKey("offering-14"), { type: "offering", id: 14 });
    assert.deepEqual(parseTargetKey("none"), { type: "none", id: 0 });
    assert.equal(parseTargetKey("user-1"), null);
    assert.equal(parseTargetKey(null), null);
  });

  it("never cuts a number that belongs to the question", () => {
    const r = parseQuestionLines("2 hours a day is enough\n1st year teaching is good\n12) Labs are clean\n1.5 hours of lab is enough\n3.Is punctual", 0);
    assert.deepEqual(r, { questions: ["2 hours a day is enough", "1st year teaching is good", "Labs are clean", "1.5 hours of lab is enough", "Is punctual"] });
  });

  it("shows a form that ran out and one closed by hand as closed", () => {
    assert.equal(phaseFilterOf("ended"), "closed");
    assert.equal(phaseFilterOf("open"), "open");
  });

  it("has ready questions that are allowed", () => {
    for (const list of Object.values(READY_QUESTIONS)) {
      const r = parseQuestionLines(list.map((q) => q.text).join("\n"), 0);
      assert.deepEqual(r, { questions: list.map((q) => q.text) });
    }
  });

  it("counts students and answers", () => {
    const people = [
      { userId: 1, batchName: "B", targets: ["staff-1", "staff-2"] },
      { userId: 2, batchName: "A", targets: ["staff-1"] },
      { userId: 3, batchName: "B", targets: ["staff-1", "staff-2"] },
      { userId: 4, batchName: "B", targets: [] },
    ];
    const done = new Map([
      [1, new Set(["staff-1", "staff-2"])],
      [3, new Set(["staff-2", "staff-9"])],
    ]);
    assert.deepEqual(countAnswers(people, done), { students: 3, finished: 1, started: 1, asked: 5, answered: 3 });
    assert.deepEqual(
      countByBatch(people, done).map((b) => [b.batchName, b.students, b.finished]),
      [["A", 1, 0], ["B", 2, 1]],
    );
  });

  it("leaves a teacher with too few answers out of every figure and of the Excel sheet", () => {
    const q = (stars: number[], comment: string) => [
      { questionId: 1, questionText: "Clear", answerType: "rating", rating: summarizeRatings(stars), comments: [] },
      { questionId: 2, questionText: "Anything", answerType: "text", rating: null, comments: [{ text: comment, name: null }] },
    ];
    const seen = { key: "staff-1", label: "Asha", detail: "Anatomy", asked: 4, answered: 3, shown: true, average: 4, questions: q([5, 4, 3], "Good") };
    const hidden = { key: "staff-2", label: "Bina", detail: null, asked: 4, answered: 1, shown: false, average: 1, questions: q([1], "Very bad") };
    assert.equal(averageOf(seen.questions), 4);
    assert.equal(overallAverage([seen, hidden]), 4);
    assert.equal(overallAverage([hidden]), null);
    const questions = [{ questionId: 1, questionText: "Clear", answerType: "rating" }, { questionId: 2, questionText: "Anything", answerType: "text" }];
    const sheet = resultSheet({ college: "College", title: "Teachers", about: "faculty", audience: "All students", blocks: [seen, { ...hidden, average: null, questions: [] }], questions });
    assert.deepEqual(sheet.rows[4], ["Asha", "Anatomy", 4, 3, 4, 4]);
    assert.deepEqual(sheet.rows[5], ["Bina", null, 4, 1, "Too few answers to show"]);
    assert.doesNotMatch(JSON.stringify(sheet.rows), /Very bad/);
  });
});
