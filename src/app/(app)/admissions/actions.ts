"use server";

import { and, count, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction } from "@/db";
import {
  admissionApplication,
  applicationDocument,
  batch,
  enrollment,
  guardian,
  previousEducation,
  academicYear,
  programme,
  role,
  section,
  student,
  studentAddress,
  studentDocument,
  studentHealth,
} from "@/db/schema";
import { readBatchStates } from "@/lib/batch-states";
import {
  canAdmitFromStatus,
  normaliseName,
  validateStatusChange,
} from "@/lib/admission-rules";
import { parseDraft } from "@/lib/application-draft";
import {
  findDuplicateApplication,
  getApplicationDocReadiness,
} from "@/lib/admissions";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import {
  batchInScope,
  getBatchScope,
  NOT_YOUR_BATCH,
  SECTION_COORDINATE,
} from "@/lib/batch-coordination";
import { SectionAssignError, setEnrollmentSections, type SectionMove } from "@/lib/batch-sections";
import { isDuplicate, isForeignKeyError } from "@/lib/db-errors";
import { env } from "@/lib/env";
import { getMaster, resolveBloodGroup } from "@/lib/masters";
import { dispatchOutboxIds } from "@/lib/messaging/outbox";
import {
  DOCUMENT_MIME_TYPES,
  isUploadFile,
  saveUploadedFile,
} from "@/lib/storage";
import { setStudentHandoffCreds } from "@/lib/student-handoff";
import { tryAutoAssignDefaultFeePlanForEnrollment } from "@/lib/billing";
import { type BatchKey, duplicateBatchProblem } from "@/lib/batch-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { createLeaveBalances } from "@/lib/student-leave";
import {
  computeEducationPercentage,
  encryptSensitiveValue,
  generateNextAdmissionNumber,
  generateNextRollNumber,
  maskSensitiveNumber,
} from "@/lib/students";
import { createUserAccount } from "@/lib/users/create-user-account";

function sanitizeReturnTo(
  raw: FormDataEntryValue | null,
  fallback = "/admissions/applications",
): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (s.startsWith("/admissions") || s.startsWith("/students")) return s;
  return fallback;
}

function redirectWith(
  path: string,
  kind: "error" | "notice",
  message: string,
): never {
  const clean = path
    .replace(/[?&](error|notice)=[^&]*/g, "")
    .replace(/\?&/, "?")
    .replace(/\?$/, "");
  const sep = clean.includes("?") ? "&" : "?";
  redirect(`${clean}${sep}${kind}=${encodeURIComponent(message)}`);
}

function err(path: string, message: string): never {
  redirectWith(path, "error", message);
}

function ok(path: string, message: string): never {
  redirectWith(path, "notice", message);
}

function emptyToNull(value: FormDataEntryValue | string | null | undefined): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

// ---- Batches & Sections (preserved from C2) --------------------------------

/** Every batch, in the shape the duplicate check uses. */
async function batchKeys(): Promise<BatchKey[]> {
  const rows = await db
    .select({
      batchId: batch.batchId,
      programmeId: batch.programmeId,
      startYear: batch.startYear,
      name: batch.name,
      isActive: batch.isActive,
    })
    .from(batch);
  return rows.map((r) => ({ ...r, startYear: Number(r.startYear), isActive: r.isActive === 1 }));
}

const batchSchema = z.object({
  programmeId: z.coerce.number(),
  name: z.string().trim().min(1).max(150),
  startYear: z.coerce.number().int().min(2000).max(2100),
  endYear: z.coerce.number().int().min(2000).max(2100),
  coordinatorStaffId: z.string().trim().optional(),
});

export async function createBatch(formData: FormData): Promise<void> {
  const session = await requirePermission("student.batch.add");
  const parsed = batchSchema.safeParse({
    programmeId: formData.get("programmeId"),
    name: formData.get("name"),
    startYear: formData.get("startYear"),
    endYear: formData.get("endYear"),
    coordinatorStaffId: formData.get("coordinatorStaffId") ?? "",
  });
  if (!parsed.success) {
    err("/admissions/batches", "Please check the batch details.");
  }
  if (parsed.data.endYear < parsed.data.startYear) {
    err("/admissions/batches", "End year cannot be before start year.");
  }
  const dup = duplicateBatchProblem(await batchKeys(), {
    programmeId: parsed.data.programmeId,
    startYear: parsed.data.startYear,
  });
  if (dup) err("/admissions/batches", dup);

  const coordinator = parsed.data.coordinatorStaffId
    ? Number(parsed.data.coordinatorStaffId)
    : null;

  try {
    const result = await db.insert(batch).values({
      programmeId: parsed.data.programmeId,
      name: parsed.data.name,
      startYear: parsed.data.startYear,
      endYear: parsed.data.endYear,
      coordinatorStaffId: coordinator,
    });
    await recordAudit({
      userId: session.userId,
      action: "batch.create",
      entityName: "batch",
      entityId: Number(result[0].insertId),
      newValue: parsed.data,
    });
  } catch (error) {
    if (isDuplicate(error)) err("/admissions/batches", "That batch already exists.");
    throw error;
  }

  revalidatePath("/admissions/batches");
  revalidatePath("/core/structure");
  ok("/admissions/batches", `Batch ${parsed.data.name} added.`);
}

export async function updateBatch(formData: FormData): Promise<void> {
  const session = await requirePermission("student.batch.edit");
  const batchId = Number(formData.get("batchId"));
  const name = String(formData.get("name") ?? "").trim();
  const startYear = Number(formData.get("startYear"));
  const endYear = Number(formData.get("endYear"));
  const coordRaw = String(formData.get("coordinatorStaffId") ?? "").trim();
  const coordinatorStaffId = coordRaw ? Number(coordRaw) : null;

  if (!batchId || !name || !startYear || !endYear || endYear < startYear) {
    err("/admissions/batches", "Check batch name and start/end years.");
  }

  const existing = await db.select().from(batch).where(eq(batch.batchId, batchId)).limit(1);
  if (existing.length === 0) err("/admissions/batches", "Batch not found.");
  const dup = duplicateBatchProblem(await batchKeys(), {
    programmeId: existing[0].programmeId,
    startYear,
    batchId,
  });
  if (dup) err("/admissions/batches", dup);

  await db
    .update(batch)
    .set({ name, startYear, endYear, coordinatorStaffId })
    .where(eq(batch.batchId, batchId));

  await recordAudit({
    userId: session.userId,
    action: "batch.update",
    entityName: "batch",
    entityId: batchId,
    oldValue: existing[0],
    newValue: { name, startYear, endYear, coordinatorStaffId },
  });

  revalidatePath("/admissions/batches");
  revalidatePath("/core/structure");
  ok("/admissions/batches", `${name} saved.`);
}

export async function toggleBatchActive(formData: FormData): Promise<void> {
  const session = await requirePermission("student.batch.deactivate");
  const batchId = Number(formData.get("batchId"));
  const isActive = Number(formData.get("isActive")) === 1 ? 1 : 0;
  if (!batchId) err("/admissions/batches", "Missing batch id.");

  const existing = await db.select().from(batch).where(eq(batch.batchId, batchId)).limit(1);
  if (existing.length === 0) err("/admissions/batches", "Batch not found.");

  if (isActive === 1) {
    const dup = duplicateBatchProblem(await batchKeys(), {
      programmeId: existing[0].programmeId,
      startYear: Number(existing[0].startYear),
      batchId,
      reopening: true,
    });
    if (dup) err("/admissions/batches", dup);
  }

  if (isActive === 0) {
    const [activeSections] = await db
      .select({ v: count() })
      .from(section)
      .where(and(eq(section.batchId, batchId), eq(section.isActive, 1)));
    if (Number(activeSections.v) > 0) {
      err("/admissions/batches", "Switch the batch's sections off first.");
    }
    // Switching off is for a batch made by mistake; a finished one passes out by itself.
    const now = (await readBatchStates(db, batchId)).get(batchId);
    if (now && now.students > 0) {
      err("/admissions/batches", "A batch with students can't be switched off.");
    }
    if (now && now.completed > 0) {
      err("/admissions/batches", "Students have completed their course in this batch, so it can't be switched off.");
    }
  }

  await db.update(batch).set({ isActive }).where(eq(batch.batchId, batchId));
  await recordAudit({
    userId: session.userId,
    action: isActive ? "batch.activate" : "batch.deactivate",
    entityName: "batch",
    entityId: batchId,
    oldValue: { isActive: existing[0].isActive },
    newValue: { isActive },
  });

  revalidatePath("/admissions/batches");
  revalidatePath("/core/structure");
  ok("/admissions/batches", `${existing[0].name} switched ${isActive ? "on" : "off"}.`);
}

const sectionSchema = z.object({
  batchId: z.coerce.number(),
  name: z.string().trim().min(1).max(50),
  capacity: z.coerce.number().int().min(0),
});

/** Sections of a batch: anyone holding `anyPermission`, or the batch's coordinator. */
async function requireSectionManager(anyPermission: string) {
  const session = await requireAnyPermission([anyPermission, SECTION_COORDINATE]);
  const scope = await getBatchScope(session, { any: anyPermission, own: SECTION_COORDINATE });
  return { session, mayManage: (batchId: number) => batchInScope(scope, batchId) };
}

export async function createSection(formData: FormData): Promise<void> {
  const { session, mayManage } = await requireSectionManager("student.batch.add");
  const parsed = sectionSchema.safeParse({
    batchId: formData.get("batchId"),
    name: formData.get("name"),
    capacity: formData.get("capacity") || "0",
  });
  if (!parsed.success) err("/admissions/batches", "Please check the section details.");
  if (!mayManage(parsed.data.batchId)) err("/admissions/batches", NOT_YOUR_BATCH);

  try {
    const result = await db.insert(section).values(parsed.data);
    await recordAudit({
      userId: session.userId,
      action: "section.create",
      entityName: "section",
      entityId: Number(result[0].insertId),
      newValue: parsed.data,
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err("/admissions/batches", "A section with that name already exists in this batch.");
    }
    throw error;
  }

  revalidatePath("/admissions/batches");
  ok("/admissions/batches", `Section ${parsed.data.name} added.`);
}

export async function updateSection(formData: FormData): Promise<void> {
  const { session, mayManage } = await requireSectionManager("student.batch.edit");
  const sectionId = Number(formData.get("sectionId"));
  const name = String(formData.get("name") ?? "").trim();
  const capacity = Number(formData.get("capacity") || 0);
  if (!sectionId || !name || !Number.isFinite(capacity) || capacity < 0) {
    err("/admissions/batches", "Check section name and capacity.");
  }

  const existing = await db.select().from(section).where(eq(section.sectionId, sectionId)).limit(1);
  if (existing.length === 0) err("/admissions/batches", "Section not found.");
  if (!mayManage(existing[0].batchId)) err("/admissions/batches", NOT_YOUR_BATCH);

  try {
    await db
      .update(section)
      .set({ name, capacity: Math.trunc(capacity) })
      .where(eq(section.sectionId, sectionId));

    await recordAudit({
      userId: session.userId,
      action: "section.update",
      entityName: "section",
      entityId: sectionId,
      oldValue: existing[0],
      newValue: { name, capacity: Math.trunc(capacity) },
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err("/admissions/batches", "A section with that name already exists in this batch.");
    }
    throw error;
  }

  revalidatePath("/admissions/batches");
  revalidatePath("/core/structure");
  ok("/admissions/batches", `Section ${name} saved.`);
}

export async function toggleSectionActive(formData: FormData): Promise<void> {
  const { session, mayManage } = await requireSectionManager("student.batch.deactivate");
  const sectionId = Number(formData.get("sectionId"));
  const isActive = Number(formData.get("isActive")) === 1 ? 1 : 0;
  if (!sectionId) err("/admissions/batches", "Missing section id.");

  const existing = await db.select().from(section).where(eq(section.sectionId, sectionId)).limit(1);
  if (existing.length === 0) err("/admissions/batches", "Section not found.");
  if (!mayManage(existing[0].batchId)) err("/admissions/batches", NOT_YOUR_BATCH);

  if (isActive === 0) {
    const [activeEnrolls] = await db
      .select({ v: count() })
      .from(enrollment)
      .where(and(eq(enrollment.sectionId, sectionId), eq(enrollment.status, "active")));
    if (Number(activeEnrolls.v) > 0) {
      err("/admissions/batches", "Cannot deactivate a section that still has active enrollments.");
    }
  }

  await db.update(section).set({ isActive }).where(eq(section.sectionId, sectionId));
  await recordAudit({
    userId: session.userId,
    action: isActive ? "section.activate" : "section.deactivate",
    entityName: "section",
    entityId: sectionId,
    oldValue: { isActive: existing[0].isActive },
    newValue: { isActive },
  });

  revalidatePath("/admissions/batches");
  revalidatePath("/core/structure");
  ok("/admissions/batches", `Section ${existing[0].name} switched ${isActive ? "on" : "off"}.`);
}


/** Places a batch's active students in its sections (fields `from_<enrollmentId>` and `section_<enrollmentId>`). */
export async function assignEnrollmentSections(formData: FormData): Promise<void> {
  const { session, mayManage } = await requireSectionManager("student.batch.edit");
  const batchId = Number(formData.get("batchId"));
  if (!Number.isInteger(batchId) || batchId <= 0) err("/admissions/batches", "Missing batch.");
  if (!mayManage(batchId)) err("/admissions/batches", NOT_YOUR_BATCH);

  const moves: SectionMove[] = [];
  for (const key of formData.keys()) {
    const m = /^section_(\d+)$/.exec(key);
    if (!m) continue;
    moves.push({
      enrollmentId: Number(m[1]),
      fromSectionId: Number(formData.get(`from_${m[1]}`)) || null,
      toSectionId: Number(formData.get(key)) || null,
    });
  }

  let moved = 0;
  try {
    ({ moved } = await setEnrollmentSections({ batchId, moves, actorUserId: session.userId }));
  } catch (e) {
    if (e instanceof SectionAssignError) err("/admissions/batches", e.message);
    throw e;
  }

  revalidatePath("/admissions/batches");
  revalidatePath("/students/directory");
  revalidatePath("/attendance/take");
  const notice = moved ? `Moved ${moved} student${moved === 1 ? "" : "s"}.` : "No changes.";
  redirect(`/admissions/batches?notice=${encodeURIComponent(notice)}#batch-${batchId}`);
}
// ---- Applications (C5 Multi-step Wizard + Doc Verification) ----------------

type WizardPayload = {
  programmeId?: string | number;
  ayId?: string | number;
  applicantName?: string;
  fatherName?: string;
  motherName?: string;
  dob?: string;
  gender?: string;
  bloodGroup?: string;
  phone?: string;
  email?: string;
  categoryId?: string | number;
  religionId?: string | number;
  qualification?: string;
  entranceScore?: string | number;
  isHosteller?: boolean;
  appliedOn?: string;
  remarks?: string;
  photoUrl?: string;
  addresses?: Array<{
    addressTypeId?: string;
    line1?: string;
    village?: string;
    postOffice?: string;
    district?: string;
    state?: string;
    pin?: string;
  }>;
  guardians?: Array<{
    name?: string;
    relationId?: string;
    phone?: string;
    email?: string;
    address?: string;
    isPrimary?: boolean;
  }>;
  previousEducation?: Array<{
    levelId?: string;
    boardName?: string;
    schoolName?: string;
    yearOfPassing?: string;
    marksObtained?: string;
    marksTotal?: string;
    percentage?: string;
  }>;
  documents?: Array<{
    docTypeId?: string;
    fileUrl?: string;
    documentNumber?: string;
  }>;
};

export async function createApplication(formData: FormData): Promise<void> {
  const session = await requirePermission("student.application.add");
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    "/admissions/applications/new",
  );

  const payloadRaw = formData.get("payloadJson");
  let payload: WizardPayload = {};
  if (typeof payloadRaw === "string" && payloadRaw.trim()) {
    try {
      payload = JSON.parse(payloadRaw) as WizardPayload;
    } catch {
      err(returnTo, "Invalid application form payload.");
    }
  } else {
    payload = {
      programmeId: String(formData.get("programmeId") ?? ""),
      ayId: String(formData.get("ayId") ?? ""),
      applicantName: String(formData.get("applicantName") ?? ""),
      fatherName: String(formData.get("fatherName") ?? ""),
      motherName: String(formData.get("motherName") ?? ""),
      dob: String(formData.get("dob") ?? ""),
      gender: String(formData.get("gender") ?? ""),
      bloodGroup: String(formData.get("bloodGroup") ?? ""),
      phone: String(formData.get("phone") ?? ""),
      email: String(formData.get("email") ?? ""),
      categoryId: String(formData.get("categoryId") ?? ""),
      religionId: String(formData.get("religionId") ?? ""),
      qualification: String(formData.get("qualification") ?? ""),
      entranceScore: String(formData.get("entranceScore") ?? ""),
      isHosteller: formData.get("isHosteller") === "1",
      appliedOn: String(formData.get("appliedOn") ?? ""),
      remarks: String(formData.get("remarks") ?? ""),
      photoUrl: String(formData.get("photoUrl") ?? ""),
    };
  }

  const applicantName = String(payload.applicantName ?? "").trim();
  const programmeId = Number(payload.programmeId);
  const ayId = Number(payload.ayId);
  const appliedOn = emptyToNull(String(payload.appliedOn ?? "")) ?? todayKolkataIso();

  if (!applicantName || !programmeId || !ayId) {
    err(returnTo, "Applicant name, programme, and academic year are required.");
  }

  const [progRows, ayRows] = await Promise.all([
    db
      .select({ isActive: programme.isActive })
      .from(programme)
      .where(eq(programme.programmeId, programmeId))
      .limit(1),
    db
      .select({ ayId: academicYear.ayId })
      .from(academicYear)
      .where(eq(academicYear.ayId, ayId))
      .limit(1),
  ]);
  if (progRows.length === 0 || progRows[0].isActive !== 1) {
    err(returnTo, "The selected programme is not active.");
  }
  if (ayRows.length === 0) err(returnTo, "The selected academic year does not exist.");

  // Same person applying twice to the same programme and year.
  const duplicateId = await findDuplicateApplication(programmeId, ayId, {
    name: applicantName,
    dob: emptyToNull(payload.dob),
    phone: emptyToNull(payload.phone),
  });
  if (duplicateId) {
    err(
      returnTo,
      `${applicantName} has already applied for this programme and year (application #${duplicateId}).`,
    );
  }

  const [appStatuses, docTypes] = await Promise.all([
    getMaster("application_status"),
    getMaster("document_type"),
  ]);

  const appliedStatus = appStatuses.find((s) => s.code === "applied");

  const docTypeMap = new Map(docTypes.map((d) => [d.valueId, d]));

  const cleanAddresses = (payload.addresses ?? []).filter(
    (a) =>
      a.line1?.trim() ||
      a.village?.trim() ||
      a.district?.trim() ||
      a.pin?.trim(),
  );
  const cleanGuardians = (payload.guardians ?? []).filter((g) => g.name?.trim());
  const cleanEdu = (payload.previousEducation ?? []).filter((e) =>
    e.schoolName?.trim(),
  );
  const cleanDocs = (payload.documents ?? []).filter(
    (d) =>
      (d.docTypeId && d.fileUrl?.trim()) ||
      (d.docTypeId && d.documentNumber?.trim()),
  );

  const entranceScoreNum =
    payload.entranceScore !== undefined && String(payload.entranceScore).trim() !== ""
      ? Number(payload.entranceScore)
      : null;
  const blood = await resolveBloodGroup(payload.bloodGroup);
  if (!blood.ok) err(returnTo, blood.error);

  const newAppId = await withTransaction(async (tx) => {
    const [res] = await tx.insert(admissionApplication).values({
      programmeId,
      ayId,
      applicantName,
      fatherName: emptyToNull(payload.fatherName),
      motherName: emptyToNull(payload.motherName),
      dob: emptyToNull(payload.dob),
      gender: emptyToNull(payload.gender),
      genderId: null,
      bloodGroup: blood.bloodGroup,
      phone: emptyToNull(payload.phone),
      email: emptyToNull(payload.email),
      categoryId: payload.categoryId ? Number(payload.categoryId) : null,
      religionId: payload.religionId ? Number(payload.religionId) : null,
      qualification: emptyToNull(payload.qualification),
      entranceScore:
        entranceScoreNum != null && Number.isFinite(entranceScoreNum)
          ? entranceScoreNum.toFixed(2)
          : null,
      photoUrl: emptyToNull(payload.photoUrl),
      isHosteller: payload.isHosteller ? 1 : 0,
      status: "applied",
      statusId: appliedStatus?.valueId ?? null,
      appliedOn,
      remarks: emptyToNull(payload.remarks),
      draftData: {
        addresses: cleanAddresses,
        guardians: cleanGuardians,
        previousEducation: cleanEdu,
      },
      createdBy: session.userId,
    });
    const applicationId = Number(res.insertId);

    for (const doc of cleanDocs) {
      const dtId = Number(doc.docTypeId);
      const dtMaster = docTypeMap.get(dtId);
      const rawNum = emptyToNull(doc.documentNumber);
      await tx.insert(applicationDocument).values({
        applicationId,
        docType: dtMaster?.label ?? "Document",
        docTypeId: dtMaster?.valueId ?? (dtId || null),
        fileUrl: emptyToNull(doc.fileUrl),
        documentNumberEnc: rawNum
          ? encryptSensitiveValue(rawNum, env.AUTH_SECRET)
          : null,
        documentNumberMasked: rawNum ? maskSensitiveNumber(rawNum) : null,
        verified: 0,
        isActive: 1,
        createdBy: session.userId,
      });
    }

    await recordAudit(
      {
        userId: session.userId,
        action: "application.create",
        entityName: "admission_application",
        entityId: applicationId,
        newValue: {
          applicantName,
          programmeId,
          isHosteller: Boolean(payload.isHosteller),
          addressesCount: cleanAddresses.length,
          educationCount: cleanEdu.length,
          docsCount: cleanDocs.length,
        },
      },
      tx,
    );

    return applicationId;
  });

  revalidatePath("/admissions/applications");
  ok(
    `/admissions/applications/${newAppId}`,
    `Application #${newAppId} created for ${applicantName}.`,
  );
}

export async function setApplicationStatus(formData: FormData): Promise<void> {
  const session = await requirePermission("student.application.edit");
  const id = Number(formData.get("id"));
  const status = String(formData.get("status") ?? "").trim();
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/admissions/applications/${id}`,
  );
  if (!id) err(returnTo, "Missing application id.");

  const rows = await db
    .select({ status: admissionApplication.status })
    .from(admissionApplication)
    .where(eq(admissionApplication.applicationId, id))
    .limit(1);
  if (rows.length === 0) err(returnTo, "Application not found.");
  const from = rows[0].status;

  const problem = validateStatusChange(from, status);
  if (problem) err(returnTo, problem);

  const admitted = await db
    .select({ studentId: student.studentId })
    .from(student)
    .where(eq(student.applicationId, id))
    .limit(1);
  if (admitted.length > 0) {
    err(returnTo, "This application has already been admitted; its status can no longer change.");
  }
  if (from === status) ok(returnTo, `Application is already '${status}'.`);

  const statuses = await getMaster("application_status");
  const matchedStatus = statuses.find((s) => s.code === status);

  await withTransaction(async (tx) => {
    await tx
      .update(admissionApplication)
      .set({ status, statusId: matchedStatus?.valueId ?? null })
      .where(eq(admissionApplication.applicationId, id));
    await recordAudit(
      {
        userId: session.userId,
        action: `application.${status}`,
        entityName: "admission_application",
        entityId: id,
        oldValue: { status: from },
        newValue: { status },
      },
      tx,
    );
  });

  revalidatePath(`/admissions/applications/${id}`);
  revalidatePath("/admissions/applications");
  ok(returnTo, `Application status updated to '${status}'.`);
}

export async function addApplicationDocument(formData: FormData): Promise<void> {
  const session = await requirePermission("student.application.edit");
  const applicationId = Number(formData.get("applicationId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/admissions/applications/${applicationId}`,
  );
  const docTypeIdRaw = formData.get("docTypeId");
  const docTypeId = docTypeIdRaw ? Number(docTypeIdRaw) : 0;

  if (!applicationId || !docTypeId) {
    err(returnTo, "Application ID and document type are required.");
  }

  const appRows = await db
    .select({ status: admissionApplication.status })
    .from(admissionApplication)
    .where(eq(admissionApplication.applicationId, applicationId))
    .limit(1);
  if (appRows.length === 0) err(returnTo, "Application not found.");
  if (appRows[0].status === "admitted") {
    err(returnTo, "This applicant has been admitted. Add documents on the student's record.");
  }

  const docTypes = await getMaster("document_type");
  const matchedType = docTypes.find((d) => d.valueId === docTypeId);
  if (!matchedType) err(returnTo, "Invalid document type master selection.");

  let fileUrl: string | null = emptyToNull(formData.get("fileUrl"));
  const docFile = formData.get("docFile");
  if (isUploadFile(docFile)) {
    try {
      fileUrl = await saveUploadedFile({
        file: docFile,
        subdir: "applications",
        allowedMimeTypes: DOCUMENT_MIME_TYPES,
      });
    } catch (e) {
      err(returnTo, e instanceof Error ? e.message : "Document upload failed.");
    }
  }

  const rawNum = emptyToNull(formData.get("documentNumber"));

  const [res] = await db.insert(applicationDocument).values({
    applicationId,
    docType: matchedType.label,
    docTypeId: matchedType.valueId,
    fileUrl,
    documentNumberEnc: rawNum
      ? encryptSensitiveValue(rawNum, env.AUTH_SECRET)
      : null,
    documentNumberMasked: rawNum ? maskSensitiveNumber(rawNum) : null,
    verified: 0,
    remark: emptyToNull(formData.get("remark")),
    isActive: 1,
    createdBy: session.userId,
  });

  await recordAudit({
    userId: session.userId,
    action: "application_document.create",
    entityName: "application_document",
    entityId: Number(res.insertId),
    newValue: { applicationId, docType: matchedType.label },
  });

  revalidatePath(`/admissions/applications/${applicationId}`);
  ok(returnTo, `Added document '${matchedType.label}'.`);
}

// ---- Admit student (Full Docbook Transfer + Roll/Admission Gen + Creds) ----

const admitSchema = z.object({
  applicationId: z.coerce.number(),
  admissionNo: z.string().trim().max(50).optional(),
  name: z.string().trim().min(1, "Name is required").max(255),
  fatherName: z.string().trim().max(255).optional(),
  motherName: z.string().trim().max(255).optional(),
  gender: z.string().trim().max(20).optional(),
  dob: z.string().optional(),
  bloodGroup: z.string().trim().max(5).optional(),
  categoryId: z.string().trim().optional(),
  religionId: z.string().trim().optional(),
  phone: z.string().trim().max(20).optional(),
  email: z.string().trim().max(255).optional(),
  councilEnrollmentNo: z.string().trim().max(100).optional(),
  batchId: z.coerce.number(),
  sectionId: z.string().trim().optional(),
  rollNo: z.string().trim().max(50).optional(),
  isHosteller: z.boolean(),
  createLogin: z.boolean(),
  guardianName: z.string().trim().max(255).optional(),
  guardianRelationId: z.string().trim().optional(),
  guardianPhone: z.string().trim().max(20).optional(),
  guardianEmail: z.string().trim().max(255).optional(),
  guardianAddress: z.string().trim().max(500).optional(),
});

export async function admitStudent(formData: FormData): Promise<void> {
  const session = await requirePermission("student.admit");
  const applicationId = Number(formData.get("applicationId"));
  const returnTo = `/admissions/applications/${applicationId}`;

  const parsed = admitSchema.safeParse({
    applicationId,
    admissionNo: String(formData.get("admissionNo") ?? ""),
    name: formData.get("name"),
    fatherName: String(formData.get("fatherName") ?? ""),
    motherName: String(formData.get("motherName") ?? ""),
    gender: String(formData.get("gender") ?? ""),
    dob: String(formData.get("dob") ?? ""),
    bloodGroup: String(formData.get("bloodGroup") ?? ""),
    categoryId: String(formData.get("categoryId") ?? ""),
    religionId: String(formData.get("religionId") ?? ""),
    phone: String(formData.get("phone") ?? ""),
    email: String(formData.get("email") ?? ""),
    councilEnrollmentNo: String(formData.get("councilEnrollmentNo") ?? ""),
    batchId: formData.get("batchId"),
    sectionId: String(formData.get("sectionId") ?? ""),
    rollNo: String(formData.get("rollNo") ?? ""),
    isHosteller: formData.get("isHosteller") === "1",
    createLogin:
      formData.get("createLogin") === "1" || formData.get("createLogin") === "on",
    guardianName: String(formData.get("guardianName") ?? ""),
    guardianRelationId: String(formData.get("guardianRelationId") ?? ""),
    guardianPhone: String(formData.get("guardianPhone") ?? ""),
    guardianEmail: String(formData.get("guardianEmail") ?? ""),
    guardianAddress: String(formData.get("guardianAddress") ?? ""),
  });

  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Please check the admission details.");
  }

  const data = parsed.data;
  const sectionId = data.sectionId ? Number(data.sectionId) : null;
  const blood = await resolveBloodGroup(data.bloodGroup);
  if (!blood.ok) err(returnTo, blood.error);

  const [
    studentRoleRows,
    categories,
    relations,
    enrollmentStatuses,
    appStatuses,
    bloodGroups,
  ] = await Promise.all([
    db.select().from(role).where(eq(role.name, "Student")).limit(1),
    getMaster("category"),
    getMaster("relation"),
    getMaster("enrollment_status"),
    getMaster("application_status"),
    getMaster("blood_group"),
  ]);

  if (studentRoleRows.length === 0) {
    err(returnTo, "The 'Student' role is missing — run db:seed first.");
  }
  const studentRoleId = studentRoleRows[0].roleId;

  const activeEnrollmentStatus = enrollmentStatuses.find((s) => s.code === "active");
  const admittedAppStatus = appStatuses.find((s) => s.code === "admitted");

  let newStudentId: number | null = null;
  let feeInvoiceCreated = false;
  let accountOutboxIdToSend: number | null = null;
  let handoffCreds: { username: string; tempPassword: string; emailSent: boolean } | null =
    null;

  try {
    const admitRes = await withTransaction(async (tx) => {
      // Lock the application row: a double submit or a second officer waits
      // here, then sees the student created by the first.
      const apps = await tx
        .select()
        .from(admissionApplication)
        .where(eq(admissionApplication.applicationId, data.applicationId))
        .limit(1)
        .for("update");
      if (apps.length === 0) throw new Error("ADMIT_NOT_FOUND");
      const appRow = apps[0];
      const programmeId = appRow.programmeId;
      // The enrollment year is the year applied for, never a form choice.
      const ayId = appRow.ayId;

      const existingForApp = await tx
        .select({ studentId: student.studentId })
        .from(student)
        .where(eq(student.applicationId, data.applicationId))
        .limit(1);
      if (existingForApp.length > 0 || appRow.status === "admitted") {
        throw new Error("ADMIT_ALREADY_DONE");
      }
      if (!canAdmitFromStatus(appRow.status)) {
        throw new Error(`ADMIT_NOT_SHORTLISTED:${appRow.status}`);
      }

      const readiness = await getApplicationDocReadiness(data.applicationId, programmeId, tx);
      if (!readiness.ready) {
        const parts: string[] = [];
        const names = (groups: string[][]) =>
          groups.map((g) => g.map(readiness.labelOf).join(" or ")).join(", ");
        if (readiness.missing.length) parts.push(`missing: ${names(readiness.missing)}`);
        if (readiness.unverifiedRequired.length) {
          parts.push(`not verified: ${names(readiness.unverifiedRequired)}`);
        }
        if (readiness.pendingCount) {
          parts.push(`${readiness.pendingCount} document(s) still pending verification`);
        }
        throw new Error(`ADMIT_DOCS_NOT_READY:Documents are not ready (${parts.join("; ")}).`);
      }

      const batchRows = await tx
        .select()
        .from(batch)
        .where(eq(batch.batchId, data.batchId))
        .limit(1);
      if (batchRows.length === 0) throw new Error("ADMIT_BAD_BATCH");
      if (batchRows[0].programmeId !== programmeId) {
        throw new Error("ADMIT_BATCH_MISMATCH");
      }
      if ((await readBatchStates(tx, data.batchId)).get(data.batchId)?.state !== "current") {
        throw new Error("ADMIT_BATCH_CLOSED");
      }

      // Locking the programme row serialises admissions per programme, so two
      // officers cannot both take the last section place or the same number.
      await tx
        .select({ programmeId: programme.programmeId })
        .from(programme)
        .where(eq(programme.programmeId, programmeId))
        .limit(1)
        .for("update");

      if (sectionId) {
        const sectionRows = await tx
          .select()
          .from(section)
          .where(eq(section.sectionId, sectionId))
          .limit(1);
        if (sectionRows.length === 0) throw new Error("ADMIT_BAD_SECTION");
        if (sectionRows[0].batchId !== data.batchId) {
          throw new Error("ADMIT_SECTION_MISMATCH");
        }

        const capacity = sectionRows[0].capacity;
        if (capacity > 0) {
          const [occupied] = await tx
            .select({ value: count() })
            .from(enrollment)
            .where(
              and(eq(enrollment.sectionId, sectionId), eq(enrollment.status, "active")),
            );
          if (occupied.value >= capacity) {
            throw new Error("ADMIT_SECTION_FULL");
          }
        }
      }

      const admissionNo =
        emptyToNull(data.admissionNo) ??
        (await generateNextAdmissionNumber(programmeId, tx));
      const rollNo =
        emptyToNull(data.rollNo) ??
        (await generateNextRollNumber({ batchId: data.batchId, sectionId }, tx));

      const email = emptyToNull(data.email) ?? emptyToNull(appRow.email);
      const phone = emptyToNull(data.phone) ?? emptyToNull(appRow.phone);

      let userId: number | null = null;
      let accountOutboxId: number | null = null;
      if (data.createLogin) {
        const account = await createUserAccount(
          {
            email,
            phone,
            name: data.name,
            roleIds: [studentRoleId],
            actorUserId: session.userId,
            sendCredentialsEmail: Boolean(email),
          },
          tx,
        );
        userId = account.userId;
        accountOutboxId = account.outboxId;
        handoffCreds = {
          username: account.username,
          tempPassword: account.tempPassword,
          emailSent: Boolean(account.outboxId),
        };
      }

      const catId = data.categoryId ? Number(data.categoryId) : appRow.categoryId;
      const catMaster = catId ? categories.find((x) => x.valueId === catId) : null;

      const relId = data.religionId ? Number(data.religionId) : appRow.religionId;

      const [studentResult] = await tx.insert(student).values({
        userId,
        applicationId: data.applicationId,
        admissionNo,
        councilEnrollmentNo: emptyToNull(data.councilEnrollmentNo),
        name: data.name,
        fatherName: emptyToNull(data.fatherName) ?? appRow.fatherName,
        motherName: emptyToNull(data.motherName) ?? appRow.motherName,
        gender: emptyToNull(data.gender) ?? appRow.gender,
        genderId: null,
        dob: emptyToNull(data.dob) ?? appRow.dob,
        bloodGroup: blood.bloodGroup ?? appRow.bloodGroup,
        bloodGroupId:
          blood.bloodGroupId ??
          bloodGroups.find((b) => b.label === appRow.bloodGroup)?.valueId ??
          null,
        category: catMaster?.label ?? null,
        categoryId: catMaster?.valueId ?? null,
        religionId: relId ?? null,
        phone,
        email,
        photoUrl: appRow.photoUrl,
        status: "active",
        admissionDate: todayKolkataIso(),
        createdBy: session.userId,
      });
      const studentId = Number(studentResult.insertId);

      // Copy structured docbook draft entries (addresses, previous studies, guardians)
      const draft = parseDraft(appRow.draftData);

      for (const addr of draft.addresses ?? []) {
        if (!addr.line1 && !addr.village && !addr.district && !addr.pin) continue;
        await tx.insert(studentAddress).values({
          studentId,
          addressTypeId: addr.addressTypeId ? Number(addr.addressTypeId) : null,
          line1: emptyToNull(addr.line1),
          village: emptyToNull(addr.village),
          postOffice: emptyToNull(addr.postOffice),
          district: emptyToNull(addr.district),
          state: emptyToNull(addr.state),
          pin: emptyToNull(addr.pin),
          isActive: 1,
          createdBy: session.userId,
        });
      }

      for (const edu of draft.previousEducation ?? []) {
        if (!edu.schoolName?.trim()) continue;
        const obt = edu.marksObtained ? Number(edu.marksObtained) : null;
        const tot = edu.marksTotal ? Number(edu.marksTotal) : null;
        const expPct = edu.percentage ? Number(edu.percentage) : null;
        const pct = computeEducationPercentage(obt, tot, expPct);
        await tx.insert(previousEducation).values({
          studentId,
          levelId: edu.levelId ? Number(edu.levelId) : null,
          boardName: edu.boardName?.trim() ?? null,
          schoolName: edu.schoolName.trim(),
          yearOfPassing: edu.yearOfPassing ? Number(edu.yearOfPassing) : null,
          marksObtained: obt != null ? obt.toFixed(2) : null,
          marksTotal: tot != null ? tot.toFixed(2) : null,
          percentage: pct != null ? pct.toFixed(2) : null,
          isActive: 1,
          createdBy: session.userId,
        });
      }

      const draftGuardians = (draft.guardians ?? []).filter((g) => g.name?.trim());
      const hasDraftPrimary = draftGuardians.some((g) => g.isPrimary);
      for (const [idx, g] of draftGuardians.entries()) {
        const rId = g.relationId ? Number(g.relationId) : null;
        const rMaster = rId ? relations.find((r) => r.valueId === rId) : null;
        await tx.insert(guardian).values({
          studentId,
          name: g.name!.trim(),
          relation: rMaster?.label ?? null,
          relationId: rId,
          phone: emptyToNull(g.phone),
          email: emptyToNull(g.email),
          address: emptyToNull(g.address),
          // Exactly one primary: the marked one, else the first.
          isPrimary: (hasDraftPrimary ? g.isPrimary : idx === 0) ? 1 : 0,
          isActive: 1,
          createdBy: session.userId,
        });
      }
      // A guardian typed on the admit form is added too, unless already captured.
      const formGuardianName = data.guardianName?.trim();
      if (
        formGuardianName &&
        !draftGuardians.some((g) => normaliseName(g.name) === normaliseName(formGuardianName))
      ) {
        const rId = data.guardianRelationId ? Number(data.guardianRelationId) : null;
        const rMaster = rId ? relations.find((r) => r.valueId === rId) : null;
        await tx.insert(guardian).values({
          studentId,
          name: formGuardianName,
          relation: rMaster?.label ?? null,
          relationId: rId,
          phone: emptyToNull(data.guardianPhone),
          email: emptyToNull(data.guardianEmail),
          address: emptyToNull(data.guardianAddress),
          isPrimary: draftGuardians.length === 0 ? 1 : 0,
          isActive: 1,
          createdBy: session.userId,
        });
      }

      // Pre-admission health records -> student_health
      const checkupTypes = draft.health?.length ? await getMaster("checkup_type") : [];
      for (const h of draft.health ?? []) {
        const typeId = h.checkupTypeId ? Number(h.checkupTypeId) : null;
        const typeMaster = typeId ? checkupTypes.find((t) => t.valueId === typeId) : null;
        if (!typeMaster) continue;
        await tx.insert(studentHealth).values({
          studentId,
          checkupType: typeMaster.label,
          checkupTypeId: typeMaster.valueId,
          checkupDate: emptyToNull(h.checkupDate),
          result: emptyToNull(h.result),
          remarks: emptyToNull(h.remarks),
          fileUrl: emptyToNull(h.fileUrl),
          isActive: 1,
          createdBy: h.recordedBy ?? session.userId,
        });
      }

      // Copy application_document rows -> student_document
      const appDocs = await tx
        .select()
        .from(applicationDocument)
        .where(
          and(
            eq(applicationDocument.applicationId, data.applicationId),
            eq(applicationDocument.isActive, 1),
          ),
        );
      for (const ad of appDocs) {
        await tx.insert(studentDocument).values({
          studentId,
          docType: ad.docType,
          docTypeId: ad.docTypeId,
          numberMaskedOrEncrypted: ad.documentNumberEnc,
          numberMasked: ad.documentNumberMasked,
          fileUrl: ad.fileUrl,
          verified: ad.verified,
          remarks: ad.remark,
          isActive: 1,
          createdBy: session.userId,
        });
      }

      // Create first ENROLLMENT with is_hosteller copied as single source
      const [enrollResult] = await tx.insert(enrollment).values({
        studentId,
        batchId: data.batchId,
        ayId,
        sectionId,
        yearNo: 1,
        semesterNo: 1,
        rollNo,
        isHosteller: data.isHosteller ? 1 : 0,
        status: "active",
        statusId: activeEnrollmentStatus?.valueId ?? null,
        createdBy: session.userId,
      });
      const newEnrollmentId = Number(enrollResult.insertId);
      await createLeaveBalances(
        newEnrollmentId,
        { actorUserId: session.userId },
        tx,
      );
      const fee = await tryAutoAssignDefaultFeePlanForEnrollment(
        { enrollmentId: newEnrollmentId, actorUserId: session.userId },
        tx,
      );

      await tx
        .update(admissionApplication)
        .set({
          status: "admitted",
          statusId: admittedAppStatus?.valueId ?? null,
        })
        .where(eq(admissionApplication.applicationId, data.applicationId));

      await recordAudit(
        {
          userId: session.userId,
          action: "student.admit",
          entityName: "student",
          entityId: studentId,
          newValue: {
            admissionNo,
            rollNo,
            name: data.name,
            batchId: data.batchId,
            isHosteller: data.isHosteller,
            loginCreated: data.createLogin,
          },
        },
        tx,
      );

      return { studentId, accountOutboxId, feeAssigned: fee.assigned };
    });
    newStudentId = admitRes.studentId;
    feeInvoiceCreated = admitRes.feeAssigned;
    accountOutboxIdToSend = admitRes.accountOutboxId;
  } catch (error) {
    if (error instanceof Error) {
      if (error.message === "ADMIT_NOT_FOUND") err(returnTo, "Application not found.");
      if (error.message === "ADMIT_ALREADY_DONE") {
        err(returnTo, "This application has already been admitted.");
      }
      if (error.message === "ADMIT_BAD_BATCH") {
        err(returnTo, "The selected batch no longer exists.");
      }
      if (error.message === "ADMIT_BATCH_CLOSED") {
        err(returnTo, "This batch takes no new students: its course is over or it is switched off.");
      }
      if (error.message === "ADMIT_BATCH_MISMATCH") {
        err(returnTo, "The selected batch does not belong to this programme.");
      }
      if (error.message === "ADMIT_BAD_SECTION") {
        err(returnTo, "The selected section no longer exists.");
      }
      if (error.message === "ADMIT_SECTION_MISMATCH") {
        err(returnTo, "The selected section does not belong to the selected batch.");
      }
      if (error.message.startsWith("ADMIT_NOT_SHORTLISTED:")) {
        const st = error.message.split(":")[1];
        err(returnTo, `This application can't be admitted (it is '${st}').`);
      }
      if (error.message.startsWith("ADMIT_DOCS_NOT_READY:")) {
        err(returnTo, error.message.slice("ADMIT_DOCS_NOT_READY:".length));
      }
      if (error.message === "ADMIT_SECTION_FULL") {
        err(returnTo, "The selected section is full.");
      }
    }
    if (isDuplicate(error)) {
      err(returnTo, "Admission number, roll number, or email already exists.");
    }
    if (isForeignKeyError(error)) {
      err(returnTo, "A referenced record (programme, batch or year) is missing.");
    }
    throw error;
  }

  if (handoffCreds && !(handoffCreds as { emailSent: boolean }).emailSent && newStudentId) {
    const creds = handoffCreds as { username: string; tempPassword: string };
    await setStudentHandoffCreds({
      studentId: newStudentId,
      studentName: data.name,
      username: creds.username,
      tempPassword: creds.tempPassword,
    });
  } else if (accountOutboxIdToSend) {
    await dispatchOutboxIds([accountOutboxIdToSend]);
  }

  revalidatePath("/admissions/applications");
  revalidatePath("/students/directory");
  const base =
    handoffCreds && (handoffCreds as { emailSent: boolean }).emailSent
      ? `Student '${data.name}' admitted and login credentials emailed.`
      : `Student '${data.name}' admitted.`;
  ok(
    `/students/directory/${newStudentId}`,
    feeInvoiceCreated
      ? `${base} First fee invoice created.`
      : `${base} No fee is set for the 1st year, so there is no bill yet. Set it in Fee Setup, then give the fees.`,
  );
}
