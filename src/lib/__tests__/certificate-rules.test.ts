import assert from "node:assert/strict";
import { test } from "node:test";

import { SEED_MESSAGE_TEMPLATES } from "../c1-defaults";
import { buildCertificatePdf } from "../certificate-pdf";
import {
  certCode,
  certificateBlocks,
  certificateChecks,
  enrollmentOn,
  fillCertificate,
  oneNumber,
  personWords,
} from "../certificate-rules";
import { buildLetterhead } from "../letterhead-rules";
import { textWidth } from "../pdf";

const facts = {
  studentStatus: "active",
  hasEnrollment: true,
  totalDue: 0,
  feesCharged: 45000,
  booksOut: 0,
  disciplineCount: 0,
  hasGender: true,
  hasDob: true,
};

test("a certificate that would be untrue is blocked", () => {
  assert.equal(certificateChecks("bonafide", facts).blocks.length, 0);
  assert.equal(certificateChecks("bonafide", { ...facts, studentStatus: "dropped" }).blocks.length, 1);
  assert.equal(certificateChecks("tc", facts).blocks.length, 1);
  assert.equal(certificateChecks("tc", { ...facts, studentStatus: "dropped" }).blocks.length, 0);
  assert.equal(certificateChecks("course_completion", { ...facts, studentStatus: "dropped" }).blocks.length, 1);
  assert.equal(certificateChecks("Course Completion", { ...facts, studentStatus: "passed_out" }).blocks.length, 0);
  assert.equal(certificateChecks("fee_loan", { ...facts, feesCharged: 0 }).blocks.length, 1);
  assert.equal(certificateChecks("conduct", { ...facts, hasEnrollment: false }).blocks.length, 1);
});

test("dues, books and discipline only warn, and only where they matter", () => {
  const messy = { ...facts, studentStatus: "passed_out", totalDue: 41000, booksOut: 1, disciplineCount: 2 };
  assert.deepEqual(certificateChecks("tc", messy), {
    blocks: [],
    warnings: ["₹41,000.00 unpaid fees", "1 library book not returned", "2 disciplinary actions on record"],
  });
  assert.deepEqual(certificateChecks("conduct", messy).warnings, ["2 disciplinary actions on record"]);
  assert.deepEqual(certificateChecks("bonafide", { ...messy, studentStatus: "active" }).warnings, []);
});

test("details missing on the student record are pointed out", () => {
  assert.equal(certificateChecks("bonafide", { ...facts, hasGender: false, hasDob: false }).warnings.length, 2);
  assert.equal(certificateChecks("migration", { ...facts, hasDob: false }).warnings.length, 0);
});

test("words follow the student", () => {
  const p = { name: "Asha", fatherName: "Ram", motherName: "Sita", gender: "Female", studentStatus: "active" };
  assert.deepEqual(personWords(p), {
    parentage: "daughter of Ram and Sita",
    he_she: "she",
    his_her: "her",
    is_was: "is",
  });
  const unknown = personWords({ ...p, gender: null, motherName: null, studentStatus: "alumni" });
  assert.equal(unknown.parentage, "son/daughter of Ram");
  assert.equal(unknown.his_her, "his/her");
  assert.equal(unknown.is_was, "was");
  assert.equal(personWords({ ...p, gender: "Other", fatherName: " ", motherName: null }).parentage, "");
});

test("a line whose detail is missing is left out; the first line stays readable", () => {
  const tpl = "This is {{student_name}}, {{parentage}}, of {{x}} ({{y}}).\n\nRoll No.: {{roll_no}}\nPurpose: {{purpose}}";
  assert.equal(
    fillCertificate(tpl, { student_name: "Asha", parentage: "", x: "Year 1", y: "", roll_no: "7", purpose: "" }),
    "This is Asha, of Year 1.\n\nRoll No.: 7",
  );
});

test("the Roll No. takes the place of the old Registration No.", () => {
  assert.equal(oneNumber("Admission No.: {{admission_no}}\nRegistration No.: {{registration_no}}"), "Admission No.: {{admission_no}}\nRoll No.: {{roll_no}}");
  assert.equal(oneNumber("Roll No.: {{roll_no}}\nRegd. No.: {{ council_enrollment_no }}\nPurpose: {{purpose}}"), "Roll No.: {{roll_no}}\nPurpose: {{purpose}}");
  assert.equal(oneNumber("{{student_name}}, Registration Number {{registration_no}}, of {{x}}."), "{{student_name}}, Roll No. {{roll_no}}, of {{x}}.");
  assert.equal(oneNumber("Registration fee paid.\nPurpose: {{purpose}}"), "Registration fee paid.\nPurpose: {{purpose}}");
  for (const seed of SEED_MESSAGE_TEMPLATES.filter((t) => t.code.startsWith("cert_template_"))) assert.equal(oneNumber(seed.body), seed.body);
});

test("details print as an aligned list", () => {
  assert.deepEqual(certificateBlocks("Text here: it is a long sentence with a colon.\n\nRoll No.: 7\nPurpose: Loan: SBI"), [
    { kind: "rows", rows: [{ label: "Text here", value: "it is a long sentence with a colon." }, { label: "Roll No.", value: "7" }, { label: "Purpose", value: "Loan: SBI" }] },
  ]);
  assert.equal(certificateBlocks("This is to certify that Asha is a student.")[0].kind, "text");
});

test("the certificate speaks about the year running on its date", () => {
  const rows = [
    { enrollmentId: 1, yearNo: 1, status: "promoted", startDate: "2026-08-01", endDate: "2027-07-31" },
    { enrollmentId: 2, yearNo: 2, status: "active", startDate: "2027-08-01", endDate: "2028-07-31" },
  ];
  assert.equal(enrollmentOn(rows, "2027-01-15")?.yearNo, 1);
  assert.equal(enrollmentOn(rows, "2027-09-15")?.yearNo, 2);
  assert.equal(enrollmentOn(rows, "2030-01-01")?.yearNo, 2);
  assert.equal(enrollmentOn([], "2030-01-01"), null);
});

test("every default certificate fits inside the page frame", () => {
  const vars = new Proxy({} as Record<string, string>, { get: () => "A fairly long detail value 2026" });
  for (const seed of SEED_MESSAGE_TEMPLATES.filter((t) => t.code.startsWith("cert_template_"))) {
    const pdf = buildCertificatePdf({
      letterhead: buildLetterhead(null),
      logo: null,
      principalName: "Dr. Test Name",
      title: seed.subject ?? "",
      body: fillCertificate(seed.body, vars),
      studentName: "A fairly long detail value 2026",
      serialNo: "CERT-2026-00001",
      date: "23/12/2026",
      stamp: "DRAFT",
    }).toString("latin1");
    const ys = [...pdf.matchAll(/Tf [\d.]+ ([\d.-]+) Td \(/g)].map((m) => Number(m[1]));
    assert.ok(ys.length > 20 && Math.min(...ys) > 30, `${seed.code}: ${Math.min(...ys)}`);
  }
});

test("text widths and codes", () => {
  assert.equal(textWidth("AB", 1000, "Helvetica"), 1334);
  assert.ok(textWidth("₹", 10) > 0);
  assert.equal(certCode("Course Completion "), "course_completion");
});
