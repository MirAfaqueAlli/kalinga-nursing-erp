import { and, eq, ne, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  admissionApplication,
  announcement,
  applicationDocument,
  batch,
  caseStudy,
  clinicalPosting,
  clinicalRotation,
  courseOffering,
  department,
  enrollment,
  facultyProfileRequest,
  facultyQualification,
  programme,
  staff,
  staffDocument,
  staffLeave,
  student,
  studentDocument,
  studentHealth,
  studentLeaveRequest,
  studyMaterial,
} from "@/db/schema";
import type { SessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { isPendingMigration } from "@/lib/db-errors";
import { mayOpenDisciplineFile } from "@/lib/discipline";
import { mayOpenGrievanceFile } from "@/lib/grievances";
import { getNoticeForUser } from "@/lib/notices";
import { getStudentLevel, mayOpenStudentFile } from "@/lib/student-access";
import { canSeeLeaveRequest, getLeaveActor } from "@/lib/student-leave-access";
import {
  SUBDIR_LINK_SOURCES,
  escapeSearchPattern,
  type FileLink,
  type FileLinkKind,
  type FileSubdir,
} from "@/lib/file-access-rules";

type Reader = Pick<SessionUser, "userId" | "isSuper" | "permissions">;
type OwnerRow = { ownerUserId: number | null; grantsReader?: boolean; studentId?: number };

/**
 * Each lookup returns the owners (`user_account.user_id`) of the records of one
 * kind that reference `url`. Inactive rows count too: earlier document versions
 * stay visible on the application page. Application records have no user
 * account (applicants sign in to the portal separately), so their owner is null.
 */
const LOOKUPS: Record<FileLinkKind, (url: string, readerUserId: number) => Promise<OwnerRow[]>> = {
  application_photo: (url) =>
    db
      .select({ ownerUserId: sql<null>`NULL` })
      .from(admissionApplication)
      .where(eq(admissionApplication.photoUrl, url))
      .limit(1),
  application_document: (url) =>
    db
      .select({ ownerUserId: sql<null>`NULL` })
      .from(applicationDocument)
      .where(eq(applicationDocument.fileUrl, url))
      .limit(1),
  application_draft: (url) =>
    db
      .select({ ownerUserId: sql<null>`NULL` })
      .from(admissionApplication)
      .where(
        sql`JSON_SEARCH(${admissionApplication.draftData}, 'one', ${escapeSearchPattern(url)}, '!') IS NOT NULL`,
      )
      .limit(1),
  student_photo: (url) =>
    db
      .select({ ownerUserId: student.userId, studentId: student.studentId })
      .from(student)
      .where(eq(student.photoUrl, url)),
  student_document: (url) =>
    db
      .select({ ownerUserId: student.userId, studentId: student.studentId })
      .from(studentDocument)
      .innerJoin(student, eq(studentDocument.studentId, student.studentId))
      .where(eq(studentDocument.fileUrl, url)),
  student_health: (url) =>
    db
      .select({ ownerUserId: student.userId, studentId: student.studentId })
      .from(studentHealth)
      .innerJoin(student, eq(studentHealth.studentId, student.studentId))
      .where(eq(studentHealth.fileUrl, url)),
  student_leave: (url) =>
    db
      .select({ ownerUserId: student.userId })
      .from(studentLeaveRequest)
      .innerJoin(enrollment, eq(studentLeaveRequest.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(eq(studentLeaveRequest.documentUrl, url)),
  // Students of the batch in that year, also after they moved up.
  study_material: async (url, readerUserId) => {
    const rows = await db
      .select({ materialId: studyMaterial.materialId })
      .from(studyMaterial)
      .innerJoin(courseOffering, eq(studyMaterial.offeringId, courseOffering.offeringId))
      .innerJoin(enrollment, and(eq(enrollment.batchId, courseOffering.batchId), eq(enrollment.ayId, courseOffering.ayId)))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(
        and(
          eq(studyMaterial.fileUrl, url),
          eq(studyMaterial.isActive, 1),
          eq(student.userId, readerUserId),
          ne(enrollment.status, "dropped"),
        ),
      )
      .limit(1);
    return rows.map(() => ({ ownerUserId: null, grantsReader: true }));
  },
  staff_photo: (url) =>
    db.select({ ownerUserId: staff.userId }).from(staff).where(eq(staff.photoUrl, url)),
  staff_qualification: (url) =>
    db
      .select({ ownerUserId: staff.userId })
      .from(facultyQualification)
      .innerJoin(staff, eq(facultyQualification.staffId, staff.staffId))
      .where(eq(facultyQualification.fileUrl, url)),
  staff_document: (url) =>
    db
      .select({ ownerUserId: staff.userId })
      .from(staffDocument)
      .innerJoin(staff, eq(staffDocument.staffId, staff.staffId))
      .where(eq(staffDocument.fileUrl, url))
      .catch((e) => {
        // No staff documents before migration 59.
        if (isPendingMigration(e)) return [];
        throw e;
      }),
  staff_profile_request: (url) =>
    db
      .select({ ownerUserId: staff.userId })
      .from(facultyProfileRequest)
      .innerJoin(staff, eq(facultyProfileRequest.staffId, staff.staffId))
      .where(eq(facultyProfileRequest.proofFileUrl, url)),
  staff_leave: (url) =>
    db
      .select({ ownerUserId: staff.userId })
      .from(staffLeave)
      .innerJoin(staff, eq(staffLeave.staffId, staff.staffId))
      .where(eq(staffLeave.documentUrl, url)),
  // The posting's supervisor (rotation supervisor first) reads the work through the record.
  clinical_case_study: async (url, readerUserId) => {
    const rows = await db
      .select({
        ownerUserId: student.userId,
        supervisorStaffId: sql<number | null>`COALESCE(${clinicalRotation.supervisorStaffId}, ${clinicalPosting.supervisorStaffId})`,
      })
      .from(caseStudy)
      .innerJoin(clinicalPosting, eq(caseStudy.postingId, clinicalPosting.postingId))
      .leftJoin(clinicalRotation, eq(clinicalPosting.rotationId, clinicalRotation.rotationId))
      .innerJoin(enrollment, eq(clinicalPosting.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(eq(caseStudy.fileUrl, url));
    if (rows.length === 0) return [];
    const me = await db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, readerUserId)).limit(1);
    const myStaffId = me[0]?.staffId ?? null;
    return rows.map((r) => ({
      ownerUserId: r.ownerUserId,
      grantsReader: myStaffId != null && r.supervisorStaffId != null && Number(r.supervisorStaffId) === myStaffId,
    }));
  },
  grievance_file: async (url, readerUserId) => ((await mayOpenGrievanceFile(url, readerUserId)) ? [{ ownerUserId: null, grantsReader: true }] : []),
  discipline_file: async (url, readerUserId) => ((await mayOpenDisciplineFile(url, readerUserId)) ? [{ ownerUserId: null, grantsReader: true }] : []),
  notice: async (url, readerUserId) => {
    const rows = await db
      .select({ annId: announcement.annId })
      .from(announcement)
      .where(eq(announcement.attachmentUrl, url));
    return Promise.all(
      rows.map(async (r) => ({
        ownerUserId: null,
        grantsReader: (await getNoticeForUser(r.annId, readerUserId, false)) !== null,
      })),
    );
  },
};

/** Whether a teacher's own batches let them open this student's file. */
async function teacherMayOpen(kind: FileLinkKind, studentId: number, reader: Reader): Promise<boolean> {
  if (kind !== "student_photo" && kind !== "student_document" && kind !== "student_health") return false;
  return mayOpenStudentFile(await getStudentLevel(reader, studentId), kind === "student_photo" ? "photo" : "paper");
}

/** The paper of a leave request: whoever has the request in their queue. */
async function maySeeLeavePaper(url: string, reader: Reader): Promise<boolean> {
  if (!hasAnyPermission(reader, ["student.leave.view", "student.leave.approve"])) return false;
  const [rows, actor] = await Promise.all([
    db
      .select({ coordinatorStaffId: batch.coordinatorStaffId, deptHeadUserId: department.headUserId })
      .from(studentLeaveRequest)
      .innerJoin(enrollment, eq(studentLeaveRequest.enrollmentId, enrollment.enrollmentId))
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .leftJoin(department, eq(programme.deptId, department.deptId))
      .where(eq(studentLeaveRequest.documentUrl, url)),
    getLeaveActor(reader),
  ]);
  return rows.some((r) => canSeeLeaveRequest(actor, r));
}

/**
 * Records that reference a stored file, for `canReadFile` on behalf of `reader`.
 * With only a user id, what depends on the reader's rights grants nothing.
 */
export async function findFileLinks(
  subdir: FileSubdir,
  url: string,
  forWhom: number | Reader,
): Promise<FileLink[]> {
  const readerUserId = typeof forWhom === "number" ? forWhom : forWhom.userId;
  const reader = typeof forWhom === "number" ? null : forWhom;
  const kinds = SUBDIR_LINK_SOURCES[subdir];
  const results = await Promise.all(
    kinds.map(async (kind) => {
      const rows = await LOOKUPS[kind](url, readerUserId);
      const leavePaper = kind === "student_leave" && rows.length > 0 && reader !== null && (await maySeeLeavePaper(url, reader));
      return Promise.all(
        rows.map(
          async (row): Promise<FileLink> => ({
            kind,
            ownerUserId: row.ownerUserId ?? null,
            grantsReader:
              row.grantsReader || leavePaper || (row.studentId !== undefined && reader !== null && (await teacherMayOpen(kind, row.studentId, reader))),
          }),
        ),
      );
    }),
  );
  return results.flat();
}
