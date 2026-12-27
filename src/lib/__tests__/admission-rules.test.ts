import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DEFAULT_REQUIRED_DOCS,
  canAdmitFromStatus,
  checkDocumentReadiness,
  isSameApplicant,
  phoneKey,
  resolveRequiredDocs,
  validateStatusChange,
} from "../admission-rules";

describe("status rules", () => {
  it("any application that is not rejected or admitted can be admitted", () => {
    for (const s of ["applied", "shortlisted", "waitlisted", "approved"]) {
      assert.equal(canAdmitFromStatus(s), true, s);
    }
    for (const s of ["rejected", "admitted"]) {
      assert.equal(canAdmitFromStatus(s), false, s);
    }
  });

  it("admitted is final and cannot be set by hand", () => {
    assert.match(validateStatusChange("admitted", "rejected") ?? "", /already been admitted/);
    assert.match(validateStatusChange("shortlisted", "admitted") ?? "", /Invalid/);
    assert.equal(validateStatusChange("applied", "shortlisted"), null);
    assert.equal(validateStatusChange("rejected", "applied"), null);
    assert.equal(validateStatusChange("shortlisted", "approved"), null);
    assert.equal(validateStatusChange("approved", "rejected"), null);
  });
});

describe("required documents", () => {
  it("uses the programme entry, else the default", () => {
    const cfg = { default: ["a"], "24": ["b", ["c", "d"]] };
    assert.deepEqual(resolveRequiredDocs(cfg, 24), ["b", ["c", "d"]]);
    assert.deepEqual(resolveRequiredDocs(cfg, 99), ["a"]);
    assert.deepEqual(resolveRequiredDocs(null, 1), []);
    assert.deepEqual(resolveRequiredDocs({ default: [1, "x", []] }, 1), ["x"]);
  });

  it("is ready only when every requirement is verified and nothing is pending", () => {
    const reqs = resolveRequiredDocs(DEFAULT_REQUIRED_DOCS, 1);
    const ok = checkDocumentReadiness(reqs, [
      { code: "marksheet_10", verified: true },
      { code: "marksheet_12", verified: true },
      { code: "id_proof", verified: true },
    ]);
    assert.equal(ok.ready, true);

    const r = checkDocumentReadiness(reqs, [
      { code: "marksheet_10", verified: true },
      { code: "aadhaar", verified: false },
      { code: "caste_cert", verified: false },
    ]);
    assert.deepEqual(r.missing, [["marksheet_12"]]);
    assert.deepEqual(r.unverifiedRequired, [["aadhaar", "id_proof"]]);
    assert.equal(r.pendingCount, 2);
    assert.equal(r.ready, false);
  });

  it("one verified alternative satisfies a requirement", () => {
    const r = checkDocumentReadiness(
      [["aadhaar", "id_proof"]],
      [
        { code: "aadhaar", verified: true },
        { code: "id_proof", verified: true },
      ],
    );
    assert.equal(r.ready, true);
  });
});

describe("duplicate applicants", () => {
  const a = { name: "Priya  Das", dob: "2007-04-02", phone: "+91 98765 43210" };
  it("matches same name with same dob or phone", () => {
    assert.equal(isSameApplicant(a, { name: "priya das", dob: "2007-04-02", phone: null }), true);
    assert.equal(isSameApplicant(a, { name: "PRIYA DAS", dob: null, phone: "9876543210" }), true);
  });
  it("does not match siblings sharing a phone, or a lone name", () => {
    assert.equal(isSameApplicant(a, { name: "Riya Das", dob: null, phone: "9876543210" }), false);
    assert.equal(isSameApplicant(a, { name: "Priya Das", dob: "2006-01-01", phone: "9000000000" }), false);
  });
  it("phoneKey keeps the last 10 digits", () => {
    assert.equal(phoneKey("+91-98765-43210"), "9876543210");
    assert.equal(phoneKey("12345"), "");
  });
});
