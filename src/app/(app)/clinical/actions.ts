"use server";

import { and, eq, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db } from "@/db";
import {
  clinicalArea,
  course,
  hospital,
  masterType,
  masterValue,
  procedureMaster,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { requirePermission } from "@/lib/auth";
import { validateMouDates } from "@/lib/clinical-rules";
import { isDuplicate } from "@/lib/db-errors";

function redirectWith(path: string, key: "error" | "notice", message: string): never {
  const clean = path.replace(/[?&](error|notice)=[^&]*/g, "").replace(/\?&/, "?");
  const sep = clean.includes("?") ? "&" : "?";
  redirect(`${clean}${sep}${key}=${encodeURIComponent(message)}`);
}
function err(path: string, message: string): never {
  redirectWith(path, "error", message);
}
function ok(path: string, message: string): never {
  redirectWith(path, "notice", message);
}

function back(formData: FormData, fallback: string): string {
  const raw = formData.get("returnTo");
  if (typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return fallback;
}

const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

const optionalDate = z
  .string()
  .trim()
  .optional()
  .transform((v) => (v ? v : null));

const PHONE_RE = /^(\+91[\s-]?)?[6-9]\d{9}$/;

function revalidateClinical(hospitalId?: number) {
  revalidatePath("/clinical");
  revalidatePath("/clinical/hospitals");
  if (hospitalId) revalidatePath(`/clinical/hospitals/${hospitalId}`);
}

// ---- Hospitals ---------------------------------------------------------------

const hospitalSchema = z.object({
  name: z.string().trim().min(2, "Hospital name is required").max(255),
  hospitalTypeId: z.coerce.number().int().positive("Select a hospital type"),
  address: optionalText(500),
  bedCount: z.coerce.number().int().min(0).max(100000).default(0),
  mouStartDate: optionalDate,
  mouValidTill: optionalDate,
  contactPerson: optionalText(255),
  phone: optionalText(20).refine((v) => !v || PHONE_RE.test(v.replace(/\s+/g, "")), {
    message: "Phone must be 10 digits (optionally prefixed with +91)",
  }),
  email: optionalText(255).refine((v) => !v || z.email().safeParse(v).success, {
    message: "Enter a valid email address",
  }),
});

function readHospitalForm(formData: FormData) {
  return hospitalSchema.safeParse({
    name: formData.get("name") ?? "",
    hospitalTypeId: formData.get("hospitalTypeId") ?? "",
    address: formData.get("address") ?? "",
    bedCount: formData.get("bedCount") || "0",
    mouStartDate: formData.get("mouStartDate") ?? "",
    mouValidTill: formData.get("mouValidTill") ?? "",
    contactPerson: formData.get("contactPerson") ?? "",
    phone: formData.get("phone") ?? "",
    email: formData.get("email") ?? "",
  });
}

async function resolveHospitalType(valueId: number) {
  const rows = await db
    .select({ valueId: masterValue.valueId, code: masterValue.code })
    .from(masterValue)
    .innerJoin(masterType, eq(masterType.masterTypeId, masterValue.masterTypeId))
    .where(and(eq(masterValue.valueId, valueId), eq(masterType.code, "hospital_type")))
    .limit(1);
  return rows[0] ?? null;
}

function firstIssue(error: z.ZodError): string {
  return error.issues[0]?.message ?? "Check the details and try again.";
}

export async function createHospital(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.hospital.add");
  const target = back(formData, "/clinical/hospitals");
  const parsed = readHospitalForm(formData);
  if (!parsed.success) err(target, firstIssue(parsed.error));
  const data = parsed.data;

  const dateError = validateMouDates(data.mouStartDate, data.mouValidTill);
  if (dateError) err(target, dateError);

  const type = await resolveHospitalType(data.hospitalTypeId);
  if (!type) err(target, "Selected hospital type was not found.");

  let hospitalId = 0;
  try {
    const res = await db.insert(hospital).values({
      name: data.name,
      hospitalTypeId: type.valueId,
      hospitalType: type.code.slice(0, 50),
      address: data.address,
      bedCount: data.bedCount,
      mouStartDate: data.mouStartDate,
      mouValidTill: data.mouValidTill,
      contactPerson: data.contactPerson,
      phone: data.phone,
      email: data.email,
      isActive: 1,
      createdBy: session.userId,
    });
    hospitalId = Number(res[0].insertId);
    await recordAudit({
      userId: session.userId,
      action: "hospital.create",
      entityName: "hospital",
      entityId: hospitalId,
      newValue: { ...data, hospitalType: type.code },
    });
  } catch (error) {
    if (isDuplicate(error)) err(target, "A hospital with this name already exists.");
    throw error;
  }

  revalidateClinical(hospitalId);
  ok(`/clinical/hospitals/${hospitalId}`, `Hospital '${data.name}' added. Now add its clinical areas.`);
}

export async function updateHospital(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.hospital.edit");
  const hospitalId = Number(formData.get("hospitalId"));
  const target = back(formData, `/clinical/hospitals/${hospitalId}`);
  if (!Number.isInteger(hospitalId) || hospitalId <= 0) err(target, "Missing hospital id.");

  const parsed = readHospitalForm(formData);
  if (!parsed.success) err(target, firstIssue(parsed.error));
  const data = parsed.data;

  const dateError = validateMouDates(data.mouStartDate, data.mouValidTill);
  if (dateError) err(target, dateError);

  const [existing] = await db
    .select()
    .from(hospital)
    .where(eq(hospital.hospitalId, hospitalId))
    .limit(1);
  if (!existing) err(target, "Hospital not found.");

  const type = await resolveHospitalType(data.hospitalTypeId);
  if (!type) err(target, "Selected hospital type was not found.");

  try {
    await db
      .update(hospital)
      .set({
        name: data.name,
        hospitalTypeId: type.valueId,
        hospitalType: type.code.slice(0, 50),
        address: data.address,
        bedCount: data.bedCount,
        mouStartDate: data.mouStartDate,
        mouValidTill: data.mouValidTill,
        contactPerson: data.contactPerson,
        phone: data.phone,
        email: data.email,
      })
      .where(eq(hospital.hospitalId, hospitalId));
    await recordAudit({
      userId: session.userId,
      action: "hospital.update",
      entityName: "hospital",
      entityId: hospitalId,
      oldValue: existing,
      newValue: { ...data, hospitalType: type.code },
    });
  } catch (error) {
    if (isDuplicate(error)) err(target, "Another hospital already uses this name.");
    throw error;
  }

  revalidateClinical(hospitalId);
  ok(target, `Hospital '${data.name}' updated.`);
}

export async function toggleHospitalActive(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.hospital.deactivate");
  const hospitalId = Number(formData.get("hospitalId"));
  const target = back(formData, "/clinical/hospitals");
  const isActive = Number(formData.get("isActive")) === 1 ? 1 : 0;
  if (!Number.isInteger(hospitalId) || hospitalId <= 0) err(target, "Missing hospital id.");

  const [existing] = await db
    .select({ name: hospital.name, isActive: hospital.isActive })
    .from(hospital)
    .where(eq(hospital.hospitalId, hospitalId))
    .limit(1);
  if (!existing) err(target, "Hospital not found.");

  if (isActive === 0) {
    const activeAreas = await db
      .select({ areaId: clinicalArea.areaId })
      .from(clinicalArea)
      .where(and(eq(clinicalArea.hospitalId, hospitalId), eq(clinicalArea.isActive, 1)))
      .limit(1);
    if (activeAreas.length > 0) {
      err(target, `Deactivate the active clinical areas of '${existing.name}' first.`);
    }
  }

  await db.update(hospital).set({ isActive }).where(eq(hospital.hospitalId, hospitalId));
  await recordAudit({
    userId: session.userId,
    action: isActive ? "hospital.activate" : "hospital.deactivate",
    entityName: "hospital",
    entityId: hospitalId,
    oldValue: { isActive: existing.isActive },
    newValue: { isActive },
  });

  revalidateClinical(hospitalId);
  ok(target, `Hospital '${existing.name}' ${isActive ? "activated" : "deactivated"}.`);
}

// ---- Clinical areas ------------------------------------------------------------

const areaSchema = z.object({
  name: z.string().trim().min(2, "Area / ward name is required").max(150),
  specialty: optionalText(150),
  studentCapacity: z.coerce
    .number()
    .int("Capacity must be a whole number")
    .min(1, "Student capacity must be at least 1")
    .max(1000),
});

function readAreaForm(formData: FormData) {
  return areaSchema.safeParse({
    name: formData.get("name") ?? "",
    specialty: formData.get("specialty") ?? "",
    studentCapacity: formData.get("studentCapacity") ?? "",
  });
}

export async function createClinicalArea(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.area.add");
  const hospitalId = Number(formData.get("hospitalId"));
  const target = back(formData, `/clinical/hospitals/${hospitalId}`);
  if (!Number.isInteger(hospitalId) || hospitalId <= 0) err(target, "Missing hospital id.");

  const parsed = readAreaForm(formData);
  if (!parsed.success) err(target, firstIssue(parsed.error));
  const data = parsed.data;

  const [h] = await db
    .select({ isActive: hospital.isActive })
    .from(hospital)
    .where(eq(hospital.hospitalId, hospitalId))
    .limit(1);
  if (!h) err(target, "Hospital not found.");
  if (h.isActive !== 1) err(target, "Activate the hospital before adding clinical areas.");

  try {
    const res = await db.insert(clinicalArea).values({
      hospitalId,
      name: data.name,
      specialty: data.specialty,
      studentCapacity: data.studentCapacity,
      isActive: 1,
      createdBy: session.userId,
    });
    await recordAudit({
      userId: session.userId,
      action: "clinical_area.create",
      entityName: "clinical_area",
      entityId: Number(res[0].insertId),
      newValue: { hospitalId, ...data },
    });
  } catch (error) {
    if (isDuplicate(error)) err(target, "This hospital already has an area with that name.");
    throw error;
  }

  revalidateClinical(hospitalId);
  ok(target, `Clinical area '${data.name}' added.`);
}

export async function updateClinicalArea(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.area.edit");
  const areaId = Number(formData.get("areaId"));
  const target = back(formData, "/clinical/hospitals");
  if (!Number.isInteger(areaId) || areaId <= 0) err(target, "Missing area id.");

  const parsed = readAreaForm(formData);
  if (!parsed.success) err(target, firstIssue(parsed.error));
  const data = parsed.data;

  const [existing] = await db
    .select()
    .from(clinicalArea)
    .where(eq(clinicalArea.areaId, areaId))
    .limit(1);
  if (!existing) err(target, "Clinical area not found.");

  const clash = await db
    .select({ areaId: clinicalArea.areaId })
    .from(clinicalArea)
    .where(
      and(
        eq(clinicalArea.hospitalId, existing.hospitalId),
        eq(clinicalArea.name, data.name),
        ne(clinicalArea.areaId, areaId),
      ),
    )
    .limit(1);
  if (clash.length > 0) err(target, "This hospital already has an area with that name.");

  await db
    .update(clinicalArea)
    .set({ name: data.name, specialty: data.specialty, studentCapacity: data.studentCapacity })
    .where(eq(clinicalArea.areaId, areaId));
  await recordAudit({
    userId: session.userId,
    action: "clinical_area.update",
    entityName: "clinical_area",
    entityId: areaId,
    oldValue: existing,
    newValue: data,
  });

  revalidateClinical(existing.hospitalId);
  ok(target, `Clinical area '${data.name}' updated.`);
}

export async function toggleClinicalAreaActive(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.area.deactivate");
  const areaId = Number(formData.get("areaId"));
  const target = back(formData, "/clinical/hospitals");
  const isActive = Number(formData.get("isActive")) === 1 ? 1 : 0;
  if (!Number.isInteger(areaId) || areaId <= 0) err(target, "Missing area id.");

  const [existing] = await db
    .select({
      name: clinicalArea.name,
      hospitalId: clinicalArea.hospitalId,
      isActive: clinicalArea.isActive,
      hospitalActive: hospital.isActive,
    })
    .from(clinicalArea)
    .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
    .where(eq(clinicalArea.areaId, areaId))
    .limit(1);
  if (!existing) err(target, "Clinical area not found.");
  if (isActive === 1 && existing.hospitalActive !== 1) {
    err(target, "Activate the hospital before activating its areas.");
  }

  await db.update(clinicalArea).set({ isActive }).where(eq(clinicalArea.areaId, areaId));
  await recordAudit({
    userId: session.userId,
    action: isActive ? "clinical_area.activate" : "clinical_area.deactivate",
    entityName: "clinical_area",
    entityId: areaId,
    oldValue: { isActive: existing.isActive },
    newValue: { isActive },
  });

  revalidateClinical(existing.hospitalId);
  ok(target, `Clinical area '${existing.name}' ${isActive ? "activated" : "deactivated"}.`);
}

// ---- Procedure master ------------------------------------------------------------

const procedureSchema = z.object({
  courseId: z.coerce.number().int().positive("Select a course"),
  name: z.string().trim().min(2, "Procedure name is required").max(255),
  category: optionalText(100),
  requiredCount: z.coerce.number().int("Required count must be a whole number").min(0).max(1000),
  sortOrder: z.coerce.number().int().min(0).max(100000).default(0),
});

function readProcedureForm(formData: FormData) {
  return procedureSchema.safeParse({
    courseId: formData.get("courseId") ?? "",
    name: formData.get("name") ?? "",
    category: formData.get("category") ?? "",
    requiredCount: formData.get("requiredCount") || "0",
    sortOrder: formData.get("sortOrder") || "0",
  });
}

function revalidateProcedures() {
  revalidatePath("/clinical");
  revalidatePath("/clinical/procedures");
}

export async function createProcedure(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.procedure.add");
  const target = back(formData, "/clinical/procedures");
  const parsed = readProcedureForm(formData);
  if (!parsed.success) err(target, firstIssue(parsed.error));
  const data = parsed.data;

  const [c] = await db
    .select({ courseId: course.courseId, isActive: course.isActive })
    .from(course)
    .where(eq(course.courseId, data.courseId))
    .limit(1);
  if (!c) err(target, "Selected course was not found.");
  if (c.isActive !== 1) err(target, "Selected course is inactive.");

  try {
    const res = await db.insert(procedureMaster).values({
      courseId: data.courseId,
      name: data.name,
      category: data.category,
      requiredCount: data.requiredCount,
      sortOrder: data.sortOrder,
      isActive: 1,
      createdBy: session.userId,
    });
    await recordAudit({
      userId: session.userId,
      action: "procedure_master.create",
      entityName: "procedure_master",
      entityId: Number(res[0].insertId),
      newValue: data,
    });
  } catch (error) {
    if (isDuplicate(error)) err(target, "This course already has a procedure with that name.");
    throw error;
  }

  revalidateProcedures();
  ok(target, `Procedure '${data.name}' added.`);
}

export async function updateProcedure(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.procedure.edit");
  const procedureId = Number(formData.get("procedureId"));
  const target = back(formData, "/clinical/procedures");
  if (!Number.isInteger(procedureId) || procedureId <= 0) err(target, "Missing procedure id.");

  const parsed = readProcedureForm(formData);
  if (!parsed.success) err(target, firstIssue(parsed.error));
  const data = parsed.data;

  const [existing] = await db
    .select()
    .from(procedureMaster)
    .where(eq(procedureMaster.procedureId, procedureId))
    .limit(1);
  if (!existing) err(target, "Procedure not found.");

  try {
    await db
      .update(procedureMaster)
      .set({
        courseId: data.courseId,
        name: data.name,
        category: data.category,
        requiredCount: data.requiredCount,
        sortOrder: data.sortOrder,
      })
      .where(eq(procedureMaster.procedureId, procedureId));
    await recordAudit({
      userId: session.userId,
      action: "procedure_master.update",
      entityName: "procedure_master",
      entityId: procedureId,
      oldValue: existing,
      newValue: data,
    });
  } catch (error) {
    if (isDuplicate(error)) err(target, "This course already has a procedure with that name.");
    throw error;
  }

  revalidateProcedures();
  ok(target, `Procedure '${data.name}' updated.`);
}

export async function toggleProcedureActive(formData: FormData): Promise<void> {
  const session = await requirePermission("clinical.procedure.deactivate");
  const procedureId = Number(formData.get("procedureId"));
  const target = back(formData, "/clinical/procedures");
  const isActive = Number(formData.get("isActive")) === 1 ? 1 : 0;
  if (!Number.isInteger(procedureId) || procedureId <= 0) err(target, "Missing procedure id.");

  const [existing] = await db
    .select({ name: procedureMaster.name, isActive: procedureMaster.isActive })
    .from(procedureMaster)
    .where(eq(procedureMaster.procedureId, procedureId))
    .limit(1);
  if (!existing) err(target, "Procedure not found.");

  await db
    .update(procedureMaster)
    .set({ isActive })
    .where(eq(procedureMaster.procedureId, procedureId));
  await recordAudit({
    userId: session.userId,
    action: isActive ? "procedure_master.activate" : "procedure_master.deactivate",
    entityName: "procedure_master",
    entityId: procedureId,
    oldValue: { isActive: existing.isActive },
    newValue: { isActive },
  });

  revalidateProcedures();
  ok(target, `Procedure '${existing.name}' ${isActive ? "activated" : "deactivated"}.`);
}
