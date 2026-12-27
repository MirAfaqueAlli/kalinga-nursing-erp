"use server";

import { and, eq, isNull } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction } from "@/db";
import {
  alumni,
  certificateRequest,
  enrollment,
  guardian,
  previousEducation,
  role,
  student,
  studentAddress,
  studentDocument,
} from "@/db/schema";
import { readBatchStates } from "@/lib/batch-states";
import { recordAudit } from "@/lib/audit";
import { healthRecordError, requirementFromMaster } from "@/lib/clinical-health-rules";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { batchInScope, getBatchScope, NOT_YOUR_BATCH, PROMOTE_COORDINATE } from "@/lib/batch-coordination";
import { hasPermission } from "@/lib/auth/can";
import { CertificateError, closeCertificateRequest, issueCertificateRequest } from "@/lib/certificates";
import { isDuplicate } from "@/lib/db-errors";
import { env } from "@/lib/env";
import { getMaster, resolveBloodGroup } from "@/lib/masters";
import { dispatchOutboxIds } from "@/lib/messaging/outbox";
import {
  DOCUMENT_MIME_TYPES,
  IMAGE_MIME_TYPES,
  isUploadFile,
  saveUploadedFile,
} from "@/lib/storage";
import {
  clearStudentHandoffCreds,
  setStudentHandoffCreds,
} from "@/lib/student-handoff";
import { syncEnrollmentFeePlanAfterHostellerChange } from "@/lib/billing";
import { billTotal, reasonError, tellHostelChanged, tellStatusChanged } from "@/lib/student-changes";
import { displayNameFor } from "@/lib/user-display";
import { todayKolkataIso } from "@/lib/leave-rules";
import { parsePromotionDecision, promotionSummary } from "@/lib/promotion-rules";
import { applyPromotions, PromotionError, syncEnrollmentToStatus, type PromotionChoice } from "@/lib/promotions";
import {
  addStudentHealthRecord,
  computeEducationPercentage,
  encryptSensitiveValue,
  maskSensitiveNumber,
  setStudentHealthActive,
  updateStudentHealthRecord,
} from "@/lib/students";
import { apaarHolder, getApaarId, setApaarId } from "@/lib/apaar";
import { parseApaarId } from "@/lib/apaar-rules";
import { createUserAccount } from "@/lib/users/create-user-account";
import { loginSyncNote, studentKeepsLogin, syncLoginActive, syncLoginEmail } from "@/lib/users/account-sync";

function sanitizeReturnTo(
  raw: FormDataEntryValue | null,
  fallback = "/students/directory",
): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (s.startsWith("/students") || s.startsWith("/admissions")) return s;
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

function emptyToNull(
  value: FormDataEntryValue | string | null | undefined,
): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed ? trimmed : null;
}

function revalidateStudentPaths(studentId?: number) {
  revalidatePath("/students");
  revalidatePath("/students/directory");
  if (studentId) revalidatePath(`/students/directory/${studentId}`);
  revalidatePath("/students/my-profile");
  revalidatePath("/students/promotions");
  revalidatePath("/students/certificates");
}

export async function dismissStudentCredsBanner(formData: FormData): Promise<void> {
  await clearStudentHandoffCreds();
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/students/directory");
  redirect(returnTo);
}

// ---- Student biodata -------------------------------------------------------

export async function updateStudentBasics(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=biodata`,
  );
  if (!studentId) err("/students/directory", "Missing student id.");

  const oldRows = await db
    .select()
    .from(student)
    .where(eq(student.studentId, studentId))
    .limit(1);
  if (oldRows.length === 0) err(returnTo, "Student record not found.");
  const oldRow = oldRows[0];

  const name = String(formData.get("name") ?? "").trim();
  if (!name) err(returnTo, "Full name is required.");

  // APAAR ID (optional): the field is only on the form once migration 57 is in.
  let apaarChange: { from: string | null; to: string | null } | null = null;
  if (formData.has("apaarId")) {
    const parsed = parseApaarId(formData.get("apaarId"));
    if ("error" in parsed) err(returnTo, parsed.error);
    const current = await getApaarId(studentId);
    if (current.ready && parsed.value !== current.apaarId) {
      if (parsed.value && (await apaarHolder(parsed.value, studentId))) {
        err(returnTo, "Another student already has this APAAR ID.");
      }
      apaarChange = { from: current.apaarId, to: parsed.value };
    }
  }

  const blood = await resolveBloodGroup(formData.get("bloodGroup"));
  if (!blood.ok) err(returnTo, blood.error);

  const categories = await getMaster("category");

  const catId = formData.get("categoryId")
    ? Number(formData.get("categoryId"))
    : null;
  const catMaster = catId ? categories.find((x) => x.valueId === catId) : null;

  const relId = formData.get("religionId")
    ? Number(formData.get("religionId"))
    : null;

  let photoUrl = emptyToNull(formData.get("photoUrl")) ?? oldRow.photoUrl;
  const photoFile = formData.get("photoFile");
  if (isUploadFile(photoFile)) {
    try {
      photoUrl = await saveUploadedFile({
        file: photoFile,
        subdir: "student-photos",
        allowedMimeTypes: IMAGE_MIME_TYPES,
      });
    } catch (e) {
      err(returnTo, e instanceof Error ? e.message : "Photo upload failed.");
    }
  }

  const values = {
    name,
    fatherName: emptyToNull(formData.get("fatherName")),
    motherName: emptyToNull(formData.get("motherName")),
    gender: emptyToNull(formData.get("gender")),
    genderId: null,
    dob: emptyToNull(formData.get("dob")),
    bloodGroup: blood.bloodGroup,
    bloodGroupId: blood.bloodGroupId,
    category: catMaster?.label ?? emptyToNull(formData.get("category")),
    categoryId: catMaster?.valueId ?? catId ?? null,
    religionId: relId ?? null,
    phone: emptyToNull(formData.get("phone")),
    email: emptyToNull(formData.get("email")),
    photoUrl,
    councilEnrollmentNo: emptyToNull(formData.get("councilEnrollmentNo")),
    admissionDate:
      emptyToNull(formData.get("admissionDate")) ?? oldRow.admissionDate,
  };

  await db.update(student).set(values).where(eq(student.studentId, studentId));
  if (apaarChange) {
    await setApaarId(studentId, apaarChange.to, session.userId);
    await recordAudit({
      userId: session.userId,
      action: "student.apaar_update",
      entityName: "student",
      entityId: studentId,
      oldValue: { apaarId: apaarChange.from },
      newValue: { apaarId: apaarChange.to },
    });
  }

  await recordAudit({
    userId: session.userId,
    action: "student.update",
    entityName: "student",
    entityId: studentId,
    oldValue: {
      name: oldRow.name,
      fatherName: oldRow.fatherName,
      categoryId: oldRow.categoryId,
      religionId: oldRow.religionId,
    },
    newValue: values,
  });

  const mail =
    oldRow.userId && values.email !== oldRow.email
      ? await syncLoginEmail({ userId: oldRow.userId, email: values.email, actorUserId: session.userId })
      : "unchanged";
  const loginNote = loginSyncNote("unchanged", mail);

  revalidateStudentPaths(studentId);
  revalidatePath("/core/users");
  ok(returnTo, `Student biodata updated.${loginNote}`);
}

type FormState = { error: string } | null;

/** Active, detained, dropped…: with a reason, and the Principal hears about it. */
export async function changeStudentStatus(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission("student.profile.edit");
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), `/students/directory/${studentId}`);
  const reason = String(formData.get("reason") ?? "").trim();
  const to = String(formData.get("status") ?? "");
  const problem = reasonError(reason);
  if (problem) return { error: problem };
  const known = await getMaster("enrollment_status");
  const label = (code: string) => known.find((x) => x.code === code)?.label ?? code.replace(/_/g, " ");
  // Alumni comes only from "Convert to alumnus", which also saves the alumni record.
  if (to === "alumni" || !known.some((x) => x.code === to)) return { error: "Choose the new status." };

  const done = await withTransaction(async (tx) => {
    const [row] = await tx.select().from(student).where(eq(student.studentId, studentId)).for("update");
    if (!row || row.status === to) return row ? ("same" as const) : null;
    await tx.update(student).set({ status: to }).where(eq(student.studentId, studentId));
    await syncEnrollmentToStatus({ studentId, from: row.status, to, actorUserId: session.userId }, tx);
    await recordAudit(
      {
        userId: session.userId,
        action: "student.status",
        entityName: "student",
        entityId: studentId,
        oldValue: { status: row.status },
        newValue: { status: to, reason },
      },
      tx,
    );
    return row;
  });
  if (!done) return { error: "Student not found." };
  if (done === "same") return { error: `The student is already ${label(to)}.` };

  const keeps = studentKeepsLogin(to);
  const active =
    done.userId && keeps !== studentKeepsLogin(done.status)
      ? await syncLoginActive({ userId: done.userId, active: keeps, actorUserId: session.userId, reason: `student status set to ${to}` })
      : "unchanged";
  await tellStatusChanged({
    studentId,
    name: done.name,
    reason,
    actorUserId: session.userId,
    actorName: await displayNameFor(session.userId, session.username),
    from: label(done.status),
    to: label(to),
  });

  revalidateStudentPaths(studentId);
  revalidatePath("/core/users");
  ok(returnTo, `${done.name} is now ${label(to)}.${loginSyncNote(active, "unchanged")}`);
}

export async function provisionStudentLogin(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}`,
  );
  if (!studentId) err(returnTo, "Missing student id.");

  const rows = await db
    .select()
    .from(student)
    .where(eq(student.studentId, studentId))
    .limit(1);
  if (rows.length === 0) err(returnTo, "Student not found.");
  const target = rows[0];
  if (target.userId) err(returnTo, "Student already has a linked login.");

  const [studentRole] = await db
    .select()
    .from(role)
    .where(eq(role.name, "Student"))
    .limit(1);
  if (!studentRole) err(returnTo, "Student role missing.");

  const email = emptyToNull(formData.get("email")) ?? target.email;

  let creds: {
    username: string;
    tempPassword: string;
    emailSent: boolean;
    outboxId: number | null;
  } | null = null;

  try {
    await withTransaction(async (tx) => {
      const account = await createUserAccount(
        {
          email,
          phone: target.phone,
          name: target.name,
          roleIds: [studentRole.roleId],
          actorUserId: session.userId,
          sendCredentialsEmail: Boolean(email),
        },
        tx,
      );
      await tx
        .update(student)
        .set({ userId: account.userId, email })
        .where(eq(student.studentId, studentId));

      creds = {
        username: account.username,
        tempPassword: account.tempPassword,
        emailSent: Boolean(account.outboxId),
        outboxId: account.outboxId,
      };

      await recordAudit(
        {
          userId: session.userId,
          action: "student.provision_login",
          entityName: "student",
          entityId: studentId,
          newValue: { userId: account.userId, username: account.username },
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err(returnTo, "A user account already exists for that email or username.");
    }
    throw error;
  }

  if (creds && !(creds as { emailSent: boolean }).emailSent) {
    const c = creds as { username: string; tempPassword: string };
    await setStudentHandoffCreds({
      studentId,
      studentName: target.name,
      username: c.username,
      tempPassword: c.tempPassword,
    });
  } else if (creds && (creds as { outboxId: number | null }).outboxId) {
    await dispatchOutboxIds([(creds as { outboxId: number | null }).outboxId]);
  }

  revalidateStudentPaths(studentId);
  ok(
    returnTo,
    creds && (creds as { emailSent: boolean }).emailSent
      ? `Login '${(creds as { username: string }).username}' created and credentials emailed.`
      : `Student login created — see credentials box to hand over.`,
  );
}

// ---- Student addresses -----------------------------------------------------

export async function addStudentAddress(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=address`,
  );
  if (!studentId) err(returnTo, "Missing student id.");

  const addressTypeId = Number(formData.get("addressTypeId"));
  const addressTypes = await getMaster("address_type");
  const matched = addressTypes.find((a) => a.valueId === addressTypeId);
  if (!matched) err(returnTo, "Select a valid address type.");

  const values = {
    studentId,
    addressType: matched.code,
    addressTypeId: matched.valueId,
    line1: emptyToNull(formData.get("line1")),
    village: emptyToNull(formData.get("village")),
    postOffice: emptyToNull(formData.get("postOffice")),
    district: emptyToNull(formData.get("district")),
    state: emptyToNull(formData.get("state")),
    pin: emptyToNull(formData.get("pin")),
    isActive: 1,
    createdBy: session.userId,
  };

  const [res] = await db.insert(studentAddress).values(values);

  await recordAudit({
    userId: session.userId,
    action: "student_address.create",
    entityName: "student_address",
    entityId: Number(res.insertId),
    newValue: values,
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, `${matched.label} added.`);
}

export async function toggleStudentAddressActive(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const addressId = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=address`,
  );
  if (!addressId || !studentId) err(returnTo, "Missing address id.");

  await db
    .update(studentAddress)
    .set({ isActive: nextActive })
    .where(eq(studentAddress.addressId, addressId));

  await recordAudit({
    userId: session.userId,
    action: nextActive ? "student_address.activate" : "student_address.deactivate",
    entityName: "student_address",
    entityId: addressId,
    newValue: { isActive: nextActive === 1 },
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, `Address ${nextActive ? "restored" : "deactivated"}.`);
}

export async function updateStudentAddress(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const addressId = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=address`,
  );
  if (!addressId || !studentId) err(returnTo, "Missing address id.");

  const rows = await db
    .select()
    .from(studentAddress)
    .where(and(eq(studentAddress.addressId, addressId), eq(studentAddress.studentId, studentId)))
    .limit(1);
  const old = rows[0];
  if (!old) err(returnTo, "Address not found for this student.");

  const addressTypeId = Number(formData.get("addressTypeId"));
  const matched = (await getMaster("address_type")).find((a) => a.valueId === addressTypeId);
  if (!matched) err(returnTo, "Select a valid address type.");

  const values = {
    addressType: matched.code,
    addressTypeId: matched.valueId,
    line1: emptyToNull(formData.get("line1")),
    village: emptyToNull(formData.get("village")),
    postOffice: emptyToNull(formData.get("postOffice")),
    district: emptyToNull(formData.get("district")),
    state: emptyToNull(formData.get("state")),
    pin: emptyToNull(formData.get("pin")),
  };

  await db.update(studentAddress).set(values).where(eq(studentAddress.addressId, addressId));
  await recordAudit({
    userId: session.userId,
    action: "student_address.update",
    entityName: "student_address",
    entityId: addressId,
    oldValue: {
      addressTypeId: old.addressTypeId,
      line1: old.line1,
      village: old.village,
      postOffice: old.postOffice,
      district: old.district,
      state: old.state,
      pin: old.pin,
    },
    newValue: values,
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, `${matched.label} saved.`);
}

// ---- Previous education ----------------------------------------------------

export async function addPreviousEducation(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=education`,
  );

  const schoolName = String(formData.get("schoolName") ?? "").trim();
  const levelId = formData.get("levelId") ? Number(formData.get("levelId")) : null;
  const boardName = String(formData.get("boardName") ?? "").trim();
  if (!studentId || !schoolName || !levelId || !boardName) {
    err(returnTo, "Level, board, and school/college name are required.");
  }

  const obtRaw = emptyToNull(formData.get("marksObtained"));
  const totRaw = emptyToNull(formData.get("marksTotal"));
  const pctRaw = emptyToNull(formData.get("percentage"));
  const obt = obtRaw ? Number(obtRaw) : null;
  const tot = totRaw ? Number(totRaw) : null;
  const expPct = pctRaw ? Number(pctRaw) : null;

  let pct: number | null = null;
  try {
    pct = computeEducationPercentage(obt, tot, expPct);
  } catch (e) {
    err(returnTo, e instanceof Error ? e.message : "Invalid marks/percentage.");
  }

  const yearRaw = emptyToNull(formData.get("yearOfPassing"));

  const [res] = await db.insert(previousEducation).values({
    studentId,
    levelId,
    boardName,
    schoolName,
    yearOfPassing: yearRaw ? Number(yearRaw) : null,
    marksObtained: obt != null ? obt.toFixed(2) : null,
    marksTotal: tot != null ? tot.toFixed(2) : null,
    percentage: pct != null ? pct.toFixed(2) : null,
    isActive: 1,
    createdBy: session.userId,
  });

  await recordAudit({
    userId: session.userId,
    action: "previous_education.create",
    entityName: "previous_education",
    entityId: Number(res.insertId),
    newValue: { studentId, levelId, boardName, schoolName, percentage: pct },
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, "Previous study record added.");
}

export async function togglePreviousEducationActive(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const id = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=education`,
  );
  if (!id || !studentId) err(returnTo, "Missing study record id.");

  await db
    .update(previousEducation)
    .set({ isActive: nextActive })
    .where(eq(previousEducation.id, id));

  await recordAudit({
    userId: session.userId,
    action: nextActive ? "previous_education.activate" : "previous_education.deactivate",
    entityName: "previous_education",
    entityId: id,
    newValue: { isActive: nextActive === 1 },
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, `Study record ${nextActive ? "restored" : "deactivated"}.`);
}

export async function updatePreviousEducation(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const id = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=education`,
  );
  if (!id || !studentId) err(returnTo, "Missing study record id.");

  const rows = await db
    .select()
    .from(previousEducation)
    .where(and(eq(previousEducation.id, id), eq(previousEducation.studentId, studentId)))
    .limit(1);
  const old = rows[0];
  if (!old) err(returnTo, "Study record not found for this student.");

  const schoolName = String(formData.get("schoolName") ?? "").trim();
  const levelId = formData.get("levelId") ? Number(formData.get("levelId")) : null;
  const boardName = String(formData.get("boardName") ?? "").trim();
  if (!schoolName || !levelId || !boardName) {
    err(returnTo, "Level, board, and school/college name are required.");
  }

  const obtRaw = emptyToNull(formData.get("marksObtained"));
  const totRaw = emptyToNull(formData.get("marksTotal"));
  const pctRaw = emptyToNull(formData.get("percentage"));
  const obt = obtRaw ? Number(obtRaw) : null;
  const tot = totRaw ? Number(totRaw) : null;
  let pct: number | null = null;
  try {
    pct = computeEducationPercentage(obt, tot, pctRaw ? Number(pctRaw) : null);
  } catch (e) {
    err(returnTo, e instanceof Error ? e.message : "Invalid marks/percentage.");
  }
  const yearRaw = emptyToNull(formData.get("yearOfPassing"));

  const values = {
    levelId,
    boardName,
    schoolName,
    yearOfPassing: yearRaw ? Number(yearRaw) : null,
    marksObtained: obt != null ? obt.toFixed(2) : null,
    marksTotal: tot != null ? tot.toFixed(2) : null,
    percentage: pct != null ? pct.toFixed(2) : null,
  };

  await db.update(previousEducation).set(values).where(eq(previousEducation.id, id));
  await recordAudit({
    userId: session.userId,
    action: "previous_education.update",
    entityName: "previous_education",
    entityId: id,
    oldValue: {
      levelId: old.levelId,
      boardName: old.boardName,
      schoolName: old.schoolName,
      yearOfPassing: old.yearOfPassing,
      marksObtained: old.marksObtained,
      marksTotal: old.marksTotal,
      percentage: old.percentage,
    },
    newValue: values,
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, "Study record saved.");
}

// ---- Guardians -------------------------------------------------------------

const guardianSchema = z.object({
  studentId: z.coerce.number(),
  name: z.string().trim().min(1).max(255),
  relationId: z.coerce.number().int().positive(),
  phone: z.string().trim().max(20).optional(),
  email: z.string().trim().max(255).optional(),
  address: z.string().trim().max(500).optional(),
  isPrimary: z.coerce.number().optional(),
});

export async function addGuardian(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=guardians`,
  );

  const relations = await getMaster("relation");
  const fallbackRelId = relations[0]?.valueId;

  const parsed = guardianSchema.safeParse({
    studentId,
    name: formData.get("name"),
    relationId: formData.get("relationId") || fallbackRelId,
    phone: formData.get("phone") ?? "",
    email: formData.get("email") ?? "",
    address: formData.get("address") ?? "",
    isPrimary: formData.get("isPrimary") ? 1 : 0,
  });
  if (!parsed.success) err(returnTo, "Guardian name and relation are required.");

  const matchedRel = relations.find((r) => r.valueId === parsed.data.relationId);
  const isPrimary = parsed.data.isPrimary === 1;

  await withTransaction(async (tx) => {
    if (isPrimary) {
      await tx
        .update(guardian)
        .set({ isPrimary: 0 })
        .where(eq(guardian.studentId, parsed.data.studentId));
    }
    const [result] = await tx.insert(guardian).values({
      studentId: parsed.data.studentId,
      name: parsed.data.name,
      relation: matchedRel?.label ?? null,
      relationId: matchedRel?.valueId ?? parsed.data.relationId,
      phone: emptyToNull(parsed.data.phone),
      email: emptyToNull(parsed.data.email),
      address: emptyToNull(parsed.data.address),
      isPrimary: isPrimary ? 1 : 0,
      isActive: 1,
      createdBy: session.userId,
    });
    await recordAudit(
      {
        userId: session.userId,
        action: "guardian.create",
        entityName: "guardian",
        entityId: Number(result.insertId),
        newValue: {
          studentId: parsed.data.studentId,
          name: parsed.data.name,
          isPrimary,
        },
      },
      tx,
    );
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, `Guardian '${parsed.data.name}' added.`);
}

export async function updateGuardian(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const guardianId = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=guardians`,
  );
  if (!guardianId || !studentId) err(returnTo, "Missing guardian id.");

  const rows = await db
    .select()
    .from(guardian)
    .where(and(eq(guardian.guardianId, guardianId), eq(guardian.studentId, studentId)))
    .limit(1);
  const old = rows[0];
  if (!old) err(returnTo, "Guardian not found for this student.");

  const parsed = guardianSchema.safeParse({
    studentId,
    name: formData.get("name"),
    relationId: formData.get("relationId"),
    phone: formData.get("phone") ?? "",
    email: formData.get("email") ?? "",
    address: formData.get("address") ?? "",
  });
  if (!parsed.success) err(returnTo, "Guardian name and relation are required.");
  const matchedRel = (await getMaster("relation")).find((r) => r.valueId === parsed.data.relationId);
  if (!matchedRel) err(returnTo, "Select a valid relation.");

  const values = {
    name: parsed.data.name,
    relation: matchedRel.label,
    relationId: matchedRel.valueId,
    phone: emptyToNull(parsed.data.phone),
    email: emptyToNull(parsed.data.email),
    address: emptyToNull(parsed.data.address),
  };

  await db.update(guardian).set(values).where(eq(guardian.guardianId, guardianId));
  await recordAudit({
    userId: session.userId,
    action: "guardian.update",
    entityName: "guardian",
    entityId: guardianId,
    oldValue: {
      name: old.name,
      relationId: old.relationId,
      phone: old.phone,
      email: old.email,
      address: old.address,
    },
    newValue: values,
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, `Guardian '${values.name}' saved.`);
}

export async function setPrimaryGuardian(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const guardianId = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=guardians`,
  );
  if (!guardianId || !studentId) err(returnTo, "Missing guardian id.");

  await withTransaction(async (tx) => {
    await tx.update(guardian).set({ isPrimary: 0 }).where(eq(guardian.studentId, studentId));
    await tx.update(guardian).set({ isPrimary: 1 }).where(eq(guardian.guardianId, guardianId));
    await recordAudit(
      {
        userId: session.userId,
        action: "guardian.set_primary",
        entityName: "guardian",
        entityId: guardianId,
        newValue: { studentId },
      },
      tx,
    );
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, "Primary guardian updated.");
}

export async function toggleGuardianActive(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const guardianId = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=guardians`,
  );
  if (!guardianId || !studentId) err(returnTo, "Missing guardian id.");

  await db
    .update(guardian)
    .set({ isActive: nextActive })
    .where(eq(guardian.guardianId, guardianId));
  await recordAudit({
    userId: session.userId,
    action: nextActive ? "guardian.activate" : "guardian.deactivate",
    entityName: "guardian",
    entityId: guardianId,
    newValue: { isActive: nextActive === 1 },
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, `Guardian ${nextActive ? "restored" : "deactivated"}.`);
}

// ---- Student documents & sensitive masking ---------------------------------

export async function addStudentDocument(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const studentId = Number(formData.get("studentId"));
  const docTypeId = Number(formData.get("docTypeId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=documents`,
  );

  if (!studentId || !docTypeId) err(returnTo, "Document type is required.");
  const docTypes = await getMaster("document_type");
  const matched = docTypes.find((d) => d.valueId === docTypeId);
  if (!matched) err(returnTo, "Selected document type does not exist.");

  let fileUrl: string | null = emptyToNull(formData.get("fileUrl"));
  const docFile = formData.get("docFile");
  if (isUploadFile(docFile)) {
    try {
      fileUrl = await saveUploadedFile({
        file: docFile,
        subdir: "student-docs",
        allowedMimeTypes: DOCUMENT_MIME_TYPES,
      });
    } catch (e) {
      err(returnTo, e instanceof Error ? e.message : "Upload failed.");
    }
  }

  const rawNum = emptyToNull(formData.get("documentNumber"));

  const [result] = await db.insert(studentDocument).values({
    studentId,
    docType: matched.label,
    docTypeId: matched.valueId,
    numberMaskedOrEncrypted: rawNum
      ? encryptSensitiveValue(rawNum, env.AUTH_SECRET)
      : null,
    numberMasked: rawNum ? maskSensitiveNumber(rawNum) : null,
    fileUrl,
    verified: 0,
    remarks: emptyToNull(formData.get("remarks")),
    isActive: 1,
    createdBy: session.userId,
  });

  await recordAudit({
    userId: session.userId,
    action: "student_document.create",
    entityName: "student_document",
    entityId: Number(result.insertId),
    newValue: { studentId, docType: matched.label },
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, `Document '${matched.label}' added.`);
}

/** Where a student's own upload returns to: the profile or the profile check. */
function selfReturnTo(formData: FormData): string {
  const raw = formData.get("returnTo");
  return typeof raw === "string" && /^\/students\/my-profile(\/check)?(\?[\w=&-]*)?$/.test(raw)
    ? raw
    : "/students/my-profile";
}

export async function uploadMyDocument(formData: FormData): Promise<void> {
  const session = await requirePermission("student.self.view");
  const returnTo = selfReturnTo(formData);
  const docTypeId = Number(formData.get("docTypeId"));

  const [myStudent] = await db
    .select({ studentId: student.studentId })
    .from(student)
    .where(eq(student.userId, session.userId))
    .limit(1);
  if (!myStudent) err(returnTo, "No student profile linked to your login.");

  if (!docTypeId) err(returnTo, "Select a document type.");
  const docTypes = await getMaster("document_type");
  const matched = docTypes.find((d) => d.valueId === docTypeId);
  if (!matched) err(returnTo, "Invalid document type.");

  const docFile = formData.get("docFile");
  if (!isUploadFile(docFile)) {
    err(returnTo, "Please choose a PDF or image file to upload.");
  }

  let fileUrl: string;
  try {
    fileUrl = await saveUploadedFile({
      file: docFile,
      subdir: "student-docs",
      allowedMimeTypes: DOCUMENT_MIME_TYPES,
    });
  } catch (e) {
    err(returnTo, e instanceof Error ? e.message : "Upload failed.");
  }

  const rawNum = emptyToNull(formData.get("documentNumber"));

  const [res] = await db.insert(studentDocument).values({
    studentId: myStudent.studentId,
    docType: matched.label,
    docTypeId: matched.valueId,
    numberMaskedOrEncrypted: rawNum
      ? encryptSensitiveValue(rawNum, env.AUTH_SECRET)
      : null,
    numberMasked: rawNum ? maskSensitiveNumber(rawNum) : null,
    fileUrl,
    verified: 0,
    remarks: emptyToNull(formData.get("remarks")),
    isActive: 1,
    createdBy: session.userId,
  });

  await recordAudit({
    userId: session.userId,
    action: "student_document.self_upload",
    entityName: "student_document",
    entityId: Number(res.insertId),
    newValue: { studentId: myStudent.studentId, docType: matched.label },
  });

  revalidateStudentPaths(myStudent.studentId);
  ok(returnTo, `Uploaded '${matched.label}' for office verification.`);
}

/**
 * A student adds their own photo, only while none is on file: replacing an
 * existing photo stays with the office (student.profile.edit).
 */
export async function uploadMyPhoto(formData: FormData): Promise<void> {
  const session = await requirePermission("student.self.view");
  const returnTo = selfReturnTo(formData);

  const [me] = await db
    .select({ studentId: student.studentId, photoUrl: student.photoUrl })
    .from(student)
    .where(eq(student.userId, session.userId))
    .limit(1);
  if (!me) err(returnTo, "No student profile linked to your login.");
  if (me.photoUrl) err(returnTo, "Your photo is already on file. Ask the office to change it.");

  const photoFile = formData.get("photoFile");
  if (!isUploadFile(photoFile)) err(returnTo, "Choose a JPG, PNG or WebP photo to upload.");

  let photoUrl: string;
  try {
    photoUrl = await saveUploadedFile({
      file: photoFile,
      subdir: "student-photos",
      allowedMimeTypes: IMAGE_MIME_TYPES,
      maxBytes: 2 * 1024 * 1024,
    });
  } catch (e) {
    err(returnTo, e instanceof Error ? e.message : "Upload failed.");
  }

  // Only fills an empty photo, so two uploads at once cannot replace each other.
  const [res] = await db
    .update(student)
    .set({ photoUrl })
    .where(and(eq(student.studentId, me.studentId), isNull(student.photoUrl)));
  if (res.affectedRows !== 1) err(returnTo, "Your photo is already on file. Ask the office to change it.");

  await recordAudit({
    userId: session.userId,
    action: "student.photo.self_upload",
    entityName: "student",
    entityId: me.studentId,
    newValue: { photoUrl },
  });

  revalidateStudentPaths(me.studentId);
  revalidatePath("/dashboard");
  ok(returnTo, "Photo uploaded.");
}

export async function toggleStudentDocument(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const docId = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const verified = formData.get("verified") === "1" ? 1 : 0;
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=documents`,
  );
  if (!docId || !studentId) err(returnTo, "Missing document id.");

  await db
    .update(studentDocument)
    .set({ verified })
    .where(eq(studentDocument.docId, docId));
  await recordAudit({
    userId: session.userId,
    action: "student_document.verify",
    entityName: "student_document",
    entityId: docId,
    newValue: { verified: verified === 1 },
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, verified ? "Document marked verified." : "Document unmarked.");
}

export async function toggleStudentDocumentActive(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const docId = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=documents`,
  );
  if (!docId || !studentId) err(returnTo, "Missing document id.");

  await db
    .update(studentDocument)
    .set({ isActive: nextActive })
    .where(eq(studentDocument.docId, docId));
  await recordAudit({
    userId: session.userId,
    action: nextActive ? "student_document.activate" : "student_document.deactivate",
    entityName: "student_document",
    entityId: docId,
    newValue: { isActive: nextActive === 1 },
  });

  revalidateStudentPaths(studentId);
  ok(returnTo, `Document ${nextActive ? "restored" : "deactivated"}.`);
}

// ---- Health records --------------------------------------------------------

export async function addHealthRecord(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const studentId = Number(formData.get("studentId"));
  const checkupTypeId = Number(formData.get("checkupTypeId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=health`,
  );

  if (!studentId || !checkupTypeId) err(returnTo, "Checkup type is required.");
  const checkupTypes = await getMaster("checkup_type");
  const matched = checkupTypes.find((c) => c.valueId === checkupTypeId);
  if (!matched) err(returnTo, "Invalid checkup type selection.");

  const checkupDate = emptyToNull(formData.get("checkupDate"));
  const outcome = String(formData.get("outcome") ?? "satisfactory").trim() || "satisfactory";
  const validUntil = emptyToNull(formData.get("validUntil"));
  const problem = healthRecordError({
    checkupDate,
    outcome,
    validUntil,
    todayIso: todayKolkataIso(),
    // A clearance record without a date cannot count towards clearance.
    dateRequired: requirementFromMaster(matched) !== null,
  });
  if (problem) err(returnTo, problem);

  let fileUrl: string | null = emptyToNull(formData.get("fileUrl"));
  const reportFile = formData.get("reportFile");
  if (isUploadFile(reportFile)) {
    try {
      fileUrl = await saveUploadedFile({
        file: reportFile,
        subdir: "health-reports",
        allowedMimeTypes: DOCUMENT_MIME_TYPES,
      });
    } catch (e) {
      err(returnTo, e instanceof Error ? e.message : "Report upload failed.");
    }
  }

  await addStudentHealthRecord(
    {
      studentId,
      checkupTypeId: matched.valueId,
      checkupTypeLabel: matched.label,
      checkupDate,
      result: emptyToNull(formData.get("result")),
      outcome,
      validUntil,
      remarks: emptyToNull(formData.get("remarks")),
      fileUrl,
    },
    session.userId,
  );

  revalidateStudentPaths(studentId);
  revalidatePath("/clinical/health");
  ok(returnTo, `Health record '${matched.label}' added.`);
}

export async function updateHealthRecord(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const healthId = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const checkupTypeId = Number(formData.get("checkupTypeId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=health`,
  );
  if (!healthId || !studentId) err(returnTo, "Missing health record id.");
  if (!checkupTypeId) err(returnTo, "Checkup type is required.");
  const matched = (await getMaster("checkup_type")).find((c) => c.valueId === checkupTypeId);
  if (!matched) err(returnTo, "Invalid checkup type selection.");

  const checkupDate = emptyToNull(formData.get("checkupDate"));
  const outcome = String(formData.get("outcome") ?? "satisfactory").trim() || "satisfactory";
  const validUntil = emptyToNull(formData.get("validUntil"));
  const problem = healthRecordError({
    checkupDate,
    outcome,
    validUntil,
    todayIso: todayKolkataIso(),
    dateRequired: requirementFromMaster(matched) !== null,
  });
  if (problem) err(returnTo, problem);

  // A new report replaces the link; without one the current report stays.
  let fileUrl: string | null = null;
  const reportFile = formData.get("reportFile");
  if (isUploadFile(reportFile)) {
    try {
      fileUrl = await saveUploadedFile({
        file: reportFile,
        subdir: "health-reports",
        allowedMimeTypes: DOCUMENT_MIME_TYPES,
      });
    } catch (e) {
      err(returnTo, e instanceof Error ? e.message : "Report upload failed.");
    }
  }

  const done = await updateStudentHealthRecord(
    healthId,
    {
      studentId,
      checkupTypeId: matched.valueId,
      checkupTypeLabel: matched.label,
      checkupDate,
      result: emptyToNull(formData.get("result")),
      outcome,
      validUntil,
      remarks: emptyToNull(formData.get("remarks")),
      fileUrl,
    },
    session.userId,
  );
  if (!done) err(returnTo, "Health record not found for this student.");

  revalidateStudentPaths(studentId);
  revalidatePath("/clinical/health");
  ok(returnTo, `Health record '${matched.label}' saved.`);
}

export async function toggleHealthRecordActive(formData: FormData): Promise<void> {
  const session = await requirePermission("student.profile.edit");
  const healthId = Number(formData.get("id"));
  const studentId = Number(formData.get("studentId"));
  const nextActive = Number(formData.get("nextActive")) === 1;
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}?tab=health`,
  );
  if (!healthId || !studentId) err(returnTo, "Missing health record id.");

  const done = await setStudentHealthActive({ healthId, studentId, active: nextActive, userId: session.userId });
  if (!done) err(returnTo, "Health record not found for this student.");

  revalidateStudentPaths(studentId);
  revalidatePath("/clinical/health");
  ok(returnTo, `Health record ${nextActive ? "restored" : "deactivated"}.`);
}

// ---- Enrollment hostel status & promotion ---------------------------------

/** Hosteller or day scholar: the bill follows, so it takes a reason, and the Principal and the Accountant hear about it. */
export async function changeHostel(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission("student.profile.edit");
  const enrollmentId = Number(formData.get("enrollmentId"));
  const hosteller = formData.get("isHosteller") === "1";
  const reason = String(formData.get("reason") ?? "").trim();
  const problem = reasonError(reason);
  if (problem) return { error: problem };
  const word = hosteller ? "a hosteller" : "a day scholar";

  const done = await withTransaction(async (tx) => {
    const [row] = await tx
      .select({ studentId: enrollment.studentId, isHosteller: enrollment.isHosteller, name: student.name })
      .from(enrollment)
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(eq(enrollment.enrollmentId, enrollmentId))
      .for("update");
    if (!row) return null;
    if ((row.isHosteller === 1) === hosteller) return "same" as const;
    const before = await billTotal(enrollmentId, tx);
    await tx.update(enrollment).set({ isHosteller: hosteller ? 1 : 0 }).where(eq(enrollment.enrollmentId, enrollmentId));
    await syncEnrollmentFeePlanAfterHostellerChange({ enrollmentId, actorUserId: session.userId, reason: `Now ${word}: ${reason}` }, tx);
    const after = await billTotal(enrollmentId, tx);
    await recordAudit(
      {
        userId: session.userId,
        action: "enrollment.update_hosteller",
        entityName: "enrollment",
        entityId: enrollmentId,
        oldValue: { isHosteller: row.isHosteller === 1, bill: before },
        newValue: { isHosteller: hosteller, bill: after, reason },
      },
      tx,
    );
    return { ...row, before, after };
  });
  if (!done) return { error: "Enrollment not found." };
  if (done === "same") return { error: `The student is already ${word}. Reload the page.` };

  await tellHostelChanged({
    enrollmentId,
    studentId: done.studentId,
    name: done.name,
    reason,
    actorUserId: session.userId,
    actorName: await displayNameFor(session.userId, session.username),
    hosteller,
    before: done.before,
    after: done.after,
  });

  revalidatePath("/fees");
  revalidatePath(`/fees/students/${enrollmentId}`);
  revalidateStudentPaths(done.studentId);
  ok(sanitizeReturnTo(formData.get("returnTo"), `/students/directory/${done.studentId}?tab=enrollments`), `${done.name} is now ${word}.`);
}

export async function promoteBatch(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(["student.promote", PROMOTE_COORDINATE]);
  const batchId = Number(formData.get("batchId"));
  const fromAyId = Number(formData.get("fromAyId"));
  if (!batchId || !fromAyId) {
    err("/students/promotions", "Select a batch and the academic year being closed.");
  }
  const back = `/students/promotions?batchId=${batchId}&fromAyId=${fromAyId}`;
  const scope = await getBatchScope(session, { any: "student.promote", own: PROMOTE_COORDINATE });
  if (!batchInScope(scope, batchId)) err(back, NOT_YOUR_BATCH);

  const choices = new Map<number, PromotionChoice>();
  for (const key of formData.keys()) {
    const match = /^decision_(\d+)$/.exec(key);
    if (!match) continue;
    choices.set(Number(match[1]), {
      decision: parsePromotionDecision(formData.get(key)),
      sectionId: Number(formData.get(`section_${match[1]}`)) || null,
    });
  }
  if (![...choices.values()].some((c) => c.decision !== "hold")) {
    err(back, "Choose a decision for at least one student.");
  }

  let message = "";
  try {
    message = promotionSummary(
      await applyPromotions({
        batchId,
        fromAyId,
        expectedToAyId: Number(formData.get("toAyId")) || null,
        choices,
        actorUserId: session.userId,
        // A coordinator's right is re-checked under the batch lock.
        ...(scope.all ? {} : { coordinatorStaffId: scope.staffId }),
      }),
    );
  } catch (e) {
    if (e instanceof PromotionError) err(back, e.message);
    throw e;
  }

  const { state } = (await readBatchStates(db, batchId)).get(batchId) ?? {};
  if (state === "passed_out") message += " The whole batch has passed out now.";
  revalidateStudentPaths();
  revalidatePath("/admissions/batches");
  ok(back, message);
}

// ---- Certificates & Alumni (C6 upgraded) ---------------------------------

export async function requestCertificate(formData: FormData): Promise<void> {
  const session = await requireAnyPermission([
    "student.certificate.add",
    "student.self.view",
  ]);
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    "/students/certificates",
  );

  const canStaffAdd = hasPermission(session, "student.certificate.add");
  let studentId = Number(formData.get("studentId") || 0);
  if (!canStaffAdd) {
    const ownRows = await db
      .select({ studentId: student.studentId })
      .from(student)
      .where(eq(student.userId, session.userId))
      .limit(1);
    if (ownRows.length === 0) {
      err(returnTo, "No student profile linked to your user account.");
    }
    studentId = ownRows[0].studentId;
  }

  const certTypeIdRaw = formData.get("certTypeId");
  const certTypeId = certTypeIdRaw ? Number(certTypeIdRaw) : null;
  let certTypeCode = String(formData.get("certType") ?? "").trim();
  let resolvedCertTypeId: number | null = null;

  const certMasters = await getMaster("cert_type");
  if (certTypeId && Number.isFinite(certTypeId)) {
    const matched = certMasters.find((m) => m.valueId === certTypeId);
    if (matched) {
      resolvedCertTypeId = matched.valueId;
      certTypeCode = matched.code;
    }
  } else if (certTypeCode) {
    const matched = certMasters.find(
      (m) =>
        m.code.toLowerCase() === certTypeCode.toLowerCase() ||
        m.label.toLowerCase() === certTypeCode.toLowerCase(),
    );
    if (matched) {
      resolvedCertTypeId = matched.valueId;
      certTypeCode = matched.code;
    }
  }

  if (!studentId || !resolvedCertTypeId) {
    err(returnTo, "Choose the student and the certificate.");
  }

  const [person] = await db
    .select({ studentId: student.studentId })
    .from(student)
    .where(eq(student.studentId, studentId))
    .limit(1);
  if (!person) err(returnTo, "Student not found.");
  const [waiting] = await db
    .select({ requestId: certificateRequest.requestId })
    .from(certificateRequest)
    .where(
      and(
        eq(certificateRequest.studentId, studentId),
        eq(certificateRequest.certType, certTypeCode),
        eq(certificateRequest.status, "pending"),
      ),
    )
    .limit(1);
  if (waiting) err(returnTo, "This certificate is already waiting for this student.");

  const purpose = emptyToNull(formData.get("purpose"))?.slice(0, 200) ?? null;
  const requestedOn = todayKolkataIso();

  const result = await db.insert(certificateRequest).values({
    studentId,
    certType: certTypeCode,
    certTypeId: resolvedCertTypeId,
    purpose,
    status: "pending",
    requestedOn,
    createdBy: session.userId,
  });

  await recordAudit({
    userId: session.userId,
    action: "certificate.request",
    entityName: "certificate_request",
    entityId: Number(result[0].insertId),
    newValue: { studentId, certType: certTypeCode, certTypeId: resolvedCertTypeId, purpose },
  });

  revalidatePath("/students/certificates");
  revalidatePath(`/students/directory/${studentId}`);
  ok(returnTo, "Certificate added to Waiting.");
}

export async function issueCertificate(formData: FormData): Promise<void> {
  const session = await requirePermission("student.certificate.approve");
  const requestId = Number(formData.get("id"));
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/students/certificates");
  if (!requestId) err(returnTo, "Certificate request not found.");

  const leavingDate = emptyToNull(formData.get("leavingDate"));
  const leavingReason = emptyToNull(formData.get("leavingReason"))?.slice(0, 200) ?? null;
  if (leavingDate && (!/^\d{4}-\d{2}-\d{2}$/.test(leavingDate) || leavingDate > todayKolkataIso())) {
    err(returnTo, "The date of leaving can't be in the future.");
  }

  let issued: Awaited<ReturnType<typeof issueCertificateRequest>>;
  try {
    issued = await issueCertificateRequest({
      requestId,
      actorUserId: session.userId,
      leaving: leavingDate && leavingReason ? { leavingDate, leavingReason } : null,
    });
  } catch (e) {
    if (e instanceof CertificateError) err(returnTo, e.message);
    if (isDuplicate(e)) err(returnTo, "That number was just used. Try again.");
    throw e;
  }
  await dispatchOutboxIds([issued.outboxId]);

  revalidateStudentPaths(issued.studentId);
  ok(returnTo, `Certificate ${issued.serialNo} issued.`);
}

/** Reject a waiting request (decision=rejected) or cancel an issued certificate (decision=cancelled). */
export async function closeCertificate(formData: FormData): Promise<void> {
  const session = await requirePermission("student.certificate.approve");
  const requestId = Number(formData.get("id"));
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/students/certificates");
  const to = formData.get("decision") === "cancelled" ? "cancelled" : "rejected";
  const reason = emptyToNull(formData.get("reason"))?.slice(0, 500);
  if (!requestId) err(returnTo, "Certificate request not found.");
  if (!reason) err(returnTo, "Give a reason.");

  let closed: Awaited<ReturnType<typeof closeCertificateRequest>>;
  try {
    closed = await closeCertificateRequest({ requestId, actorUserId: session.userId, to, reason });
  } catch (e) {
    if (e instanceof CertificateError) err(returnTo, e.message);
    throw e;
  }
  revalidateStudentPaths(closed.studentId);
  ok(returnTo, to === "rejected" ? "Request rejected." : `Certificate ${closed.serialNo ?? ""} cancelled.`);
}

export async function convertToAlumni(formData: FormData): Promise<void> {
  const session = await requirePermission("student.alumni.edit");
  const studentId = Number(formData.get("studentId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/students/directory/${studentId}`,
  );
  if (!studentId) err(returnTo, "Missing student id.");

  const graduationYearRaw = String(formData.get("graduationYear") ?? "").trim();
  const graduationYear = graduationYearRaw ? Number(graduationYearRaw) : null;

  const values = {
    studentId,
    graduationYear:
      graduationYear && Number.isFinite(graduationYear) ? graduationYear : null,
    currentEmployer: emptyToNull(formData.get("currentEmployer")),
    designation: emptyToNull(formData.get("designation")),
    contact: emptyToNull(formData.get("contact")),
  };

  try {
    await withTransaction(async (tx) => {
      await tx.insert(alumni).values(values).onDuplicateKeyUpdate({ set: values });
      await tx.update(student).set({ status: "alumni" }).where(eq(student.studentId, studentId));
      await recordAudit(
        {
          userId: session.userId,
          action: "alumni.convert",
          entityName: "student",
          entityId: studentId,
          newValue: values,
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) err(returnTo, "This student is already an alumnus.");
    throw error;
  }

  revalidateStudentPaths(studentId);
  ok(returnTo, "Student converted to alumni.");
}
