import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  computeMouStatus,
  isIsoDate,
  isMouUsableForPostings,
  normaliseNameKey,
  sumActiveCapacity,
  toIsoDatePart,
  validateMouDates,
} from "../clinical-rules";

describe("clinical-rules: MoU dates", () => {
  it("accepts empty or ordered dates and rejects reversed or invalid ones", () => {
    assert.equal(validateMouDates(null, null), null);
    assert.equal(validateMouDates("2026-01-01", null), null);
    assert.equal(validateMouDates("2026-01-01", "2026-01-01"), null);
    assert.equal(validateMouDates("2026-01-01", "2029-12-31"), null);
    assert.match(validateMouDates("2027-01-01", "2026-12-31") ?? "", /on or after/);
    assert.match(validateMouDates("2026-02-30", null) ?? "", /start date/);
    assert.match(validateMouDates(null, "31/12/2026") ?? "", /valid-till/);
  });

  it("validates real calendar dates", () => {
    assert.equal(isIsoDate("2028-02-29"), true);
    assert.equal(isIsoDate("2027-02-29"), false);
    assert.equal(isIsoDate(""), false);
    assert.equal(toIsoDatePart("2026-12-18T00:00:00.000Z"), "2026-12-18");
    assert.equal(toIsoDatePart(null), null);
  });
});

describe("clinical-rules: MoU status", () => {
  const today = "2026-12-18";

  it("reports missing MoU", () => {
    assert.equal(computeMouStatus(null, null, today).status, "no_mou");
  });

  it("classifies expired, expiring, active and not-started", () => {
    const expired = computeMouStatus("2020-01-01", "2026-12-17", today, 60);
    assert.equal(expired.status, "expired");
    assert.equal(expired.daysLeft, -1);

    const expToday = computeMouStatus("2020-01-01", "2026-12-18", today, 60);
    assert.equal(expToday.status, "expiring");
    assert.equal(expToday.label, "Expires today");

    assert.equal(computeMouStatus(null, "2027-02-16", today, 60).status, "expiring");
    assert.equal(computeMouStatus(null, "2027-02-17", today, 60).status, "active");
    assert.equal(computeMouStatus("2027-01-01", "2030-01-01", today, 60).status, "not_started");
  });

  it("only allows postings for active or expiring MoUs", () => {
    assert.equal(isMouUsableForPostings("active"), true);
    assert.equal(isMouUsableForPostings("expiring"), true);
    assert.equal(isMouUsableForPostings("expired"), false);
    assert.equal(isMouUsableForPostings("no_mou"), false);
    assert.equal(isMouUsableForPostings("not_started"), false);
  });
});

describe("clinical-rules: capacity and names", () => {
  it("sums only active area capacity", () => {
    assert.equal(
      sumActiveCapacity([
        { studentCapacity: 10, isActive: 1 },
        { studentCapacity: 8, isActive: 0 },
        { studentCapacity: 6, isActive: 1 },
      ]),
      16,
    );
  });

  it("normalises names for duplicate checks", () => {
    assert.equal(normaliseNameKey("  Labour   Room "), "labour room");
  });
});
