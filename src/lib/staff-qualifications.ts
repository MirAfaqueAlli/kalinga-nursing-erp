import { and, asc, count, desc, eq, inArray, isNotNull, isNull, ne, or, sql } from "drizzle-orm";

import { db } from "@/db";
import {
  designation,
  facultyProfile,
  facultyProfileRequest,
  facultyQualification,
  staff,
  userAccount,
} from "@/db/schema";
import {
  sameRegNo,
  verificationStatus,
  type VerificationKind,
  type VerificationStatus,
} from "@/lib/staff-qualification-rules";

const staffCols = {
  staffId: staff.staffId,
  staffName: staff.name,
  employeeCode: staff.employeeCode,
  photoUrl: staff.photoUrl,
  staffStatus: staff.status,
  ownerUserId: staff.userId,
  designationTitle: designation.title,
};

export type VerificationItem = {
  key: string;
  kind: VerificationKind;
  id: number;
  status: VerificationStatus;
  /** The degree, or the new council number. */
  what: string;
  /** University and year; for a council number, the note the staff member wrote. */
  detail: string | null;
  university: string | null;
  yearPassed: number | null;
  /** Council number on record: today's while waiting, the one it replaced once decided. */
  oldValue: string | null;
  fileUrl: string | null;
  sentAt: string;
  decidedAt: string | null;
  decidedBy: string | null;
  reason: string | null;
  /** Things to look at before saying yes. */
  warnings: string[];
  /** Why it can't be approved as it is. */
  block: string | null;
  staffId: number;
  staffName: string;
  employeeCode: string;
  photoUrl: string | null;
  staffStatus: string;
  ownerUserId: number | null;
  designationTitle: string;
};

/** Limits a query to those departments' staff; undefined means all. */
function inDepts(deptIds: ReadonlySet<number> | undefined) {
  if (!deptIds) return undefined;
  return deptIds.size > 0 ? inArray(staff.deptId, [...deptIds]) : sql`FALSE`;
}

/**
 * Qualifications and council number changes, waiting and decided, newest
 * first. `deptIds` limits it to those departments' staff; omit it for all.
 */
export async function listVerifications(deptIds?: ReadonlySet<number>): Promise<VerificationItem[]> {
  const [quals, requests, numbers] = await Promise.all([
    db
      .select({
        id: facultyQualification.qualId,
        degree: facultyQualification.degree,
        university: facultyQualification.university,
        yearPassed: facultyQualification.yearPassed,
        fileUrl: facultyQualification.fileUrl,
        rawStatus: facultyQualification.verificationStatus,
        sentAt: facultyQualification.createdAt,
        decidedAt: facultyQualification.verifiedAt,
        decidedBy: userAccount.username,
        reason: facultyQualification.rejectionReason,
        ...staffCols,
      })
      .from(facultyQualification)
      .innerJoin(staff, eq(facultyQualification.staffId, staff.staffId))
      .innerJoin(designation, eq(staff.designationId, designation.designationId))
      .leftJoin(userAccount, eq(facultyQualification.verifiedBy, userAccount.userId))
      .where(
        and(
          // A rejected one stays in the history after the staff member removes it.
          or(eq(facultyQualification.isActive, 1), eq(facultyQualification.verificationStatus, "rejected")),
          inDepts(deptIds),
        ),
      ),
    db
      .select({
        id: facultyProfileRequest.requestId,
        currentValue: facultyProfileRequest.currentValue,
        proposedValue: facultyProfileRequest.proposedValue,
        fileUrl: facultyProfileRequest.proofFileUrl,
        note: facultyProfileRequest.note,
        rawStatus: facultyProfileRequest.status,
        sentAt: facultyProfileRequest.createdAt,
        decidedAt: facultyProfileRequest.decidedAt,
        decidedBy: userAccount.username,
        reason: facultyProfileRequest.decisionNote,
        ...staffCols,
      })
      .from(facultyProfileRequest)
      .innerJoin(staff, eq(facultyProfileRequest.staffId, staff.staffId))
      .innerJoin(designation, eq(staff.designationId, designation.designationId))
      .leftJoin(userAccount, eq(facultyProfileRequest.decidedBy, userAccount.userId))
      .where(
        and(
          eq(facultyProfileRequest.fieldCode, "council_faculty_reg_no"),
          ne(facultyProfileRequest.status, "withdrawn"),
          inDepts(deptIds),
        ),
      ),
    listCouncilNumbers(),
  ]);

  const items: VerificationItem[] = [];
  for (const { degree, rawStatus, ...x } of quals) {
    const status = verificationStatus(rawStatus);
    if (!status) continue;
    const warnings: string[] = [];
    if (status === "waiting") {
      if (!x.fileUrl) warnings.push("No certificate was sent with it.");
      const twin = quals.find(
        (y) =>
          y.staffId === x.staffId &&
          y.rawStatus === "verified" &&
          y.degree.trim().toLowerCase() === degree.trim().toLowerCase(),
      );
      if (twin) {
        warnings.push(`${degree}${twin.yearPassed ? ` (${twin.yearPassed})` : ""} is already verified on this record.`);
      }
    }
    items.push({
      ...x,
      key: `q${x.id}`,
      kind: "qualification",
      status,
      what: degree,
      detail: [x.university, x.yearPassed].filter(Boolean).join(" · ") || null,
      oldValue: null,
      warnings,
      block: null,
    });
  }
  for (const { currentValue, proposedValue, note, rawStatus, ...x } of requests) {
    const status = verificationStatus(rawStatus);
    if (!status) continue;
    const waiting = status === "waiting";
    items.push({
      ...x,
      key: `c${x.id}`,
      kind: "council",
      status,
      what: proposedValue,
      detail: note,
      university: null,
      yearPassed: null,
      oldValue: waiting ? (numbers.find((n) => n.staffId === x.staffId)?.regNo ?? null) : currentValue,
      warnings: waiting && !x.fileUrl ? ["No registration certificate was sent with it."] : [],
      block: waiting ? councilNumberClash(numbers, proposedValue, x.staffId) : null,
    });
  }
  return items.sort((x, y) => y.sentAt.localeCompare(x.sentAt) || y.id - x.id);
}

type CouncilNumber = { staffId: number; name: string; employeeCode: string; regNo: string | null };

function listCouncilNumbers(runner: Pick<typeof db, "select"> = db): Promise<CouncilNumber[]> {
  return runner
    .select({
      staffId: staff.staffId,
      name: staff.name,
      employeeCode: staff.employeeCode,
      regNo: facultyProfile.councilFacultyRegNo,
    })
    .from(facultyProfile)
    .innerJoin(staff, eq(facultyProfile.staffId, staff.staffId))
    .where(isNotNull(facultyProfile.councilFacultyRegNo));
}

function councilNumberClash(numbers: CouncilNumber[], regNo: string, staffId: number): string | null {
  const other = numbers.find((n) => n.staffId !== staffId && sameRegNo(n.regNo, regNo));
  return other ? `Council reg. no. ${regNo} is already on ${other.name}'s record (${other.employeeCode}).` : null;
}

/** A council number belongs to one person: the message to show when someone else has it. */
export async function councilNumberTaken(
  regNo: string,
  staffId: number,
  runner?: Pick<typeof db, "select">,
): Promise<string | null> {
  return councilNumberClash(await listCouncilNumbers(runner), regNo, staffId);
}

/**
 * How many are waiting for this person to decide. Their own are left out:
 * someone else has to decide those.
 */
export async function countPendingVerifications(
  userId: number,
  deptIds?: ReadonlySet<number>,
): Promise<number> {
  const notOwn = or(isNull(staff.userId), ne(staff.userId, userId));
  const [[quals], [requests]] = await Promise.all([
    db
      .select({ n: count() })
      .from(facultyQualification)
      .innerJoin(staff, eq(facultyQualification.staffId, staff.staffId))
      .where(
        and(
          eq(facultyQualification.verificationStatus, "pending"),
          eq(facultyQualification.isActive, 1),
          notOwn,
          inDepts(deptIds),
        ),
      ),
    db
      .select({ n: count() })
      .from(facultyProfileRequest)
      .innerJoin(staff, eq(facultyProfileRequest.staffId, staff.staffId))
      .where(
        and(
          eq(facultyProfileRequest.fieldCode, "council_faculty_reg_no"),
          eq(facultyProfileRequest.status, "pending"),
          notOwn,
          inDepts(deptIds),
        ),
      ),
  ]);
  return Number(quals?.n ?? 0) + Number(requests?.n ?? 0);
}

/** A staff member's own qualifications (active), faculty details and latest change requests. */
export async function getMyQualificationData(staffId: number) {
  const [profileRows, qualifications, requests] = await Promise.all([
    db.select().from(facultyProfile).where(eq(facultyProfile.staffId, staffId)).limit(1),
    db
      .select({
        qualId: facultyQualification.qualId,
        degree: facultyQualification.degree,
        university: facultyQualification.university,
        yearPassed: facultyQualification.yearPassed,
        fileUrl: facultyQualification.fileUrl,
        status: facultyQualification.verificationStatus,
        verifiedAt: facultyQualification.verifiedAt,
        rejectionReason: facultyQualification.rejectionReason,
        verifiedByName: userAccount.username,
      })
      .from(facultyQualification)
      .leftJoin(userAccount, eq(facultyQualification.verifiedBy, userAccount.userId))
      .where(and(eq(facultyQualification.staffId, staffId), eq(facultyQualification.isActive, 1)))
      .orderBy(desc(facultyQualification.yearPassed), asc(facultyQualification.qualId)),
    db
      .select()
      .from(facultyProfileRequest)
      .where(eq(facultyProfileRequest.staffId, staffId))
      .orderBy(desc(facultyProfileRequest.requestId))
      .limit(5),
  ]);
  return { profile: profileRows[0] ?? null, qualifications, requests };
}
