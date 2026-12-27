import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { isLockedMasterValue, masterLabelError } from "../master-locks";

describe("master value locks", () => {
  it("locks the values the system's rules depend on", () => {
    assert.equal(isLockedMasterValue("attendance_status", "present"), true);
    assert.equal(isLockedMasterValue("slot_type", "free"), true);
    assert.equal(isLockedMasterValue("staff_type", "teaching"), true);
    assert.equal(isLockedMasterValue("payment_mode", "cash"), true);
  });
  it("leaves other values and lists free to hide", () => {
    assert.equal(isLockedMasterValue("payment_mode", "upi"), false);
    assert.equal(isLockedMasterValue("staff_type", "support"), false);
    assert.equal(isLockedMasterValue("religion", "hindu"), false);
    assert.equal(isLockedMasterValue(null, "present"), false);
  });
});

describe("master label length", () => {
  it("keeps blood group labels short enough to store", () => {
    assert.equal(masterLabelError("blood_group", "AB+"), null);
    assert.match(masterLabelError("blood_group", "A Positive") ?? "", /at most 5/);
    assert.equal(masterLabelError("religion", "A very long religion label"), null);
  });
});
