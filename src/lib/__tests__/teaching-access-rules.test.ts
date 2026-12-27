import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  decideTeachingAccess,
  findEnrollmentsOutsideRoster,
  scopeIncludes,
  staffCoversSlot,
} from "../teaching-access-rules";

describe("decideTeachingAccess", () => {
  it("the 'any offering' permission allows, even without a staff record", () => {
    assert.equal(
      decideTeachingAccess({ hasAnyPermission: true, staffId: null, teachesOffering: false }),
      true,
    );
  });

  it("a user with no staff record and no 'any' permission is refused", () => {
    assert.equal(
      decideTeachingAccess({ hasAnyPermission: false, staffId: null, teachesOffering: true }),
      false,
    );
  });

  it("a teacher of the offering is allowed; any other teacher is refused", () => {
    assert.equal(
      decideTeachingAccess({ hasAnyPermission: false, staffId: 7, teachesOffering: true }),
      true,
    );
    assert.equal(
      decideTeachingAccess({ hasAnyPermission: false, staffId: 7, teachesOffering: false }),
      false,
    );
  });

  it("covering the slot is enough for attendance", () => {
    assert.equal(
      decideTeachingAccess({
        hasAnyPermission: false,
        staffId: 7,
        teachesOffering: false,
        coversSlot: true,
      }),
      true,
    );
  });
});

describe("staffCoversSlot", () => {
  const base = { staffId: 7, slotStaffId: 3, slotOfferingId: 14, offeringId: 14, substitute: null };

  it("the slot's own teacher covers it", () => {
    assert.equal(staffCoversSlot({ ...base, slotStaffId: 7 }), true);
  });

  it("an assigned or accepted substitute covers it", () => {
    for (const status of ["assigned", "accepted"]) {
      assert.equal(staffCoversSlot({ ...base, substitute: { staffId: 7, status } }), true, status);
    }
  });

  it("an open, declined or cancelled substitution does not", () => {
    for (const status of ["open", "declined", "cancelled"]) {
      assert.equal(staffCoversSlot({ ...base, substitute: { staffId: 7, status } }), false, status);
    }
  });

  it("someone else's substitution does not", () => {
    assert.equal(staffCoversSlot({ ...base, substitute: { staffId: 9, status: "accepted" } }), false);
  });

  it("a slot of a different offering never covers", () => {
    assert.equal(staffCoversSlot({ ...base, slotStaffId: 7, slotOfferingId: 15 }), false);
  });
});

describe("scope and roster", () => {
  it("scopeIncludes respects 'all' and the set", () => {
    assert.equal(scopeIncludes({ all: true, staffId: null }, 99), true);
    const mine = { all: false as const, staffId: 7, offeringIds: new Set([14]) };
    assert.equal(scopeIncludes(mine, 14), true);
    assert.equal(scopeIncludes(mine, 15), false);
  });

  it("findEnrollmentsOutsideRoster lists each stranger once", () => {
    assert.deepEqual(findEnrollmentsOutsideRoster([1, 2, 9, 9, 3], new Set([1, 2, 3])), [9]);
    assert.deepEqual(findEnrollmentsOutsideRoster([1, 2], new Set([1, 2, 3])), []);
  });
});
