import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canStudentCancel,
  completeProgramError,
  eligibilityError,
  outcomeError,
  programDetailsError,
  publishError,
  registerDecision,
  seatsError,
  shouldReverseFee,
} from "@/lib/training-rules";
import {
  completeError,
  discontinueError,
  extendError,
  hoursProgress,
  internshipDetailsError,
  internshipPhase,
  internshipYearError,
} from "@/lib/internship-rules";

const TODAY = "2026-12-20";
const details = {
  title: "Basic Life Support",
  startDate: "2027-01-10",
  endDate: "2027-01-11",
  totalHours: 16,
  seats: 2,
  fee: 1500,
  registrationCloses: "2027-01-05",
  minYearNo: null,
};

describe("programme details", () => {
  it("accepts a sensible programme", () => {
    assert.equal(programDetailsError(details, TODAY, true), null);
  });
  it("checks title, dates, registration close, seats, fee and year", () => {
    assert.match(String(programDetailsError({ ...details, title: "BL" }, TODAY, true)), /title/);
    assert.match(String(programDetailsError({ ...details, endDate: "2027-01-09" }, TODAY, true)), /ends before/);
    assert.match(String(programDetailsError({ ...details, startDate: "2026-12-01", endDate: "2026-12-02", registrationCloses: null }, TODAY, true)), /past/);
    assert.equal(programDetailsError({ ...details, startDate: "2026-12-01", endDate: "2026-12-02", registrationCloses: null }, TODAY, false), null);
    assert.match(String(programDetailsError({ ...details, registrationCloses: "2027-01-12" }, TODAY, true)), /on or before the start/);
    assert.match(String(programDetailsError({ ...details, seats: 2.5 }, TODAY, true)), /whole number/);
    assert.match(String(programDetailsError({ ...details, fee: -1 }, TODAY, true)), /fee/);
    assert.match(String(programDetailsError({ ...details, fee: 10.555 }, TODAY, true)), /two decimal/);
    assert.match(String(programDetailsError({ ...details, minYearNo: 9 }, TODAY, true)), /minimum year/);
  });
  it("publishes only drafts whose registration is still open", () => {
    assert.equal(publishError({ status: "draft", startDate: "2027-01-10", registrationCloses: null }, TODAY), null);
    assert.match(String(publishError({ status: "open", startDate: "2027-01-10", registrationCloses: null }, TODAY)), /draft/);
    assert.match(String(publishError({ status: "draft", startDate: "2027-01-10", registrationCloses: "2026-12-19" }, TODAY)), /already be closed/);
  });
  it("keeps seats at or above those taken", () => {
    assert.equal(seatsError(0, 5), null);
    assert.equal(seatsError(5, 5), null);
    assert.match(String(seatsError(4, 5)), /5 seats/);
  });
});

describe("registration", () => {
  const program = { status: "open", startDate: "2027-01-10", registrationCloses: "2027-01-05", seats: 2 };
  it("gives a seat while there is one, then the waiting list", () => {
    assert.deepEqual(registerDecision({ program, seatsTaken: 1, existingStatus: null, todayIso: TODAY }), { ok: true, outcome: "registered" });
    assert.deepEqual(registerDecision({ program, seatsTaken: 2, existingStatus: null, todayIso: TODAY }), { ok: true, outcome: "waitlisted" });
    assert.deepEqual(registerDecision({ program: { ...program, seats: 0 }, seatsTaken: 99, existingStatus: null, todayIso: TODAY }), { ok: true, outcome: "registered" });
    assert.deepEqual(registerDecision({ program, seatsTaken: 0, existingStatus: "cancelled", todayIso: TODAY }), { ok: true, outcome: "registered" });
  });
  it("refuses duplicates, closed registration and removed students", () => {
    for (const s of ["registered", "waitlisted", "completed", "not_completed", "withdrawn"]) {
      assert.equal(registerDecision({ program, seatsTaken: 0, existingStatus: s, todayIso: TODAY }).ok, false, s);
    }
    assert.equal(registerDecision({ program: { ...program, status: "closed" }, seatsTaken: 0, existingStatus: null, todayIso: TODAY }).ok, false);
    assert.equal(registerDecision({ program, seatsTaken: 0, existingStatus: null, todayIso: "2027-01-06" }).ok, false);
    assert.equal(registerDecision({ program: { ...program, registrationCloses: null }, seatsTaken: 0, existingStatus: null, todayIso: "2027-01-10" }).ok, true);
  });
  it("checks programme and year eligibility", () => {
    assert.equal(eligibilityError({ programmeId: null, minYearNo: null }, { programmeId: 24, yearNo: 1 }), null);
    assert.match(String(eligibilityError({ programmeId: 44, minYearNo: null, programmeName: "GNM" }, { programmeId: 24, yearNo: 1 })), /only for GNM/);
    assert.match(String(eligibilityError({ programmeId: null, minYearNo: 3 }, { programmeId: 24, yearNo: 2 })), /year 3 or later/);
  });
  it("lets students cancel only before the start", () => {
    assert.equal(canStudentCancel("registered", "2027-01-10", "2027-01-09"), true);
    assert.equal(canStudentCancel("waitlisted", "2027-01-10", "2027-01-09"), true);
    assert.equal(canStudentCancel("registered", "2027-01-10", "2027-01-10"), false);
    assert.equal(canStudentCancel("completed", "2027-01-10", TODAY), false);
  });
  it("reverses fees before the start (when allowed) and always for a cancelled programme", () => {
    const base = { feeCharged: true, programCancelled: false, startDate: "2027-01-10", todayIso: TODAY, reverseOnCancelSetting: true };
    assert.equal(shouldReverseFee(base), true);
    assert.equal(shouldReverseFee({ ...base, reverseOnCancelSetting: false }), false);
    assert.equal(shouldReverseFee({ ...base, todayIso: "2027-01-10" }), false);
    assert.equal(shouldReverseFee({ ...base, todayIso: "2027-01-10", programCancelled: true }), true);
    assert.equal(shouldReverseFee({ ...base, feeCharged: false, programCancelled: true }), false);
  });
});

describe("outcomes and completion", () => {
  it("records outcomes from the start date for registered students", () => {
    const base = { programStatus: "closed", startDate: "2026-12-20", registrationStatus: "registered", outcome: "completed", todayIso: TODAY };
    assert.equal(outcomeError(base), null);
    assert.match(String(outcomeError({ ...base, todayIso: "2026-12-19" })), /started/);
    assert.match(String(outcomeError({ ...base, registrationStatus: "waitlisted" })), /registered/);
    assert.match(String(outcomeError({ ...base, programStatus: "cancelled" })), /not running/);
    assert.match(String(outcomeError({ ...base, outcome: "passed" })), /Choose/);
  });
  it("completes a programme after it ends with every outcome recorded", () => {
    assert.equal(completeProgramError({ status: "closed", endDate: "2026-12-20" }, 0, TODAY), null);
    assert.match(String(completeProgramError({ status: "closed", endDate: "2026-12-21" }, 0, TODAY)), /not ended/);
    assert.match(String(completeProgramError({ status: "closed", endDate: "2026-12-20" }, 2, TODAY)), /2 registered students/);
    assert.match(String(completeProgramError({ status: "draft", endDate: "2026-12-20" }, 0, TODAY)), /running/);
  });
});

describe("internship", () => {
  it("phases follow status and dates", () => {
    const i = { status: "active", startDate: "2026-12-01", endDate: "2027-05-31" };
    assert.equal(internshipPhase(i, "2026-11-30"), "upcoming");
    assert.equal(internshipPhase(i, TODAY), "ongoing");
    assert.equal(internshipPhase(i, "2027-06-01"), "overdue");
    assert.equal(internshipPhase({ ...i, status: "completed" }, TODAY), "completed");
  });
  it("validates details", () => {
    assert.equal(internshipDetailsError({ startDate: "2026-12-01", endDate: "2027-05-31", hoursRequired: 1150 }), null);
    assert.match(String(internshipDetailsError({ startDate: "2026-12-01", endDate: "2026-12-01", hoursRequired: 1150 })), /after it starts/);
    assert.match(String(internshipDetailsError({ startDate: "2026-01-01", endDate: "2028-06-01", hoursRequired: 1150 })), /two years/);
    assert.match(String(internshipDetailsError({ startDate: "2026-12-01", endDate: "2027-05-31", hoursRequired: 0 })), /Required hours/);
  });
  it("tracks hours and gates completion on them", () => {
    assert.deepEqual(hoursProgress(575, 1150), { done: 575, required: 1150, percent: 50, remaining: 575 });
    assert.equal(hoursProgress(1200, 1150).percent, 100);
    const base = { status: "active", startDate: "2026-12-01", hoursDone: 1150, hoursRequired: 1150, performanceCode: "good", todayIso: TODAY };
    assert.equal(completeError(base), null);
    assert.match(String(completeError({ ...base, hoursDone: 1100 })), /50 duty hours/);
    assert.match(String(completeError({ ...base, performanceCode: null })), /performance/);
    assert.match(String(completeError({ ...base, status: "completed" })), /in progress/);
    assert.match(String(completeError({ ...base, todayIso: "2026-11-30" })), /not started/);
  });
  it("extends and discontinues with reasons", () => {
    assert.equal(extendError({ status: "active", endDate: "2027-05-31", newEndDate: "2027-06-30", reason: "Medical leave of 3 weeks" }), null);
    assert.match(String(extendError({ status: "active", endDate: "2027-05-31", newEndDate: "2027-05-31", reason: "Medical leave of 3 weeks" })), /after the current/);
    assert.match(String(extendError({ status: "active", endDate: "2027-05-31", newEndDate: "2027-06-30", reason: "leave" })), /reason/);
    assert.match(String(discontinueError({ status: "completed", reason: "Left the college" })), /in progress/);
    assert.equal(discontinueError({ status: "active", reason: "Left the college for family reasons" }), null);
  });
  it("matches the internship course to the enrollment's programme and year", () => {
    const course = { programmeId: 24, yearNo: 4, code: "BSN404" };
    assert.equal(internshipYearError(course, { programmeId: 24, yearNo: 4 }), null);
    assert.match(String(internshipYearError(course, { programmeId: 24, yearNo: 1 })), /year 4 course/);
    assert.match(String(internshipYearError(course, { programmeId: 44, yearNo: 4 })), /not part/);
  });
});
