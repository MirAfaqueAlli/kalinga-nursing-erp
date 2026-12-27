import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  canOwnerRemoveQualification,
  checkDecision,
  matchesVerification,
  sameRegNo,
  validateCouncilRegNo,
  validateQualificationInput,
  validateRejectionReason,
  verificationsReturnTo,
  verificationStatus,
} from "../staff-qualification-rules";

describe("validateQualificationInput", () => {
  const ok = (degree: string, university = "", yearPassed = "") =>
    validateQualificationInput({ degree, university, yearPassed }, 2026);

  it("accepts a degree with optional university and year, tidying spaces", () => {
    assert.deepEqual(ok("  M.Sc   Nursing ", " KUHS ", "2019"), {
      ok: true,
      value: { degree: "M.Sc Nursing", university: "KUHS", yearPassed: 2019 },
    });
    assert.deepEqual(ok("GNM"), { ok: true, value: { degree: "GNM", university: null, yearPassed: null } });
  });

  it("refuses a missing degree", () => {
    assert.equal(ok(" ").ok, false);
  });

  it("refuses a future, ancient or non-whole year", () => {
    for (const y of ["2027", "1900", "2019.5", "abc"]) assert.equal(ok("B.Sc", "", y).ok, false, y);
    assert.equal(ok("B.Sc", "", "2026").ok, true);
  });
});

describe("ownership and decisions", () => {
  it("owners may remove pending or rejected entries, never verified ones", () => {
    assert.equal(canOwnerRemoveQualification("pending"), true);
    assert.equal(canOwnerRemoveQualification("rejected"), true);
    assert.equal(canOwnerRemoveQualification("verified"), false);
  });

  it("only pending items are decided", () => {
    assert.equal(checkDecision({ status: "pending", ownerUserId: 10, deciderUserId: 1 }), null);
    for (const status of ["verified", "rejected", "approved", "withdrawn"]) {
      assert.match(checkDecision({ status, ownerUserId: 10, deciderUserId: 1 }) ?? "", /already been decided/);
    }
  });

  it("nobody verifies their own record", () => {
    assert.match(
      checkDecision({ status: "pending", ownerUserId: 10, deciderUserId: 10 }) ?? "",
      /cannot verify your own/,
    );
    assert.equal(checkDecision({ status: "pending", ownerUserId: null, deciderUserId: 10 }), null);
  });

  it("a rejection needs a real reason", () => {
    assert.equal(validateRejectionReason("no").ok, false);
    assert.deepEqual(validateRejectionReason("  Certificate is blurred  "), {
      ok: true,
      value: "Certificate is blurred",
    });
  });
});

describe("validateCouncilRegNo", () => {
  it("accepts common formats", () => {
    for (const v of ["KNC/12345", "RN 2019-0042", "TNNMC.88123"]) {
      assert.equal(validateCouncilRegNo(v, null).ok, true, v);
    }
  });

  it("refuses too short, odd characters or the current number", () => {
    assert.equal(validateCouncilRegNo("A1", null).ok, false);
    assert.equal(validateCouncilRegNo("KNC#123", null).ok, false);
    assert.equal(validateCouncilRegNo("-123", null).ok, false);
    assert.match(
      (validateCouncilRegNo("knc/12345", "KNC/12345") as { error: string }).error,
      /already your registration/,
    );
  });
});

describe("the office's list", () => {
  it("gives both kinds one set of statuses, and leaves withdrawn requests out", () => {
    assert.equal(verificationStatus("pending"), "waiting");
    assert.equal(verificationStatus("verified"), "verified");
    assert.equal(verificationStatus("approved"), "verified");
    assert.equal(verificationStatus("rejected"), "rejected");
    assert.equal(verificationStatus("withdrawn"), null);
  });

  it("finds by name, code, degree, council number or university, within a kind", () => {
    const x = {
      kind: "qualification" as const,
      staffName: "Asha Das",
      employeeCode: "EMP-7",
      what: "M.Sc Nursing",
      detail: "Utkal University · 2019",
    };
    for (const q of ["", "asha", "emp-7", "m.sc", "utkal", " 2019 "]) {
      assert.equal(matchesVerification(x, { q, kind: "" }), true, q);
    }
    assert.equal(matchesVerification(x, { q: "gnm", kind: "" }), false);
    assert.equal(matchesVerification(x, { q: "", kind: "qualification" }), true);
    assert.equal(matchesVerification(x, { q: "asha", kind: "council" }), false);
    assert.equal(matchesVerification({ ...x, detail: null }, { q: "utkal", kind: "" }), false);
  });

  it("treats council numbers as the same whatever the case and spacing", () => {
    assert.equal(sameRegNo("ONC/ 123", "onc/123"), true);
    assert.equal(sameRegNo("ONC/123", "ONC/124"), false);
    assert.equal(sameRegNo(null, null), false);
    assert.equal(sameRegNo("", " "), false);
  });

  it("returns only to the list itself", () => {
    assert.equal(verificationsReturnTo("/staff/verifications?status=all&page=2"), "/staff/verifications?status=all&page=2");
    for (const bad of ["https://evil.example", "//evil.example", "/staff/verificationsx", "/staff", null, undefined]) {
      assert.equal(verificationsReturnTo(bad), "/staff/verifications");
    }
  });
});
