import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  FILE_SUBDIRS,
  LINK_READER_PERMISSIONS,
  SUBDIR_LINK_SOURCES,
  SUBDIR_READER_PERMISSIONS,
  canReadFile,
  escapeSearchPattern,
  parseFileKey,
  type FileLink,
  type FileReader,
} from "../file-access-rules";
import { ALL_PERMISSIONS } from "../permissions";

const STUDENT_USER = 501;
const OTHER_STUDENT_USER = 502;
const STAFF_USER = 601;

function reader(permissions: string[], userId = 900, isSuper = false): FileReader {
  return { userId, isSuper, permissions };
}

const student = reader(["student.self.view"], STUDENT_USER);
const faculty = reader(["staff.self.view", "assignments.material.view"], STAFF_USER);

describe("parseFileKey", () => {
  it("returns the folder and the URL as saveUploadedFile stores it", () => {
    assert.deepEqual(parseFileKey(["applications", "1712-abc.pdf"]), {
      subdir: "applications",
      url: "/api/files/applications/1712-abc.pdf",
    });
  });

  it("rejects traversal, odd characters, unknown folders and wrong depth", () => {
    for (const key of [
      ["applications"],
      ["applications", "x", "y.pdf"],
      ["..", "x.pdf"],
      ["applications", "..pdf"],
      ["applications", "a b.pdf"],
      ["applications", "a%2F.pdf"],
      ["secrets", "x.pdf"],
      [],
    ]) {
      assert.equal(parseFileKey(key), null, JSON.stringify(key));
    }
  });
});

describe("canReadFile: students", () => {
  it("cannot read applicants' files, even with the URL", () => {
    assert.equal(canReadFile(student, "applications", []), false);
    assert.equal(
      canReadFile(student, "applications", [{ kind: "application_document", ownerUserId: null }]),
      false,
    );
  });

  it("cannot read another student's documents, health reports or leave documents", () => {
    const other = (kind: FileLink["kind"]): FileLink[] => [{ kind, ownerUserId: OTHER_STUDENT_USER }];
    assert.equal(canReadFile(student, "student-docs", other("student_document")), false);
    assert.equal(canReadFile(student, "health-reports", other("student_health")), false);
    assert.equal(canReadFile(student, "leave-docs", other("student_leave")), false);
    assert.equal(canReadFile(student, "student-photos", other("student_photo")), false);
  });

  it("can read files linked to their own student record", () => {
    const own = (kind: FileLink["kind"]): FileLink[] => [{ kind, ownerUserId: STUDENT_USER }];
    assert.equal(canReadFile(student, "student-docs", own("student_document")), true);
    assert.equal(canReadFile(student, "health-reports", own("student_health")), true);
    assert.equal(canReadFile(student, "leave-docs", own("student_leave")), true);
    assert.equal(canReadFile(student, "student-photos", own("student_photo")), true);
  });

  it("can read their own documents and photo carried over from the application", () => {
    assert.equal(
      canReadFile(student, "applications", [
        { kind: "application_document", ownerUserId: null },
        { kind: "student_document", ownerUserId: STUDENT_USER },
      ]),
      true,
    );
    assert.equal(
      canReadFile(student, "applications", [{ kind: "student_photo", ownerUserId: STUDENT_USER }]),
      true,
    );
  });

  it("can read study materials of their own subjects only", () => {
    assert.equal(canReadFile(student, "study-materials", []), false);
    assert.equal(canReadFile(student, "study-materials", [{ kind: "study_material", ownerUserId: null }]), false);
    assert.equal(canReadFile(student, "study-materials", [{ kind: "study_material", ownerUserId: null, grantsReader: true }]), true);
  });

  it("cannot read staff files or misc uploads", () => {
    assert.equal(canReadFile(student, "staff-photos", [{ kind: "staff_photo", ownerUserId: STAFF_USER }]), false);
    assert.equal(canReadFile(student, "qualifications", []), false);
    assert.equal(canReadFile(student, "leave-docs", [{ kind: "staff_leave", ownerUserId: STAFF_USER }]), false);
    assert.equal(canReadFile(student, "misc", []), false);
  });

  it("an unlinked file grants nothing through ownership", () => {
    assert.equal(canReadFile(student, "student-docs", []), false);
    assert.equal(canReadFile(student, "leave-docs", []), false);
  });
});

describe("canReadFile: staff", () => {
  it("reads their own photo, qualifications and leave documents", () => {
    assert.equal(canReadFile(faculty, "staff-photos", [{ kind: "staff_photo", ownerUserId: STAFF_USER }]), true);
    assert.equal(
      canReadFile(faculty, "qualifications", [{ kind: "staff_qualification", ownerUserId: STAFF_USER }]),
      true,
    );
    assert.equal(canReadFile(faculty, "leave-docs", [{ kind: "staff_leave", ownerUserId: STAFF_USER }]), true);
    assert.equal(
      canReadFile(faculty, "qualifications", [{ kind: "staff_profile_request", ownerUserId: STAFF_USER }]),
      true,
    );
  });

  it("does not read a colleague's files without a staff permission", () => {
    const colleague = 602;
    assert.equal(canReadFile(faculty, "staff-photos", [{ kind: "staff_photo", ownerUserId: colleague }]), false);
    assert.equal(
      canReadFile(faculty, "qualifications", [{ kind: "staff_qualification", ownerUserId: colleague }]),
      false,
    );
    assert.equal(canReadFile(faculty, "leave-docs", [{ kind: "staff_leave", ownerUserId: colleague }]), false);
    assert.equal(
      canReadFile(faculty, "qualifications", [{ kind: "staff_profile_request", ownerUserId: colleague }]),
      false,
    );
  });

  it("the staff directory shows colleagues' photos but not their certificates", () => {
    const colleague = reader(["staff.profile.view", "staff.self.view"]);
    const office = reader(["staff.profile.edit"]);
    const cert: FileLink[] = [{ kind: "staff_qualification", ownerUserId: 999 }];
    assert.equal(canReadFile(colleague, "staff-photos", [{ kind: "staff_photo", ownerUserId: 999 }]), true);
    assert.equal(canReadFile(colleague, "qualifications", cert), false);
    assert.equal(canReadFile(colleague, "qualifications", [{ kind: "staff_profile_request", ownerUserId: 999 }]), false);
    assert.equal(canReadFile(office, "qualifications", cert), true);
  });

  it("service papers are for record keepers and the person", () => {
    const doc = (ownerUserId: number): FileLink[] => [{ kind: "staff_document", ownerUserId }];
    assert.equal(canReadFile(reader(["staff.profile.edit"]), "staff-docs", doc(602)), true);
    assert.equal(canReadFile(faculty, "staff-docs", doc(STAFF_USER)), true);
    assert.equal(canReadFile(faculty, "staff-docs", doc(602)), false);
    assert.equal(canReadFile(reader(["staff.profile.view"]), "staff-docs", doc(602)), false);
    assert.equal(canReadFile(student, "staff-docs", doc(602)), false);
  });

  it("admissions staff read the whole applications folder, including fresh uploads", () => {
    const office = reader(["student.application.view"]);
    assert.equal(canReadFile(office, "applications", []), true);
    assert.equal(canReadFile(reader(["student.application.add"]), "applications", []), true);
    // …but not student records.
    assert.equal(canReadFile(office, "student-docs", []), false);
  });

  it("admissions staff read a pre-admission health report through the application draft", () => {
    const office = reader(["student.application.view"]);
    assert.equal(canReadFile(office, "health-reports", [{ kind: "application_draft", ownerUserId: null }]), true);
    assert.equal(canReadFile(office, "health-reports", [{ kind: "student_health", ownerUserId: 77 }]), false);
  });

  it("student-profile staff read photos and documents that came from the application", () => {
    const registrar = reader(["student.profile.view"]);
    assert.equal(canReadFile(registrar, "applications", [{ kind: "student_photo", ownerUserId: 77 }]), true);
    assert.equal(canReadFile(registrar, "applications", [{ kind: "student_document", ownerUserId: 77 }]), true);
    assert.equal(
      canReadFile(registrar, "applications", [{ kind: "application_document", ownerUserId: null }]),
      false,
    );
    assert.equal(canReadFile(registrar, "student-docs", []), true);
    assert.equal(canReadFile(registrar, "health-reports", []), true);
  });

  it("docbook viewers see the student photo but not documents", () => {
    const viewer = reader(["student.docbook.view"]);
    assert.equal(canReadFile(viewer, "student-photos", [{ kind: "student_photo", ownerUserId: 77 }]), true);
    assert.equal(canReadFile(viewer, "student-docs", [{ kind: "student_document", ownerUserId: 77 }]), false);
  });

  it("a batch coordinator reads a student's leave paper through the record only", () => {
    const coordinator = reader(["student.leave.view", "student.leave.approve"]);
    assert.equal(canReadFile(coordinator, "leave-docs", [{ kind: "student_leave", ownerUserId: 602 }]), false);
    assert.equal(canReadFile(coordinator, "leave-docs", [{ kind: "student_leave", ownerUserId: 602, grantsReader: true }]), true);
  });

  it("leave approvers read only their own side's leave documents", () => {
    const staffApprover = reader(["staff.leave.approve"]);
    const studentApprover = reader(["student.leave.view_all"]);
    const staffDoc: FileLink[] = [{ kind: "staff_leave", ownerUserId: 1 }];
    const studentDoc: FileLink[] = [{ kind: "student_leave", ownerUserId: 2 }];
    assert.equal(canReadFile(staffApprover, "leave-docs", staffDoc), true);
    assert.equal(canReadFile(staffApprover, "leave-docs", studentDoc), false);
    // Seeing the leave section isn't enough: faculty hold that right.
    assert.equal(canReadFile(reader(["staff.leave.view"]), "leave-docs", staffDoc), false);
    assert.equal(canReadFile(studentApprover, "leave-docs", studentDoc), true);
    assert.equal(canReadFile(studentApprover, "leave-docs", staffDoc), false);
  });

  it("read all study materials", () => {
    assert.equal(canReadFile(faculty, "study-materials", []), true);
  });

  it("ignores a link that cannot belong to the requested folder", () => {
    // A student_photo link never points into student-docs, so it must not open it.
    assert.equal(
      canReadFile(student, "student-docs", [{ kind: "student_photo", ownerUserId: STUDENT_USER }]),
      false,
    );
  });

  it("Super Admin reads everything", () => {
    const admin = reader([], 1, true);
    for (const subdir of FILE_SUBDIRS) assert.equal(canReadFile(admin, subdir, []), true, subdir);
  });

  it("a user with no permissions reads nothing", () => {
    const nobody = reader([]);
    for (const subdir of FILE_SUBDIRS) assert.equal(canReadFile(nobody, subdir, []), false, subdir);
  });
});

describe("canReadFile: notice attachments", () => {
  it("a reader the notice is addressed to can open its attachment", () => {
    assert.equal(canReadFile(student, "notices", [{ kind: "notice", ownerUserId: null, grantsReader: true }]), true);
  });

  it("a notice not addressed to the reader (or not live) stays hidden", () => {
    assert.equal(canReadFile(student, "notices", [{ kind: "notice", ownerUserId: null, grantsReader: false }]), false);
    assert.equal(canReadFile(student, "notices", []), false);
  });

  it("notice managers read every attachment, including drafts", () => {
    assert.equal(canReadFile(reader(["communication.notice.add"]), "notices", []), true);
  });

  it("a reader grant only counts for links that belong in the folder", () => {
    assert.equal(
      canReadFile(student, "student-docs", [{ kind: "notice", ownerUserId: null, grantsReader: true }]),
      false,
    );
  });
});

describe("rule tables", () => {
  it("only name registered permission codes", () => {
    const known = new Set<string>(ALL_PERMISSIONS);
    const used = [
      ...Object.values(SUBDIR_READER_PERMISSIONS).flat(),
      ...Object.values(LINK_READER_PERMISSIONS).flat(),
    ];
    for (const code of used) assert.ok(known.has(code), `unknown permission ${code}`);
  });

  it("cover every folder", () => {
    for (const subdir of FILE_SUBDIRS) {
      assert.ok(subdir in SUBDIR_READER_PERMISSIONS, subdir);
      assert.ok(subdir in SUBDIR_LINK_SOURCES, subdir);
    }
  });
});

describe("escapeSearchPattern", () => {
  it("escapes wildcards and the escape character", () => {
    assert.equal(escapeSearchPattern("/api/files/a_b%c!d.pdf"), "/api/files/a!_b!%c!!d.pdf");
    assert.equal(escapeSearchPattern("/api/files/health-reports/1-x.pdf"), "/api/files/health-reports/1-x.pdf");
  });
});
