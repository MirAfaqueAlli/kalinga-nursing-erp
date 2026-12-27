import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { getDocbookSections, registerDocbookSection } from "../docbook-registry";
import {
  computeEducationPercentage,
  decryptSensitiveValue,
  encryptSensitiveValue,
  formatAdmissionNumber,
  formatRollNumber,
  programmeShortCode,
  maskSensitiveNumber,
} from "../student-utils";

describe("student sensitive document masking and encryption", () => {
  it("masks 12-digit Aadhaar numbers as XXXX-XXXX-last4", () => {
    assert.equal(maskSensitiveNumber("1234 5678 9012"), "XXXX-XXXX-9012");
    assert.equal(maskSensitiveNumber("123456789012"), "XXXX-XXXX-9012");
    assert.equal(maskSensitiveNumber("AB1234567"), "XXXXX4567");
    assert.equal(maskSensitiveNumber("123"), "XXX");
    assert.equal(maskSensitiveNumber("   "), null);
  });

  it("encrypts and decrypts Aadhaar numbers round-trip with AES-256-GCM", () => {
    const secret = "unit-test-secret-key-minimum-32-chars!!";
    const encrypted = encryptSensitiveValue("123456789012", secret);
    assert.ok(encrypted.startsWith("enc:v1:"));
    assert.ok(!encrypted.includes("123456789012"));

    assert.equal(decryptSensitiveValue(encrypted, secret), "123456789012");
    // Wrong secret must fail GCM authentication cleanly and return null
    assert.equal(decryptSensitiveValue(encrypted, "wrong-secret-key"), null);
    // Legacy plaintext/masked fallback remains readable cleanly
    assert.equal(decryptSensitiveValue("XXXX-XXXX-9012", secret), "XXXX-XXXX-9012");
  });
});

describe("admission and roll number pattern formatters", () => {
  it("formats admission number placeholders cleanly", () => {
    assert.equal(
      formatAdmissionNumber("NC-{YEAR}-{SEQ4}", { year: 2026, seq: 7 }),
      "NC-2026-0007",
    );
    assert.equal(
      formatAdmissionNumber("{PROG}/{YY}/{SEQ3}", {
        year: 2026,
        seq: 12,
        programmeName: "B.Sc Nursing",
      }),
      "BSC/26/012",
    );
  });

  it("formats roll numbers and collapses empty section tokens", () => {
    assert.equal(
      formatRollNumber("{YEAR}-{SEC}-{SEQ3}", {
        batchStartYear: 2026,
        sectionName: "A",
        seq: 5,
      }),
      "2026-A-005",
    );
    assert.equal(
      formatRollNumber("{YEAR}-{SEC}-{SEQ3}", {
        batchStartYear: 2026,
        sectionName: null,
        seq: 5,
      }),
      "2026-005",
    );
  });
});

describe("previous education percentage computation", () => {
  it("calculates percentage from obtained and total marks or validates explicit percentage", () => {
    assert.equal(computeEducationPercentage(435, 500, null), 87);
    assert.equal(computeEducationPercentage(451, 600, null), 75.17);
    assert.equal(computeEducationPercentage(null, null, 82.5), 82.5);
    assert.equal(computeEducationPercentage(null, null, null), null);
    assert.throws(() => computeEducationPercentage(520, 500, null));
    assert.throws(() => computeEducationPercentage(null, null, 105));
  });
});

describe("docbook section registry", () => {
  it("returns sections sorted by order and exposes C5/C6 parts 1-4 as ready", () => {
    const all = getDocbookSections();
    assert.ok(all.length >= 7);
    assert.deepEqual(
      all.slice(0, 4).map((s) => ({ order: s.order, isReady: s.isReady })),
      [
        { order: 1, isReady: true },
        { order: 2, isReady: true },
        { order: 3, isReady: true },
        { order: 4, isReady: true },
      ],
    );

    registerDocbookSection({
      key: "subject_hours",
      order: 5,
      title: "Hours per Subject per Year",
      description: "Test override",
      ownerChunk: "C9",
      isReady: true,
    });
    assert.equal(
      getDocbookSections({ readyOnly: true }).some((s) => s.key === "subject_hours"),
      true,
    );
    // Restore C9 default state
    registerDocbookSection({
      key: "subject_hours",
      order: 5,
      title: "Hours per Subject per Year",
      description: "Recommended vs completed instruction hours per subject and hour component.",
      ownerChunk: "C9",
      isReady: false,
    });
  });
});

describe("programmeShortCode", () => {
  it("gives short, readable programme codes for numbers", () => {
    assert.equal(programmeShortCode("BSC Nursing"), "BSC");
    assert.equal(programmeShortCode("B.Sc Nursing"), "BSC");
    assert.equal(programmeShortCode("GNM"), "GNM");
    assert.equal(programmeShortCode("Post Basic B.Sc Nursing"), "PBBSC");
    assert.equal(programmeShortCode("M.Sc Nursing"), "MSC");
    assert.equal(programmeShortCode(""), "");
  });
  it("puts the programme in roll numbers, with or without a section", () => {
    assert.equal(
      formatRollNumber("{PROG}-{YEAR}-{SEC}-{SEQ3}", { batchStartYear: 2026, sectionName: null, programmeName: "BSC Nursing", seq: 1 }),
      "BSC-2026-001",
    );
    assert.equal(
      formatRollNumber("{PROG}-{YEAR}-{SEC}-{SEQ3}", { batchStartYear: 2026, sectionName: "A", programmeName: "GNM", seq: 12 }),
      "GNM-2026-A-012",
    );
  });
});
