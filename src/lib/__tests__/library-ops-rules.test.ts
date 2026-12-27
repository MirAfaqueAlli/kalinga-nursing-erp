import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  bulkRenewSkipReason,
  classifyVerification,
  copiesToMarkLost,
  damageChargePaise,
  defaultValidTill,
  inVerificationScope,
  membershipState,
  parseAccessionList,
  type VerificationCopy,
} from "../library-ops-rules";

describe("damageChargePaise", () => {
  it("charges nothing, a repair amount, or the replacement price", () => {
    assert.deepEqual(damageChargePaise("none", null, "450", 500), { paise: 0, error: null });
    assert.deepEqual(damageChargePaise("replacement", null, "450.50", 500), { paise: 45050, error: null });
    assert.deepEqual(damageChargePaise("replacement", null, null, 500), { paise: 50000, error: null });
    assert.deepEqual(damageChargePaise("amount", 75, "450", 500), { paise: 7500, error: null });
  });
  it("needs a positive repair amount no larger than the replacement price", () => {
    assert.match(damageChargePaise("amount", null, "450", 500).error ?? "", /repair charge/);
    assert.match(damageChargePaise("amount", 0, "450", 500).error ?? "", /repair charge/);
    assert.match(damageChargePaise("amount", 451, "450", 500).error ?? "", /₹450\.00/);
  });
});

describe("membership", () => {
  it("reports the membership state", () => {
    assert.equal(membershipState(null, "2026-12-22", 30), "no_expiry");
    assert.equal(membershipState("2026-12-21", "2026-12-22", 30), "expired");
    assert.equal(membershipState("2026-12-22", "2026-12-22", 30), "expiring");
    assert.equal(membershipState("2027-01-21", "2026-12-22", 30), "expiring");
    assert.equal(membershipState("2027-01-22", "2026-12-22", 30), "active");
  });
  it("gives new members the academic year end unless the setting says none", () => {
    assert.equal(defaultValidTill("academic_year_end", "2027-05-31", "2026-12-22"), "2027-05-31");
    assert.equal(defaultValidTill(undefined, "2027-05-31", "2026-12-22"), "2027-05-31");
    assert.equal(defaultValidTill("none", "2027-05-31", "2026-12-22"), null);
    assert.equal(defaultValidTill("academic_year_end", null, "2026-12-22"), null);
    assert.equal(defaultValidTill("academic_year_end", "2026-05-31", "2026-12-22"), null, "a year already over gives no date");
  });
  it("skips blocked, departed, never-expiring and already-valid members in a bulk renewal", () => {
    const to = "2027-05-31";
    assert.equal(bulkRenewSkipReason({ status: "blocked", validTill: "2026-01-01", eligible: true }, to), "blocked");
    assert.equal(bulkRenewSkipReason({ status: "active", validTill: "2026-01-01", eligible: false }, to), "left");
    assert.equal(bulkRenewSkipReason({ status: "active", validTill: null, eligible: true }, to), "no_expiry");
    assert.equal(bulkRenewSkipReason({ status: "active", validTill: "2027-05-31", eligible: true }, to), "already_valid");
    assert.equal(bulkRenewSkipReason({ status: "active", validTill: "2026-12-01", eligible: true }, to), null);
  });
});

describe("parseAccessionList", () => {
  it("splits scanner lines, commas and spaces, drops repeats (any case) and reports bad numbers", () => {
    const r = parseAccessionList("LIB-0001\nlib-0001\r\nLIB-0002, LIB-0003  LIB 0004 ?bad\n\n");
    assert.deepEqual(r.numbers, ["LIB-0001", "LIB-0002", "LIB-0003", "LIB", "0004"]);
    assert.deepEqual(r.invalid, ["?bad"]);
  });
});

describe("stock verification", () => {
  const copy = (copyId: number, status: string, categoryId = 1, rackLocation: string | null = "A1"): VerificationCopy => ({
    copyId,
    accessionNo: `C${copyId}`,
    status,
    categoryId,
    rackLocation,
  });

  it("checks category and rack prefix scope", () => {
    assert.equal(inVerificationScope({ categoryId: 1, rackLocation: "A1-3" }, { categoryId: null, rack: null }), true);
    assert.equal(inVerificationScope({ categoryId: 1, rackLocation: "A1-3" }, { categoryId: 2, rack: null }), false);
    assert.equal(inVerificationScope({ categoryId: 1, rackLocation: "a1-3" }, { categoryId: null, rack: "A1" }), true);
    assert.equal(inVerificationScope({ categoryId: 1, rackLocation: null }, { categoryId: null, rack: "A1" }), false);
  });

  it("sorts copies into found, missing, on loan and the oddities", () => {
    const copies = [
      copy(1, "available"),
      copy(2, "available"),
      copy(3, "on_hold"),
      copy(4, "damaged"),
      copy(5, "issued"),
      copy(6, "issued"),
      copy(7, "lost"),
      copy(8, "withdrawn"),
      copy(9, "available", 2, "B1"),
      copy(10, "available", 2, "B1"),
    ];
    const scans = [
      { accessionNo: "C1", copyId: 1 },
      { accessionNo: "C3", copyId: 3 },
      { accessionNo: "C6", copyId: 6 },
      { accessionNo: "C7", copyId: 7 },
      { accessionNo: "C9", copyId: 9 },
      { accessionNo: "NOPE", copyId: null },
    ];
    const r = classifyVerification(copies, scans, { categoryId: 1, rack: null });
    assert.deepEqual(r.found, [1, 3]);
    assert.deepEqual(r.missing, [2, 4]);
    assert.deepEqual(r.onLoan, [5]);
    assert.deepEqual(r.scannedOnLoan, [6]);
    assert.deepEqual(r.scannedWrittenOff, [7]);
    assert.deepEqual(r.outOfScope, [9]);
    assert.deepEqual(r.unknown, ["NOPE"]);
    // Copy 10 is outside the scope and was not scanned: not missing.
    assert.ok(!r.missing.includes(10));
  });

  it("marks only open-shelf and damaged missing copies lost, never a held copy", () => {
    const copies = [copy(1, "available"), copy(2, "on_hold"), copy(3, "damaged")];
    assert.deepEqual(copiesToMarkLost([1, 2, 3], copies), [1, 3]);
  });
});
