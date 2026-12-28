/**
 * Pure read-authorisation rules for stored uploads served by
 * `/api/files/[...key]` (no database access). The route looks up which records
 * reference the requested URL (`lib/file-access.ts`) and asks `canReadFile`.
 * Unit-tested in __tests__/file-access-rules.test.ts.
 *
 * A user may read a file when any of these holds:
 *  1. they are a Super Admin;
 *  2. they hold one of the subdirectory's reader permissions (staff who work
 *     with that whole folder, e.g. admissions staff for `applications`);
 *  3. a record that references the exact file URL grants it to them: they own
 *     that record (their student or staff row), the record is addressed to
 *     them (a live notice), or they hold one of the permissions for that kind
 *     of record.
 *
 * Rule 3 matters because a file can outlive its folder's meaning: on admission
 * the applicant's photo and documents (`applications/…`) become the student's
 * `photo_url` and `student_document` rows, and pre-admission health reports are
 * copied into `student_health`.
 */

import { hasAnyPermission } from "./auth/can";

export const FILE_SUBDIRS = [
  "applications",
  "student-photos",
  "student-docs",
  "health-reports",
  "leave-docs",
  "staff-photos",
  "qualifications",
  "staff-docs",
  "study-materials",
  "notices",
  "clinical-work",
  "grievances",
  "discipline",
  "misc",
] as const;

export type FileSubdir = (typeof FILE_SUBDIRS)[number];

export type FileReader = {
  userId: number;
  isSuper: boolean;
  permissions: string[];
};

/** Records that can reference a stored file URL. */
export type FileLinkKind =
  | "application_photo"
  | "application_document"
  | "application_draft"
  | "student_photo"
  | "student_document"
  | "student_health"
  | "student_leave"
  | "study_material"
  | "staff_photo"
  | "staff_qualification"
  | "staff_document"
  | "staff_profile_request"
  | "staff_leave"
  | "notice"
  | "clinical_case_study"
  | "grievance_file"
  | "discipline_file";

export type FileLink = {
  kind: FileLinkKind;
  /** `user_account.user_id` of the student or staff member the record belongs to. */
  ownerUserId: number | null;
  /** The record itself is meant for this reader (a live notice addressed to them). */
  grantsReader?: boolean;
};

const STUDENT_APPLICATION_READERS = [
  "student.application.view",
  "student.application.add",
  "student.application.edit",
  "student.admit",
] as const;

const STUDENT_PROFILE_READERS = ["student.profile.view", "student.profile.edit"] as const;

const STAFF_PROFILE_READERS = [
  "staff.profile.view",
  "staff.profile.add",
  "staff.profile.edit",
  "staff.profile.edit.department",
] as const;

/** Certificates, registration proofs and service papers: the people who keep staff records (and the owner, rule 3). */
const STAFF_RECORD_KEEPERS = ["staff.profile.add", "staff.profile.edit", "staff.profile.edit.department"] as const;

/** The library desk sees whom it gives a book to. */
const LIBRARY_DESK = "library.circulation.manage";

const NOTICE_MANAGERS = [
  "communication.notice.view",
  "communication.notice.add",
  "communication.notice.publish",
] as const;

/**
 * Permissions that let a user read every file in a folder. These also cover
 * previews of a file just uploaded through `/api/files/upload`, before the
 * form that will reference it is saved. A folder with no entry here is read
 * through record links only (rule 3).
 */
export const SUBDIR_READER_PERMISSIONS: Record<FileSubdir, readonly string[]> = {
  applications: STUDENT_APPLICATION_READERS,
  "student-photos": STUDENT_PROFILE_READERS,
  "student-docs": STUDENT_PROFILE_READERS,
  "health-reports": STUDENT_PROFILE_READERS,
  // Staff and student leave documents share this folder; each is readable by
  // its own leave approvers through the record link.
  "leave-docs": [],
  "staff-photos": STAFF_PROFILE_READERS,
  qualifications: STAFF_RECORD_KEEPERS,
  "staff-docs": STAFF_RECORD_KEEPERS,
  // Staff; students read those of their own subjects through the record (rule 3).
  "study-materials": ["assignments.material.view", "assignments.material.add"],
  // Notice attachments: managers, plus readers the notice is addressed to (rule 3).
  notices: NOTICE_MANAGERS,
  // Students' clinical work (care plans, case studies): the student, the
  // posting's supervisor and clinical log-book readers, through the record only.
  "clinical-work": [],
  // Photos and letters of a grievance: its writer and whoever may see the case, through the record only.
  grievances: [],
  // Photos of a discipline case: the desk, whoever reported it and the student, each only their part.
  discipline: [],
  // Nothing references `misc`; only a Super Admin can read it.
  misc: [],
};

/** Permissions that let a user read a file through a record of this kind. */
export const LINK_READER_PERMISSIONS: Record<FileLinkKind, readonly string[]> = {
  application_photo: STUDENT_APPLICATION_READERS,
  application_document: STUDENT_APPLICATION_READERS,
  application_draft: STUDENT_APPLICATION_READERS,
  student_photo: [...STUDENT_PROFILE_READERS, "student.docbook.view", LIBRARY_DESK],
  student_document: STUDENT_PROFILE_READERS,
  // Vaccination and fitness certificates are also read on the C16c clinical clearance pages.
  student_health: [...STUDENT_PROFILE_READERS, "clinical.health.view", "clinical.health.record"],
  // Not `student.leave.view`: teachers hold it. The batch's coordinator reads them through the record.
  student_leave: ["student.leave.view_all", "student.leave.approve_principal"],
  study_material: [],
  staff_photo: [...STAFF_PROFILE_READERS, LIBRARY_DESK],
  staff_qualification: STAFF_RECORD_KEEPERS,
  staff_document: STAFF_RECORD_KEEPERS,
  staff_profile_request: STAFF_RECORD_KEEPERS,
  // Not `staff.leave.view`: faculty hold it, and these can be medical papers.
  staff_leave: [
    "staff.leave.approve",
    "staff.leave.approve.department",
    "staff.leave.approve_principal",
  ],
  notice: NOTICE_MANAGERS,
  clinical_case_study: ["clinical.assessment.manage", "clinical.logbook.view", "clinical.logbook.manage"],
  // Asked for each case: nobody may open one about themselves.
  grievance_file: [],
  discipline_file: [],
};

/**
 * Which records can reference a file in each folder, so the route only queries
 * the tables that matter. `applications` files also end up on the student
 * record after admission; `health-reports` can sit in an application draft.
 */
export const SUBDIR_LINK_SOURCES: Record<FileSubdir, readonly FileLinkKind[]> = {
  applications: [
    "application_photo",
    "application_document",
    "student_photo",
    "student_document",
  ],
  "student-photos": ["student_photo"],
  "student-docs": ["student_document"],
  "health-reports": ["student_health", "application_draft"],
  "leave-docs": ["staff_leave", "student_leave"],
  "staff-photos": ["staff_photo"],
  qualifications: ["staff_qualification", "staff_profile_request"],
  "staff-docs": ["staff_document"],
  "study-materials": ["study_material"],
  notices: ["notice"],
  "clinical-work": ["clinical_case_study"],
  grievances: ["grievance_file"],
  discipline: ["discipline_file"],
  misc: [],
};

const SEGMENT_PATTERN = /^[a-z0-9._-]+$/i;

export function isFileSubdir(value: string): value is FileSubdir {
  return (FILE_SUBDIRS as readonly string[]).includes(value);
}

/**
 * Validates the catch-all route segments and returns the folder plus the URL
 * exactly as `saveUploadedFile` stores it. Null for anything malformed or for
 * an unknown folder, which the route answers with 404.
 */
export function parseFileKey(key: readonly string[]): { subdir: FileSubdir; url: string } | null {
  if (key.length !== 2) return null;
  for (const seg of key) {
    if (!SEGMENT_PATTERN.test(seg) || seg.includes("..")) return null;
  }
  const [subdir] = key;
  if (!isFileSubdir(subdir)) return null;
  return { subdir, url: `/api/files/${key.join("/")}` };
}

export function canReadFile(
  user: FileReader,
  subdir: FileSubdir,
  links: readonly FileLink[],
): boolean {
  if (user.isSuper) return true;
  if (hasAnyPermission(user, SUBDIR_READER_PERMISSIONS[subdir])) return true;

  // Only links that can legitimately point into this folder count.
  const allowedKinds = SUBDIR_LINK_SOURCES[subdir];
  return links.some(
    (link) =>
      allowedKinds.includes(link.kind) &&
      (link.grantsReader === true ||
        (link.ownerUserId !== null && link.ownerUserId === user.userId) ||
        hasAnyPermission(user, LINK_READER_PERMISSIONS[link.kind])),
  );
}

/**
 * Escapes `%`, `_` and the escape character itself for a MySQL pattern search
 * (`JSON_SEARCH` treats `%` and `_` as wildcards) using `!` as the escape.
 */
export function escapeSearchPattern(value: string): string {
  return value.replace(/[!%_]/g, (ch) => `!${ch}`);
}
