import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { dutyDays, NO_DUTY_DAYS, offForDuty, paperTime, whyStopped, type DutyStudent, type PaperTime } from "../duty-days-rules";

const year = { from: "2026-08-01", to: "2027-07-31" };
const student = (enrollmentId: number, sectionId: number | null, x: Partial<DutyStudent> = {}): DutyStudent => ({
  enrollmentId,
  batchId: 1,
  sectionId,
  ...year,
  ...x,
});
const posting = (enrollmentId: number, from = "2026-12-14", to = "2026-12-31") => ({ enrollmentId, from, to });

describe("days on hospital duty", () => {
  it("need everybody of the batch", () => {
    const some = dutyDays([student(1, null), student(2, null)], [posting(1)]);
    assert.equal(some("2026-12-20", 1, null), false);
    const all = dutyDays([student(1, null), student(2, null)], [posting(1), posting(2, "2026-12-20")]);
    assert.equal(all("2026-12-19", 1, null), false);
    assert.equal(all("2026-12-20", 1, null), true);
    assert.equal(all("2027-01-01", 1, null), false);
    assert.equal(all("2026-12-20", 2, null), false);
  });
  it("can be those of one section", () => {
    const duty = dutyDays([student(1, 10), student(2, 11)], [posting(1)]);
    assert.equal(duty("2026-12-20", 1, 10), true);
    assert.equal(duty("2026-12-20", 1, 11), false);
    assert.equal(duty("2026-12-20", 1, null), false);
  });
  it("don't wait for who joined later or studied in another year", () => {
    const duty = dutyDays(
      [student(1, null), student(2, null, { from: "2026-12-25" }), student(3, null, { from: "2025-08-01", to: "2026-07-31" })],
      [posting(1)],
    );
    assert.equal(duty("2026-12-20", 1, null), true);
    assert.equal(duty("2026-12-26", 1, null), false);
  });
  it("leave an extra class put on that day", () => {
    const duty = dutyDays([student(1, null)], [posting(1)]);
    const slot = { batchId: 1, sectionId: null, validFrom: null, validTo: null };
    assert.equal(offForDuty(duty, "2026-12-20", slot), true);
    assert.equal(offForDuty(duty, "2026-12-20", { ...slot, validFrom: "2026-12-20", validTo: "2026-12-20" }), false);
  });
});

describe("classes at the time of a paper", () => {
  const paper: PaperTime = { batchId: 1, date: "2026-12-28", startTime: "10:00:00", endTime: "13:00", title: "Unit Test 1" };
  const slot = { batchId: 1, sectionId: null, startTime: "12:00:00", endTime: "13:00:00", validFrom: null, validTo: null };
  const why = (x: Partial<typeof slot>, date = "2026-12-28") =>
    whyStopped({ duty: NO_DUTY_DAYS, papers: [paper] }, date, { ...slot, ...x });
  it("are not held, the others of the day are", () => {
    assert.deepEqual(why({}), { title: "Unit Test 1, 10:00–13:00", wholeDay: false });
    assert.equal(why({ startTime: "09:00:00", endTime: "10:00:00" }), null);
    assert.equal(why({ startTime: "13:00:00", endTime: "14:00:00" }), null);
    assert.equal(why({ startTime: "09:30:00", endTime: "10:30:00" })?.wholeDay, false);
  });
  it("only for its batch and day, also for one section", () => {
    assert.equal(why({ batchId: 2 }), null);
    assert.equal(why({}, "2026-12-29"), null);
    assert.notEqual(whyStopped({ duty: NO_DUTY_DAYS, papers: [paper] }, "2026-12-28", { ...slot, sectionId: 7 }), null);
  });
  it("say hospital duty first, which is all day", () => {
    const duty = dutyDays([student(1, null)], [posting(1)]);
    assert.deepEqual(whyStopped({ duty, papers: [paper] }, "2026-12-28", slot), { title: "Hospital duty", wholeDay: true });
  });
  it("need a start time; without a length a paper takes three hours", () => {
    assert.equal(paperTime({ date: "2026-12-28", startTime: null, minutes: 60 }), null);
    assert.equal(paperTime({ date: null, startTime: "10:00", minutes: 60 }), null);
    assert.equal(paperTime({ date: "2026-12-28", startTime: "10:00:00", minutes: 0 })?.endTime, "13:00");
    assert.equal(paperTime({ date: "2026-12-28", startTime: "22:30", minutes: 180 })?.endTime, "23:59");
  });
});
