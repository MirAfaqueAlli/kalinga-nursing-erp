import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { getDashboardAccess, quickActionsFor } from "../dashboard-access";
import { canReadFile } from "../file-access-rules";
import { ALL_PERMISSIONS, ROLE_PERMISSIONS } from "../permissions";
import { isTeacherView, levelInBatch, mayOpenStudentFile, seenBatchIds, STUDENT_TAUGHT, STUDENT_VIEW, type StudentAccess } from "../student-access-rules";

const user = (permissions: readonly string[], isSuper = false) => ({ userId: 7, isSuper, permissions: [...permissions] });
const teacher: StudentAccess = { all: false, full: new Set([1]), card: new Set([1, 2]) };

describe("whose students somebody sees", () => {
  it("gives a coordinator the whole record, a teacher the card, and others nothing", () => {
    assert.equal(levelInBatch(teacher, 1), "full");
    assert.equal(levelInBatch(teacher, 2), "card");
    assert.equal(levelInBatch(teacher, 3), null);
    assert.equal(levelInBatch(teacher, null), null);
    assert.equal(levelInBatch({ all: true, full: new Set(), card: new Set() }, null), "full");
    assert.deepEqual(seenBatchIds(teacher)?.sort(), [1, 2]);
    assert.equal(seenBatchIds({ all: true, full: new Set(), card: new Set() }), null);
  });
  it("opens papers and health only with the whole record", () => {
    assert.ok(mayOpenStudentFile("full", "paper"));
    assert.ok(!mayOpenStudentFile("card", "paper"));
    assert.ok(mayOpenStudentFile("card", "photo"));
    assert.ok(!mayOpenStudentFile(null, "photo"));
  });
  it("is a teacher's view only without the right to see every student", () => {
    assert.ok(isTeacherView(user([STUDENT_TAUGHT])));
    assert.ok(!isTeacherView(user([STUDENT_TAUGHT, STUDENT_VIEW])));
    assert.ok(!isTeacherView(user([])));
    assert.ok(!isTeacherView(user(ALL_PERMISSIONS, true)));
  });
});

describe("the teaching roles", () => {
  for (const role of ["Faculty", "Clinical Instructor"]) {
    const u = user(ROLE_PERMISSIONS[role]);
    it(`${role} sees only their own students`, () => {
      assert.ok(isTeacherView(u));
      for (const code of ["student.docbook.view", "student.batch.view", "core.institution.view"]) assert.ok(!u.permissions.includes(code), code);
    });
    it(`${role} opens no student file by the right alone`, () => {
      const link = (kind: "student_document" | "student_health" | "student_photo" | "student_leave") => [{ kind, ownerUserId: 99 }];
      assert.ok(!canReadFile(u, "student-docs", link("student_document")));
      assert.ok(!canReadFile(u, "applications", link("student_document")));
      assert.ok(!canReadFile(u, "health-reports", link("student_health")));
      assert.ok(!canReadFile(u, "student-photos", link("student_photo")));
      assert.ok(!canReadFile(u, "leave-docs", link("student_leave")));
      assert.ok(canReadFile(u, "student-docs", [{ kind: "student_document", ownerUserId: 99, grantsReader: true }]));
    });
    it(`${role} gets a dashboard about their own work`, () => {
      const access = getDashboardAccess(u);
      assert.equal(access.institution, false);
      assert.equal(access.clinicalToday, false);
      assert.equal(access.attendanceWatch, true);
      assert.ok(quickActionsFor(u).some((a) => a.href === "/students/directory"));
    });
  }
  it("everybody else keeps every student", () => {
    for (const role of ["Principal", "Accountant", "Office Staff"]) assert.ok(!isTeacherView(user(ROLE_PERMISSIONS[role])), role);
  });
});

describe("the office", () => {
  const office = new Set<string>(ROLE_PERMISSIONS["Office Staff"]);
  it("keeps admissions, records, the timetable and the staff register", () => {
    for (const code of ["student.admit", "student.profile.edit", "student.certificate.add", "academics.timetable.edit", "academics.substitution.assign", "academics.calendar.edit", "staff.attendance.edit", "staff.profile.view", "communication.notice.publish"]) assert.ok(office.has(code), code);
  });
  it("doesn't choose teachers, approve, or look at marks and setup", () => {
    for (const code of ["academics.offering.edit", "student.certificate.approve", "student.leave.approve", "exams.result.view", "core.institution.view", "staff.profile.edit", "hours.record.edit"]) assert.ok(!office.has(code), code);
  });
});

describe("the Accountant", () => {
  const u = user(ROLE_PERMISSIONS.Accountant);
  const access: StudentAccess = { all: false, full: new Set(), card: new Set(), contact: true };
  it("sees who every student is, also without a batch, but never the whole record", () => {
    assert.equal(levelInBatch(access, 5), "contact");
    assert.equal(levelInBatch(access, null), "contact");
    assert.equal(seenBatchIds(access), null);
    assert.ok(!isTeacherView(u));
    assert.ok(mayOpenStudentFile("contact", "photo"));
    assert.ok(!mayOpenStudentFile("contact", "paper"));
    // The coordinator of a batch keeps its records, whatever else they do.
    assert.equal(levelInBatch({ ...access, full: new Set([1]) }, 1), "full");
  });
  it("opens no papers by the right alone, and keeps the fee work", () => {
    for (const kind of ["student_document", "student_health", "student_photo"] as const) {
      assert.ok(!canReadFile(u, "applications", [{ kind: kind === "student_health" ? "student_document" : kind, ownerUserId: 99 }]), kind);
    }
    for (const code of ["student.profile.view", "student.application.view", "student.batch.view", "core.institution.view", "fees.refund.approve", "fees.dayclose.reopen"]) assert.ok(!u.permissions.includes(code), code);
    for (const code of ["fees.payment.collect", "fees.billing.assign", "fees.structure.edit", "fees.refund.request", "student.certificate.view"]) assert.ok(u.permissions.includes(code), code);
    assert.ok(quickActionsFor(u).some((a) => a.href === "/students/directory"));
  });
});

describe("the Exam Cell", () => {
  const u = user(ROLE_PERMISSIONS["Exam Cell"]);
  it("prepares results but doesn't publish them", () => {
    for (const code of ["exams.exam.manage", "exams.mark.manage", "exams.hallticket.manage", "exams.reevaluation.manage", "exams.result.view", "fees.payment.collect", "fees.refund.approve", "staff.profile.view", "student.profile.contact"]) assert.ok(u.permissions.includes(code), code);
    for (const code of ["exams.result.publish", "student.profile.view", "fees.billing.assign", "fees.fine.waive", "core.institution.view", "hours.record.view"]) assert.ok(!u.permissions.includes(code), code);
    assert.ok((ROLE_PERMISSIONS.Principal as readonly string[]).includes("exams.result.publish"));
  });
});
