import { and, asc, desc, eq, getTableColumns, inArray } from "drizzle-orm";

import type { Tx } from "@/db";
import { db } from "@/db";
import {
  academicYear,
  alumni,
  batch,
  certificateRequest,
  enrollment,
  guardian,
  masterValue,
  previousEducation,
  programme,
  section,
  student,
  studentAddress,
  studentDocument,
  studentHealth,
  userAccount,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { getDocbookSections } from "@/lib/docbook-registry";
import { env } from "@/lib/env";
import { getSetting } from "@/lib/settings";
import {
  decryptSensitiveValue,
  formatAdmissionNumber,
  formatRollNumber,
  maskSensitiveNumber,
} from "@/lib/student-utils";

export * from "@/lib/docbook-registry";
export * from "@/lib/student-utils";

export type EnrollmentDTO = {
  enrollmentId: number;
  studentId: number;
  studentName: string;
  admissionNo: string;
  batchId: number;
  batchName: string;
  programmeId: number;
  programmeName: string;
  deptId: number;
  ayId: number;
  ayLabel: string;
  sectionId: number | null;
  sectionName: string | null;
  yearNo: number;
  semesterNo: number;
  rollNo: string | null;
  isHosteller: boolean;
  status: string;
  statusId: number | null;
};

export type StudentProfileDTO = {
  studentId: number;
  userId: number | null;
  username: string | null;
  applicationId: number | null;
  admissionNo: string;
  councilEnrollmentNo: string | null;
  name: string;
  fatherName: string | null;
  motherName: string | null;
  gender: string | null;
  genderId: number | null;
  dob: string | null;
  bloodGroup: string | null;
  bloodGroupId: number | null;
  category: string | null;
  categoryId: number | null;
  religionId: number | null;
  religionLabel: string | null;
  phone: string | null;
  email: string | null;
  photoUrl: string | null;
  status: string;
  admissionDate: string | null;
  addresses: Array<{
    addressId: number;
    addressType: string | null;
    addressTypeId: number | null;
    addressTypeLabel: string | null;
    line1: string | null;
    village: string | null;
    postOffice: string | null;
    district: string | null;
    state: string | null;
    pin: string | null;
    isActive: boolean;
  }>;
  previousEducation: Array<{
    id: number;
    levelId: number | null;
    levelLabel: string | null;
    boardName: string | null;
    schoolName: string;
    yearOfPassing: number | null;
    marksObtained: number | null;
    marksTotal: number | null;
    percentage: number | null;
    isActive: boolean;
  }>;
  guardians: Array<{
    guardianId: number;
    name: string;
    relation: string | null;
    relationId: number | null;
    relationLabel: string | null;
    phone: string | null;
    email: string | null;
    address: string | null;
    isPrimary: boolean;
    isActive: boolean;
  }>;
  documents: Array<{
    docId: number;
    docType: string;
    docTypeId: number | null;
    docTypeLabel: string;
    maskedNumber: string | null;
    hasSensitiveNumber: boolean;
    fileUrl: string | null;
    verified: boolean;
    remarks: string | null;
    isActive: boolean;
  }>;
  healthRecords: Array<{
    healthId: number;
    checkupType: string;
    checkupTypeId: number | null;
    checkupTypeLabel: string;
    checkupDate: string | null;
    result: string | null;
    outcome: string;
    validUntil: string | null;
    remarks: string | null;
    fileUrl: string | null;
    isActive: boolean;
  }>;
  enrollments: EnrollmentDTO[];
  currentEnrollment: EnrollmentDTO | null;
  certificates: Array<{
    requestId: number;
    certType: string;
    label: string;
    status: string;
    requestedOn: string | null;
    issuedOn: string | null;
  }>;
  alumni: {
    alumniId: number;
    graduationYear: number | null;
    currentEmployer: string | null;
    designation: string | null;
    contact: string | null;
  } | null;
  docbookSections: ReturnType<typeof getDocbookSections>;
};

async function loadMasterLabelMap(valueIds: Array<number | null | undefined>) {
  const cleanIds = [
    ...new Set(valueIds.filter((id): id is number => typeof id === "number" && id > 0)),
  ];
  const map = new Map<number, string>();
  if (cleanIds.length === 0) return map;

  const rows = await db
    .select({ valueId: masterValue.valueId, label: masterValue.label })
    .from(masterValue)
    .where(inArray(masterValue.valueId, cleanIds));

  for (const r of rows) {
    map.set(r.valueId, r.label);
  }
  return map;
}

/**
 * Exported service function: returns complete permanent `STUDENT` record with
 * biodata, addresses, previous education, guardians, masked documents, health,
 * and enrollment history (with `isHosteller`).
 */
export async function getStudent(
  studentId: number,
  options?: { includeInactive?: boolean },
): Promise<StudentProfileDTO | null> {
  const rows = await db
    .select({
      student,
      username: userAccount.username,
    })
    .from(student)
    .leftJoin(userAccount, eq(student.userId, userAccount.userId))
    .where(eq(student.studentId, studentId))
    .limit(1);

  if (rows.length === 0) return null;
  const s = rows[0].student;
  const username = rows[0].username;
  const includeInactive = options?.includeInactive === true;

  const [
    addressRows,
    eduRows,
    guardianRows,
    docRows,
    healthRows,
    enrollmentRows,
    certRows,
    alumniRows,
  ] = await Promise.all([
    db
      .select()
      .from(studentAddress)
      .where(
        includeInactive
          ? eq(studentAddress.studentId, studentId)
          : and(eq(studentAddress.studentId, studentId), eq(studentAddress.isActive, 1)),
      )
      .orderBy(asc(studentAddress.addressId)),
    db
      .select()
      .from(previousEducation)
      .where(
        includeInactive
          ? eq(previousEducation.studentId, studentId)
          : and(
              eq(previousEducation.studentId, studentId),
              eq(previousEducation.isActive, 1),
            ),
      )
      .orderBy(asc(previousEducation.yearOfPassing), asc(previousEducation.id)),
    db
      .select()
      .from(guardian)
      .where(
        includeInactive
          ? eq(guardian.studentId, studentId)
          : and(eq(guardian.studentId, studentId), eq(guardian.isActive, 1)),
      )
      .orderBy(desc(guardian.isPrimary), asc(guardian.name)),
    db
      .select()
      .from(studentDocument)
      .where(
        includeInactive
          ? eq(studentDocument.studentId, studentId)
          : and(eq(studentDocument.studentId, studentId), eq(studentDocument.isActive, 1)),
      )
      .orderBy(desc(studentDocument.docId)),
    db
      .select()
      .from(studentHealth)
      .where(
        includeInactive
          ? eq(studentHealth.studentId, studentId)
          : and(eq(studentHealth.studentId, studentId), eq(studentHealth.isActive, 1)),
      )
      .orderBy(desc(studentHealth.checkupDate), desc(studentHealth.healthId)),
    listEnrollments({ studentId }),
    db
      .select({ ...getTableColumns(certificateRequest), label: masterValue.label })
      .from(certificateRequest)
      .leftJoin(masterValue, eq(certificateRequest.certTypeId, masterValue.valueId))
      .where(eq(certificateRequest.studentId, studentId))
      .orderBy(desc(certificateRequest.requestId)),
    db.select().from(alumni).where(eq(alumni.studentId, studentId)).limit(1),
  ]);

  const masterMap = await loadMasterLabelMap([
    s.categoryId,
    s.religionId,
    ...addressRows.map((a) => a.addressTypeId),
    ...eduRows.map((e) => e.levelId),
    ...guardianRows.map((g) => g.relationId),
    ...docRows.map((d) => d.docTypeId),
    ...healthRows.map((h) => h.checkupTypeId),
  ]);

  const currentEnrollment =
    enrollmentRows.find((e) => e.status === "active") ??
    enrollmentRows[0] ??
    null;

  return {
    studentId: s.studentId,
    userId: s.userId,
    username,
    applicationId: s.applicationId,
    admissionNo: s.admissionNo,
    councilEnrollmentNo: s.councilEnrollmentNo,
    name: s.name,
    fatherName: s.fatherName,
    motherName: s.motherName,
    gender: s.gender,
    genderId: s.genderId,
    dob: s.dob,
    bloodGroup: s.bloodGroup,
    bloodGroupId: s.bloodGroupId,
    category: s.categoryId
      ? (masterMap.get(s.categoryId) ?? s.category)
      : s.category,
    categoryId: s.categoryId,
    religionId: s.religionId,
    religionLabel: s.religionId ? (masterMap.get(s.religionId) ?? null) : null,
    phone: s.phone,
    email: s.email,
    photoUrl: s.photoUrl,
    status: s.status,
    admissionDate: s.admissionDate,
    addresses: addressRows.map((a) => ({
      addressId: a.addressId,
      addressType: a.addressType,
      addressTypeId: a.addressTypeId,
      addressTypeLabel: a.addressTypeId
        ? (masterMap.get(a.addressTypeId) ?? a.addressType)
        : a.addressType,
      line1: a.line1,
      village: a.village,
      postOffice: a.postOffice,
      district: a.district,
      state: a.state,
      pin: a.pin,
      isActive: a.isActive === 1,
    })),
    previousEducation: eduRows.map((e) => ({
      id: e.id,
      levelId: e.levelId,
      levelLabel: e.levelId ? (masterMap.get(e.levelId) ?? null) : null,
      boardName: e.boardName,
      schoolName: e.schoolName,
      yearOfPassing: e.yearOfPassing,
      marksObtained: e.marksObtained != null ? Number(e.marksObtained) : null,
      marksTotal: e.marksTotal != null ? Number(e.marksTotal) : null,
      percentage: e.percentage != null ? Number(e.percentage) : null,
      isActive: e.isActive === 1,
    })),
    guardians: guardianRows.map((g) => ({
      guardianId: g.guardianId,
      name: g.name,
      relation: g.relation,
      relationId: g.relationId,
      relationLabel: g.relationId
        ? (masterMap.get(g.relationId) ?? g.relation)
        : g.relation,
      phone: g.phone,
      email: g.email,
      address: g.address,
      isPrimary: g.isPrimary === 1,
      isActive: g.isActive === 1,
    })),
    documents: docRows.map((d) => ({
      docId: d.docId,
      docType: d.docType,
      docTypeId: d.docTypeId,
      docTypeLabel: d.docTypeId
        ? (masterMap.get(d.docTypeId) ?? d.docType)
        : d.docType,
      maskedNumber:
        d.numberMasked ?? maskSensitiveNumber(d.numberMaskedOrEncrypted),
      hasSensitiveNumber: Boolean(
        d.numberMaskedOrEncrypted && d.numberMaskedOrEncrypted.trim().length > 0,
      ),
      fileUrl: d.fileUrl,
      verified: d.verified === 1,
      remarks: d.remarks,
      isActive: d.isActive === 1,
    })),
    healthRecords: healthRows.map((h) => ({
      healthId: h.healthId,
      checkupType: h.checkupType,
      checkupTypeId: h.checkupTypeId,
      checkupTypeLabel: h.checkupTypeId
        ? (masterMap.get(h.checkupTypeId) ?? h.checkupType)
        : h.checkupType,
      checkupDate: h.checkupDate,
      result: h.result,
      outcome: h.outcome,
      validUntil: h.validUntil,
      remarks: h.remarks,
      fileUrl: h.fileUrl,
      isActive: h.isActive === 1,
    })),
    enrollments: enrollmentRows,
    currentEnrollment,
    certificates: certRows.map((c) => ({
      requestId: c.requestId,
      certType: c.certType,
      label: c.label ?? c.certType,
      status: c.status,
      requestedOn: c.requestedOn,
      issuedOn: c.issuedOn,
    })),
    alumni: alumniRows[0] ?? null,
    docbookSections: getDocbookSections(),
  };
}

export async function getStudentByUserId(userId: number) {
  const rows = await db
    .select({ studentId: student.studentId })
    .from(student)
    .where(eq(student.userId, userId))
    .limit(1);
  if (rows.length === 0) return null;
  return getStudent(rows[0].studentId);
}

/**
 * Exported service function: single `ENROLLMENT` row joined with student,
 * batch, programme, AY, section, and `isHosteller`.
 */
export async function getEnrollment(
  enrollmentId: number,
): Promise<EnrollmentDTO | null> {
  const rows = await listEnrollments({ enrollmentId });
  return rows[0] ?? null;
}

/**
 * Exported service function: current (or most recent) `ENROLLMENT` for a
 * student, carrying the authoritative `isHosteller` flag for C11 billing.
 */
export async function getCurrentEnrollment(
  studentId: number,
): Promise<EnrollmentDTO | null> {
  const rows = await listEnrollments({ studentId });
  return rows.find((r) => r.status === "active") ?? rows[0] ?? null;
}

/**
 * Exported service function: filtered enrollments query used across C5/C6/C8/C11/C14.
 */
export async function listEnrollments(filters?: {
  enrollmentId?: number;
  studentId?: number;
  batchId?: number;
  sectionId?: number;
  ayId?: number;
  programmeId?: number;
  yearNo?: number;
  status?: string;
  isHosteller?: boolean;
}): Promise<EnrollmentDTO[]> {
  const conds = [];
  if (filters?.enrollmentId) {
    conds.push(eq(enrollment.enrollmentId, filters.enrollmentId));
  }
  if (filters?.studentId) {
    conds.push(eq(enrollment.studentId, filters.studentId));
  }
  if (filters?.batchId) {
    conds.push(eq(enrollment.batchId, filters.batchId));
  }
  if (filters?.sectionId) {
    conds.push(eq(enrollment.sectionId, filters.sectionId));
  }
  if (filters?.ayId) {
    conds.push(eq(enrollment.ayId, filters.ayId));
  }
  if (filters?.programmeId) {
    conds.push(eq(batch.programmeId, filters.programmeId));
  }
  if (filters?.yearNo) {
    conds.push(eq(enrollment.yearNo, filters.yearNo));
  }
  if (filters?.status) {
    conds.push(eq(enrollment.status, filters.status));
  }
  if (filters?.isHosteller !== undefined) {
    conds.push(eq(enrollment.isHosteller, filters.isHosteller ? 1 : 0));
  }

  const rows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: enrollment.studentId,
      studentName: student.name,
      admissionNo: student.admissionNo,
      batchId: enrollment.batchId,
      batchName: batch.name,
      programmeId: programme.programmeId,
      programmeName: programme.name,
      deptId: programme.deptId,
      ayId: enrollment.ayId,
      ayLabel: academicYear.label,
      sectionId: enrollment.sectionId,
      sectionName: section.name,
      yearNo: enrollment.yearNo,
      semesterNo: enrollment.semesterNo,
      rollNo: enrollment.rollNo,
      isHosteller: enrollment.isHosteller,
      status: enrollment.status,
      statusId: enrollment.statusId,
    })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .leftJoin(section, eq(enrollment.sectionId, section.sectionId))
    .where(conds.length > 0 ? and(...conds) : undefined)
    .orderBy(desc(enrollment.yearNo), desc(enrollment.enrollmentId));

  return rows.map((r) => ({
    ...r,
    isHosteller: r.isHosteller === 1,
  }));
}

export async function generateNextAdmissionNumber(
  programmeId?: number,
  externalTx?: Tx,
): Promise<string> {
  const runner = externalTx ?? db;
  const [pattern, existingRows, progRows] = await Promise.all([
    getSetting<string>("numbering.admission_no_pattern", "NC-{YEAR}-{SEQ4}"),
    runner
      .select({ admissionNo: student.admissionNo })
      .from(student),
    programmeId
      ? runner
          .select({ name: programme.name })
          .from(programme)
          .where(eq(programme.programmeId, programmeId))
          .limit(1)
      : Promise.resolve([]),
  ]);

  const year = new Date().getFullYear();
  const existingSet = new Set(existingRows.map((r) => r.admissionNo.toUpperCase()));
  let seq = existingRows.length + 1;
  while (seq < existingRows.length + 1000) {
    const candidate = formatAdmissionNumber(pattern, {
      year,
      seq,
      programmeName: progRows[0]?.name,
    });
    if (!existingSet.has(candidate.toUpperCase())) return candidate;
    seq += 1;
  }
  return formatAdmissionNumber(pattern, {
    year,
    seq: Date.now() % 100000,
    programmeName: progRows[0]?.name,
  });
}

export async function generateNextRollNumber(
  params: { batchId: number; sectionId?: number | null },
  externalTx?: Tx,
): Promise<string> {
  const runner = externalTx ?? db;
  const [pattern, batchRows, secRows, existingRolls] = await Promise.all([
    getSetting<string>("numbering.roll_no_pattern", "{YEAR}-{SEC}-{SEQ3}"),
    runner
      .select({
        startYear: batch.startYear,
        programmeName: programme.name,
      })
      .from(batch)
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .where(eq(batch.batchId, params.batchId))
      .limit(1),
    params.sectionId
      ? runner
          .select({ name: section.name })
          .from(section)
          .where(eq(section.sectionId, params.sectionId))
          .limit(1)
      : Promise.resolve([]),
    runner
      .select({ rollNo: enrollment.rollNo, sectionId: enrollment.sectionId })
      .from(enrollment)
      .where(eq(enrollment.batchId, params.batchId)),
  ]);

  const existingSet = new Set(
    existingRolls
      .map((r) => r.rollNo?.toUpperCase())
      .filter((r): r is string => Boolean(r)),
  );
  const startYear = batchRows[0]?.startYear ?? new Date().getFullYear();
  const progName = batchRows[0]?.programmeName;
  const secName = secRows[0]?.name ?? null;
  const sameScopeCount = existingRolls.filter((r) =>
    params.sectionId ? r.sectionId === params.sectionId : true,
  ).length;

  let seq = sameScopeCount + 1;
  while (seq < sameScopeCount + 500) {
    const candidate = formatRollNumber(pattern, {
      batchStartYear: startYear,
      sectionName: secName,
      programmeName: progName,
      seq,
    });
    if (!existingSet.has(candidate.toUpperCase())) return candidate;
    seq += 1;
  }
  return formatRollNumber(pattern, {
    batchStartYear: startYear,
    sectionName: secName,
    programmeName: progName,
    seq: Date.now() % 10000,
  });
}

export async function revealSensitiveDocumentNumber(params: {
  docId: number;
  studentId: number;
  actorUserId: number;
}): Promise<string | null> {
  const rows = await db
    .select()
    .from(studentDocument)
    .where(
      and(
        eq(studentDocument.docId, params.docId),
        eq(studentDocument.studentId, params.studentId),
      ),
    )
    .limit(1);

  if (rows.length === 0) return null;
  const doc = rows[0];
  const revealed = decryptSensitiveValue(doc.numberMaskedOrEncrypted, env.AUTH_SECRET);

  await recordAudit({
    userId: params.actorUserId,
    action: "student_document.reveal_sensitive",
    entityName: "student_document",
    entityId: params.docId,
    newValue: {
      studentId: params.studentId,
      docType: doc.docType,
    },
  });

  return revealed;
}

/** Whether `a` is the better "current" enrollment than `b`: active first, then the later year. */
export function isLaterEnrollment(
  a: Pick<EnrollmentDTO, "status" | "yearNo" | "enrollmentId">,
  b: Pick<EnrollmentDTO, "status" | "yearNo" | "enrollmentId">,
): boolean {
  const aActive = a.status === "active";
  const bActive = b.status === "active";
  if (aActive !== bActive) return aActive;
  if (a.yearNo !== b.yearNo) return a.yearNo > b.yearNo;
  return a.enrollmentId > b.enrollmentId;
}

export async function listStudentsWithEnrollments(filters?: {
  q?: string;
  programmeId?: number;
  batchId?: number;
  sectionId?: number;
  status?: string;
  isHosteller?: string; // "1" | "0" | ""
}) {
  const [allStudents, allEnrollments] = await Promise.all([
    db
      .select()
      .from(student)
      .orderBy(asc(student.name)),
    listEnrollments(),
  ]);

  // The student's current year: the active enrollment, else the latest one.
  const latestByStudent = new Map<number, EnrollmentDTO>();
  for (const en of allEnrollments) {
    const prev = latestByStudent.get(en.studentId);
    if (!prev || isLaterEnrollment(en, prev)) latestByStudent.set(en.studentId, en);
  }

  const term = (filters?.q ?? "").trim().toLowerCase();

  return allStudents
    .map((s) => ({
      student: s,
      enrollment: latestByStudent.get(s.studentId) ?? null,
    }))
    .filter(({ student: s, enrollment: en }) => {
      if (filters?.status && filters.status !== "all" && s.status !== filters.status) {
        return false;
      }
      if (filters?.programmeId && en?.programmeId !== filters.programmeId) {
        return false;
      }
      if (filters?.batchId && en?.batchId !== filters.batchId) {
        return false;
      }
      if (filters?.sectionId && en?.sectionId !== filters.sectionId) {
        return false;
      }
      if (filters?.isHosteller === "1" && !en?.isHosteller) {
        return false;
      }
      if (filters?.isHosteller === "0" && (en?.isHosteller ?? true)) {
        return false;
      }
      if (term) {
        const matches =
          s.name.toLowerCase().includes(term) ||
          s.admissionNo.toLowerCase().includes(term) ||
          (s.phone ?? "").toLowerCase().includes(term) ||
          (en?.rollNo ?? "").toLowerCase().includes(term);
        if (!matches) return false;
      }
      return true;
    });
}

// ---- Health records (student_health) -------------------------------------------
// The Students chunk owns `student_health`. The student profile and C16c
// clinical health clearance both write through these two functions.

export type NewHealthRecord = {
  studentId: number;
  checkupTypeId: number;
  checkupTypeLabel: string;
  checkupDate: string | null;
  result: string | null;
  outcome: string;
  validUntil: string | null;
  remarks: string | null;
  fileUrl: string | null;
};

export async function addStudentHealthRecord(
  input: NewHealthRecord,
  userId: number,
  auditAction = "student_health.create",
): Promise<number> {
  const [res] = await db.insert(studentHealth).values({
    studentId: input.studentId,
    checkupType: input.checkupTypeLabel,
    checkupTypeId: input.checkupTypeId,
    checkupDate: input.checkupDate,
    result: input.result,
    outcome: input.outcome,
    validUntil: input.validUntil,
    remarks: input.remarks,
    fileUrl: input.fileUrl,
    isActive: 1,
    createdBy: userId,
  });
  const healthId = Number(res.insertId);
  await recordAudit({
    userId,
    action: auditAction,
    entityName: "student_health",
    entityId: healthId,
    newValue: {
      studentId: input.studentId,
      checkupType: input.checkupTypeLabel,
      checkupDate: input.checkupDate,
      outcome: input.outcome,
      validUntil: input.validUntil,
      fileUrl: input.fileUrl,
    },
  });
  return healthId;
}

/**
 * Corrects a health record of this student. `fileUrl` null keeps the current report.
 * Returns false when the record is not theirs.
 */
export async function updateStudentHealthRecord(
  healthId: number,
  input: NewHealthRecord,
  userId: number,
): Promise<boolean> {
  const rows = await db
    .select()
    .from(studentHealth)
    .where(and(eq(studentHealth.healthId, healthId), eq(studentHealth.studentId, input.studentId)))
    .limit(1);
  const old = rows[0];
  if (!old) return false;
  const values = {
    checkupType: input.checkupTypeLabel,
    checkupTypeId: input.checkupTypeId,
    checkupDate: input.checkupDate,
    result: input.result,
    outcome: input.outcome,
    validUntil: input.validUntil,
    remarks: input.remarks,
    fileUrl: input.fileUrl ?? old.fileUrl,
  };
  await db.update(studentHealth).set(values).where(eq(studentHealth.healthId, healthId));
  await recordAudit({
    userId,
    action: "student_health.update",
    entityName: "student_health",
    entityId: healthId,
    oldValue: {
      checkupType: old.checkupType,
      checkupDate: old.checkupDate,
      result: old.result,
      outcome: old.outcome,
      validUntil: old.validUntil,
      remarks: old.remarks,
      fileUrl: old.fileUrl,
    },
    newValue: values,
  });
  return true;
}

/** Deactivates or restores a health record of this student; false when the record is not theirs. */
export async function setStudentHealthActive(params: {
  healthId: number;
  studentId: number;
  active: boolean;
  userId: number;
  auditPrefix?: string;
}): Promise<boolean> {
  const rows = await db
    .select({ isActive: studentHealth.isActive })
    .from(studentHealth)
    .where(and(eq(studentHealth.healthId, params.healthId), eq(studentHealth.studentId, params.studentId)))
    .limit(1);
  if (!rows[0]) return false;
  const next = params.active ? 1 : 0;
  if (rows[0].isActive === next) return true;
  await db.update(studentHealth).set({ isActive: next }).where(eq(studentHealth.healthId, params.healthId));
  await recordAudit({
    userId: params.userId,
    action: `${params.auditPrefix ?? "student_health"}.${params.active ? "activate" : "deactivate"}`,
    entityName: "student_health",
    entityId: params.healthId,
    oldValue: { isActive: rows[0].isActive === 1 },
    newValue: { isActive: params.active },
  });
  return true;
}
