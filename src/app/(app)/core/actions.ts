"use server";

import bcrypt from "bcryptjs";
import { and, asc, count, eq, inArray, isNull, ne } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction } from "@/db";
import {
  academicYear,
  department,
  feeHead,
  institution,
  leaveEntitlement,
  masterType,
  masterValue,
  messageOutbox,
  messageTemplate,
  permission,
  programme,
  reminderRule,
  role,
  rolePermission,
  staff,
  student,
  userAccount,
  userRole,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { DEFAULT_REQUIRED_DOCS } from "@/lib/admission-rules";
import {
  buildMasterExtra,
  codeFromLabel,
  planMasterMove,
} from "@/lib/master-catalog";
import { recomputeStudentHoursFromSessions } from "@/lib/hours";
import { recomputeAllAttendanceSummaries } from "@/lib/attendance";
import { SEED_MESSAGE_TEMPLATES } from "@/lib/c1-defaults";
import { isDuplicate } from "@/lib/db-errors";
import { isLockedMasterValue, masterLabelError } from "@/lib/master-locks";
import {
  documentTypesNeededForAdmission,
  getMaster,
  parseExtra,
} from "@/lib/masters";
import {
  ATTENDANCE_RECOMPUTE_KEYS,
  HOURS_RECOMPUTE_KEYS,
  buildRequiredDocs,
  getSettingDef,
  parseSettingInput,
  type DocChoice,
  type SettingDef,
} from "@/lib/settings-registry";
import {
  cancelOutboxMessage,
  dispatchOutboxIds,
  processOutbox,
  queueMessage,
  retryAllFailed,
  retryOutboxMessage,
} from "@/lib/messaging/outbox";
import { getSetting, listSettings, setSetting } from "@/lib/settings";
import { datesOverlap } from "@/lib/structure";
import {
  leaveRuleKind,
  planLeaveRuleCopy,
  suggestLabel,
  yearDetailsProblem,
} from "@/lib/academic-year-rules";
import { listYears } from "@/lib/academic-years";
import { ensureStaffLeaveBalancesForAcademicYear } from "@/lib/leave";
import { saveNotNeeded } from "@/lib/year-steps";
import { canSkip } from "@/lib/year-steps-rules";
import {
  getPrincipalName,
  normalisePrincipalName,
  PRINCIPAL_NAME_SETTING,
} from "@/lib/letterhead";
import {
  defaultPermissionsFor,
  isBuiltInRole,
  roleChangeProblem,
} from "@/lib/role-rules";
import {
  checkTemplate,
  getTemplateDef,
  templateLabel,
} from "@/lib/template-registry";
import {
  loginSyncNote,
  STUDENT_ROLE_NAME,
  syncLoginActive,
  syncLoginEmail,
} from "@/lib/users/account-sync";
import {
  createUserAccount,
  resetUserPasswordByAdmin,
} from "@/lib/users/create-user-account";
import { checkRoleGrant } from "@/lib/users/role-grant";

function emptyToNull(value: string | null | undefined): string | null {
  const trimmed = value?.trim();
  return trimmed ? trimmed : null;
}

/** Adds ?error= / ?notice= to a path, keeping any #anchor at the end. */
function withMessage(
  path: string,
  param: "error" | "notice",
  message: string,
): string {
  const hashAt = path.indexOf("#");
  const base = hashAt >= 0 ? path.slice(0, hashAt) : path;
  const hash = hashAt >= 0 ? path.slice(hashAt) : "";
  const clean = base
    .replace(/[?&](error|notice)=[^&]*/g, "")
    .replace(/\?&/, "?");
  const sep = clean.includes("?") ? "&" : "?";
  return `${clean}${sep}${param}=${encodeURIComponent(message)}${hash}`;
}

function err(path: string, message: string): never {
  redirect(withMessage(path, "error", message));
}

function ok(path: string, message: string): never {
  redirect(withMessage(path, "notice", message));
}

/**
 * Returns the page to send the user back to after an action: the form's
 * `returnTo` value when it is a local path, otherwise the action's own page.
 */
function back(formData: FormData, fallback: string): string {
  const raw = formData.get("returnTo");
  if (typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//")) {
    return raw;
  }
  return fallback;
}

// ---- Institution -----------------------------------------------------------

/** Landline or mobile: digits with optional +, spaces, hyphens, brackets. */
const INSTITUTION_PHONE_RE = /^\+?[0-9(][0-9\s\-()]{5,18}$/;

const required = (label: string, max: number) =>
  z
    .string({ error: `${label} is required.` })
    .trim()
    .min(1, `${label} is required.`)
    .max(max, `${label} is too long.`);

const institutionSchema = z.object({
  institutionId: z.coerce.number().optional(),
  name: required("Institution name", 255),
  councilRegNo: required("Council registration no.", 100),
  universityAffiliation: required("University affiliation", 255),
  address: required("Address", 500),
  phone: required("Phone", 20).regex(
    INSTITUTION_PHONE_RE,
    "Enter a valid phone number.",
  ),
  email: required("Email", 255).email("Enter a valid email address."),
  website: z.string().trim().max(500).optional(),
  logoUrl: z.string().trim().max(500).optional(),
});

export async function saveInstitution(formData: FormData): Promise<void> {
  const session = await requirePermission("core.institution.edit");
  const target = back(formData, "/core/institution");
  const principalName = normalisePrincipalName(formData.get("principalName"));
  if (principalName.length > 150) {
    err(target, "The Principal's name is too long (150 characters at most).");
  }
  const prevPrincipal = (await getPrincipalName()) ?? "";
  const principalChanged =
    formData.has("principalName") && principalName !== prevPrincipal;
  const parsed = institutionSchema.safeParse({
    institutionId: formData.get("institutionId"),
    name: formData.get("name"),
    councilRegNo: formData.get("councilRegNo"),
    universityAffiliation: formData.get("universityAffiliation"),
    address: formData.get("address"),
    phone: formData.get("phone"),
    email: formData.get("email"),
    website: formData.get("website") ?? "",
    logoUrl: formData.has("logoUrl")
      ? (formData.get("logoUrl") ?? "")
      : undefined,
  });
  if (!parsed.success) {
    err(
      target,
      parsed.error.issues[0]?.message ??
        "Please check the institution details.",
    );
  }

  const data = parsed.data;
  const values = {
    name: data.name,
    councilRegNo: emptyToNull(data.councilRegNo),
    universityAffiliation: emptyToNull(data.universityAffiliation),
    address: emptyToNull(data.address),
    phone: emptyToNull(data.phone),
    email: emptyToNull(data.email),
    website: emptyToNull(data.website),
    ...(data.logoUrl !== undefined
      ? { logoUrl: emptyToNull(data.logoUrl) }
      : {}),
  };

  if (data.institutionId) {
    const institutionId = data.institutionId;

    const existing = await db
      .select()
      .from(institution)
      .where(eq(institution.institutionId, institutionId))
      .limit(1);

    if (existing.length === 0) err(target, "Institution not found.");
    const prev = existing[0];
    const nextLogoUrl =
      data.logoUrl !== undefined
        ? emptyToNull(data.logoUrl)
        : (prev.logoUrl ?? null);

    const institutionSame =
      prev.name === values.name &&
      (prev.councilRegNo ?? null) === values.councilRegNo &&
      (prev.universityAffiliation ?? null) === values.universityAffiliation &&
      (prev.address ?? null) === values.address &&
      (prev.phone ?? null) === values.phone &&
      (prev.email ?? null) === values.email &&
      (prev.website ?? null) === values.website &&
      (prev.logoUrl ?? null) === nextLogoUrl;

    if (institutionSame && !principalChanged)
      ok(target, "No changes were made.");

    if (!institutionSame) {
      await withTransaction(async (tx) => {
        await tx
          .update(institution)
          .set(values)
          .where(eq(institution.institutionId, institutionId));
        await recordAudit(
          {
            userId: session.userId,
            action: "institution.update",
            entityName: "institution",
            entityId: institutionId,
            oldValue: prev,
            newValue: values,
          },
          tx,
        );
      });
    }
  } else {
    await withTransaction(async (tx) => {
      const result = await tx.insert(institution).values(values);
      const newId = Number(result[0].insertId);
      await recordAudit(
        {
          userId: session.userId,
          action: "institution.create",
          entityName: "institution",
          entityId: newId,
          newValue: values,
        },
        tx,
      );
    });
  }

  if (principalChanged) {
    await setSetting({
      key: PRINCIPAL_NAME_SETTING,
      value: principalName,
      description:
        "Principal's name, printed under the signature on certificates.",
      module: "institution",
      actorUserId: session.userId,
    });
  }

  revalidatePath("/core/institution");
  revalidatePath("/core");
  revalidatePath("/", "layout");
  ok(
    target,
    data.institutionId ? "Institution updated." : "Institution created.",
  );
}

// ---- Departments -----------------------------------------------------------

export async function createDepartment(formData: FormData): Promise<void> {
  const session = await requirePermission("core.department.add");
  const target = back(formData, "/core/departments");
  const name = String(formData.get("name") ?? "").trim();
  const institutionIdRaw = String(formData.get("institutionId") ?? "").trim();

  if (!name) err(target, "Department name is required.");
  if (!institutionIdRaw) {
    err(target, "Please set up an institution before adding departments.");
  }
  const institutionId = Number(institutionIdRaw);

  try {
    const result = await db.insert(department).values({ name, institutionId });
    await recordAudit({
      userId: session.userId,
      action: "department.create",
      entityName: "department",
      entityId: Number(result[0].insertId),
      newValue: { name, institutionId },
    });
  } catch (error) {
    if (isDuplicate(error))
      err(target, "A department with this name already exists.");
    throw error;
  }

  revalidatePath("/core/departments");
  revalidatePath("/core");
  ok(target, `Department '${name}' created.`);
}

export async function toggleDepartmentActive(
  formData: FormData,
): Promise<void> {
  const session = await requirePermission("core.department.deactivate");
  const target = back(formData, "/core/departments");
  const deptId = Number(formData.get("deptId"));
  const isActive = Number(formData.get("isActive")) === 1 ? 1 : 0;
  if (!deptId) err(target, "Missing department id.");

  const existing = await db
    .select()
    .from(department)
    .where(eq(department.deptId, deptId))
    .limit(1);
  if (existing.length === 0) err(target, "Department not found.");
  const current = existing[0];

  if (current.isActive === isActive) {
    ok(
      target,
      `Department '${current.name}' is already ${isActive ? "active" : "inactive"}.`,
    );
  }

  await db
    .update(department)
    .set({ isActive })
    .where(eq(department.deptId, deptId));

  await recordAudit({
    userId: session.userId,
    action: isActive ? "department.activate" : "department.deactivate",
    entityName: "department",
    entityId: deptId,
    oldValue: { isActive: current.isActive },
    newValue: { isActive },
  });

  revalidatePath("/core/departments");
  revalidatePath("/core/structure");
  revalidatePath("/core");
  ok(
    target,
    `Department '${current.name}' ${isActive ? "activated" : "deactivated"}.`,
  );
}

// ---- Programmes ------------------------------------------------------------

const programmeSchema = z.object({
  deptId: z.coerce.number(),
  name: z.string().trim().min(1).max(100),
  durationYears: z.coerce.number().int().min(0).max(10),
  totalSemesters: z.coerce.number().int().min(0).max(20),
});

export async function createProgramme(formData: FormData): Promise<void> {
  const session = await requirePermission("core.programme.add");
  const target = back(formData, "/core/programmes");
  const parsed = programmeSchema.safeParse({
    deptId: formData.get("deptId"),
    name: formData.get("name"),
    durationYears: formData.get("durationYears") || "0",
    totalSemesters: formData.get("totalSemesters") || "0",
  });
  if (!parsed.success) err(target, "Please check the programme details.");
  if (!parsed.data.deptId) err(target, "Please select a department.");

  const result = await db.insert(programme).values(parsed.data);
  await recordAudit({
    userId: session.userId,
    action: "programme.create",
    entityName: "programme",
    entityId: Number(result[0].insertId),
    newValue: parsed.data,
  });

  revalidatePath("/core/programmes");
  revalidatePath("/core");
  ok(target, `Programme '${parsed.data.name}' created.`);
}

export async function updateProgramme(formData: FormData): Promise<void> {
  const session = await requirePermission("core.programme.edit");
  const target = back(formData, "/core/programmes");
  const programmeId = Number(formData.get("programmeId"));
  const parsed = programmeSchema.safeParse({
    deptId: formData.get("deptId"),
    name: formData.get("name"),
    durationYears: formData.get("durationYears") || "0",
    totalSemesters: formData.get("totalSemesters") || "0",
  });
  if (!programmeId || !parsed.success)
    err(target, "Please check the programme details.");

  const existing = await db
    .select()
    .from(programme)
    .where(eq(programme.programmeId, programmeId))
    .limit(1);
  if (existing.length === 0) err(target, "Programme not found.");
  const prev = existing[0];

  const noChange =
    prev.deptId === parsed.data.deptId &&
    prev.name === parsed.data.name &&
    prev.durationYears === parsed.data.durationYears &&
    prev.totalSemesters === parsed.data.totalSemesters;

  if (noChange) ok(target, `No changes were made for '${parsed.data.name}'.`);

  await db
    .update(programme)
    .set(parsed.data)
    .where(eq(programme.programmeId, programmeId));

  await recordAudit({
    userId: session.userId,
    action: "programme.update",
    entityName: "programme",
    entityId: programmeId,
    oldValue: prev,
    newValue: parsed.data,
  });

  revalidatePath("/core/programmes");
  revalidatePath("/core/structure");
  revalidatePath("/core");
  ok(target, `Programme '${parsed.data.name}' updated.`);
}

export async function toggleProgrammeActive(formData: FormData): Promise<void> {
  const session = await requirePermission("core.programme.deactivate");
  const target = back(formData, "/core/programmes");
  const programmeId = Number(formData.get("programmeId"));
  const isActive = Number(formData.get("isActive")) === 1 ? 1 : 0;
  if (!programmeId) err(target, "Missing programme id.");

  const existing = await db
    .select()
    .from(programme)
    .where(eq(programme.programmeId, programmeId))
    .limit(1);
  if (existing.length === 0) err(target, "Programme not found.");
  const current = existing[0];

  if (current.isActive === isActive) {
    ok(
      target,
      `Programme '${current.name}' is already ${isActive ? "active" : "inactive"}.`,
    );
  }

  await db
    .update(programme)
    .set({ isActive })
    .where(eq(programme.programmeId, programmeId));

  await recordAudit({
    userId: session.userId,
    action: isActive ? "programme.activate" : "programme.deactivate",
    entityName: "programme",
    entityId: programmeId,
    oldValue: { isActive: current.isActive },
    newValue: { isActive },
  });

  revalidatePath("/core/programmes");
  revalidatePath("/core/structure");
  revalidatePath("/core");
  ok(
    target,
    `Programme '${current.name}' ${isActive ? "activated" : "deactivated"}.`,
  );
}

// ---- Academic years --------------------------------------------------------

const AY_PAGE = "/core/academic-years";
const ayTarget = (ayId: number) => `${AY_PAGE}?open=${ayId}#ay-${ayId}`;

function readYearForm(formData: FormData) {
  return {
    label: String(formData.get("label") ?? "").trim(),
    startDate: String(formData.get("startDate") ?? "").trim(),
    endDate: String(formData.get("endDate") ?? "").trim(),
  };
}

/** Another year whose dates overlap these, if any. */
async function overlappingYear(
  startDate: string,
  endDate: string,
  exceptAyId?: number,
) {
  const rows = await db.select().from(academicYear);
  return (
    rows.find(
      (y) =>
        y.ayId !== exceptAyId &&
        datesOverlap(startDate, endDate, y.startDate, y.endDate),
    ) ?? null
  );
}

export async function createAcademicYear(formData: FormData): Promise<void> {
  const session = await requirePermission("core.academic-year.add");
  const target = back(formData, AY_PAGE);
  const input = readYearForm(formData);
  const problem = yearDetailsProblem(input);
  if (problem) err(target, problem);
  const label = input.label || suggestLabel(input.startDate, input.endDate);

  const [inst] = await db
    .select({ institutionId: institution.institutionId })
    .from(institution)
    .limit(1);
  if (!inst) err(target, "Fill in Core → Institution first.");

  const clash = await overlappingYear(input.startDate, input.endDate);
  if (clash) err(target, `These dates overlap ${clash.label}.`);

  let id = 0;
  try {
    id = await withTransaction(async (tx) => {
      const result = await tx.insert(academicYear).values({
        institutionId: inst.institutionId,
        label,
        startDate: input.startDate,
        endDate: input.endDate,
        isCurrent: 0,
      });
      const newId = Number(result[0].insertId);
      await recordAudit(
        {
          userId: session.userId,
          action: "academic_year.create",
          entityName: "academic_year",
          entityId: newId,
          newValue: {
            label,
            startDate: input.startDate,
            endDate: input.endDate,
          },
        },
        tx,
      );
      return newId;
    });
  } catch (error) {
    if (isDuplicate(error))
      err(target, `There is already a year called ${label}.`);
    throw error;
  }

  revalidatePath(AY_PAGE);
  revalidatePath("/core/structure");
  revalidatePath("/core");
  ok(
    ayTarget(id),
    `${label} added. Its steps are below.`,
  );
}

export async function updateAcademicYear(formData: FormData): Promise<void> {
  const session = await requirePermission("core.academic-year.edit");
  const ayId = Number(formData.get("ayId"));
  const target = ayId ? ayTarget(ayId) : AY_PAGE;
  const input = readYearForm(formData);
  const problem = yearDetailsProblem(input);
  if (problem) err(target, problem);
  const label = input.label || suggestLabel(input.startDate, input.endDate);

  const [existing] = await db
    .select()
    .from(academicYear)
    .where(eq(academicYear.ayId, ayId))
    .limit(1);
  if (!existing) err(AY_PAGE, "Academic year not found.");

  if (
    existing.label === label &&
    existing.startDate === input.startDate &&
    existing.endDate === input.endDate
  ) {
    ok(target, "No changes were made.");
  }

  const clash = await overlappingYear(input.startDate, input.endDate, ayId);
  if (clash) err(target, `These dates overlap ${clash.label}.`);

  try {
    await withTransaction(async (tx) => {
      await tx
        .update(academicYear)
        .set({ label, startDate: input.startDate, endDate: input.endDate })
        .where(eq(academicYear.ayId, ayId));
      await recordAudit(
        {
          userId: session.userId,
          action: "academic_year.update",
          entityName: "academic_year",
          entityId: ayId,
          oldValue: {
            label: existing.label,
            startDate: existing.startDate,
            endDate: existing.endDate,
          },
          newValue: {
            label,
            startDate: input.startDate,
            endDate: input.endDate,
          },
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error))
      err(target, `There is already a year called ${label}.`);
    throw error;
  }

  revalidatePath(AY_PAGE);
  revalidatePath("/core/structure");
  revalidatePath("/core");
  ok(target, `${label} updated.`);
}

/**
 * Makes a year current, after the page has shown what is still missing. Also
 * creates staff leave balances for that year, carrying forward from the year
 * before, so staff can apply for leave straight away.
 */
export async function setCurrentAcademicYear(
  formData: FormData,
): Promise<void> {
  const session = await requirePermission("core.academic-year.edit");
  const ayId = Number(formData.get("id"));
  if (!ayId) err(AY_PAGE, "Missing academic year.");
  if (formData.get("confirm") !== "1") {
    redirect(`${AY_PAGE}?confirm=${ayId}#ay-${ayId}`);
  }

  const years = await db.select().from(academicYear);
  const next = years.find((y) => y.ayId === ayId);
  if (!next) err(AY_PAGE, "Academic year not found.");
  if (next.isCurrent === 1)
    ok(ayTarget(ayId), `${next.label} is already the current year.`);
  const prev = years.find((y) => y.isCurrent === 1) ?? null;

  await withTransaction(async (tx) => {
    await tx
      .update(academicYear)
      .set({ isCurrent: 0 })
      .where(eq(academicYear.isCurrent, 1));
    await tx
      .update(academicYear)
      .set({ isCurrent: 1 })
      .where(eq(academicYear.ayId, ayId));
    await recordAudit(
      {
        userId: session.userId,
        action: "academic_year.set_current",
        entityName: "academic_year",
        entityId: ayId,
        oldValue: prev ? { currentAyId: prev.ayId, label: prev.label } : null,
        newValue: { currentAyId: ayId, label: next.label },
      },
      tx,
    );
  });

  let balanceNote = "";
  try {
    const summary = await ensureStaffLeaveBalancesForAcademicYear({
      ayId,
      actorUserId: session.userId,
    });
    balanceNote =
      summary.balancesUpserted > 0
        ? ` Leave balances were created for ${summary.staffProcessed} staff.`
        : " No staff leave balances were created because this year has no staff leave rules yet.";
  } catch (error) {
    console.error("[academic-year] staff leave balances failed:", error);
    balanceNote =
      " Staff leave balances could not be created; use Staff → Leave Rules.";
  }

  revalidatePath(AY_PAGE);
  revalidatePath("/", "layout");
  ok(ayTarget(ayId), `${next.label} is now the current year.${balanceNote}`);
}

/** Puts a step of getting a year ready aside as not needed, or takes it back. */
export async function setYearStep(formData: FormData): Promise<void> {
  const session = await requirePermission("core.academic-year.edit");
  const ayId = Number(formData.get("ayId"));
  const step = String(formData.get("step") ?? "");
  const year = (await listYears()).find((y) => y.ayId === ayId);
  if (!year) err(AY_PAGE, "Academic year not found.");
  if (!canSkip(step)) err(ayTarget(ayId), "This step is always needed.");
  await saveNotNeeded({
    ayId,
    step,
    notNeeded: formData.get("notNeeded") === "1",
    userId: session.userId,
  });
  revalidatePath(AY_PAGE);
  redirect(ayTarget(ayId));
}

/**
 * Copies last year's leave rules (staff and/or student, by the user's
 * permissions) into a year, skipping rules the year already has.
 */
export async function copyLeaveRulesToYear(formData: FormData): Promise<void> {
  const session = await requireAnyPermission([
    "staff.leave_rule.add",
    "student.leave_rule.add",
  ]);
  const ayId = Number(formData.get("ayId"));
  const fromAyId = Number(formData.get("fromAyId"));
  const target = ayId ? ayTarget(ayId) : AY_PAGE;
  if (!ayId || !fromAyId || ayId === fromAyId)
    err(target, "Choose the year to copy from.");

  const allowed = {
    staff: hasPermission(session, "staff.leave_rule.add"),
    student: hasPermission(session, "student.leave_rule.add"),
  };
  const years = await db
    .select({ ayId: academicYear.ayId, label: academicYear.label })
    .from(academicYear)
    .where(inArray(academicYear.ayId, [ayId, fromAyId]));
  const to = years.find((y) => y.ayId === ayId);
  const from = years.find((y) => y.ayId === fromAyId);
  if (!to || !from) err(target, "Academic year not found.");

  const [source, existing] = await Promise.all([
    db
      .select()
      .from(leaveEntitlement)
      .where(eq(leaveEntitlement.ayId, fromAyId)),
    db.select().from(leaveEntitlement).where(eq(leaveEntitlement.ayId, ayId)),
  ]);
  const { copy, alreadyThere } = planLeaveRuleCopy(source, existing, allowed);
  if (copy.length === 0) {
    ok(
      target,
      alreadyThere > 0
        ? `${to.label} already has all of ${from.label}'s leave rules.`
        : `${from.label} has no leave rules to copy.`,
    );
  }

  await withTransaction(async (tx) => {
    await tx.insert(leaveEntitlement).values(
      copy.map((r) => ({
        leaveTypeId: r.leaveTypeId,
        ayId,
        designationId: r.designationId,
        programmeId: r.programmeId,
        yearNo: r.yearNo,
        allowedDays: r.allowedDays,
        carryForwardDays: r.carryForwardDays,
        maxConsecutiveDays: r.maxConsecutiveDays,
        minNoticeDays: r.minNoticeDays,
        requiresDocument: r.requiresDocument,
        halfDayAllowed: r.halfDayAllowed,
        allowExceed: r.allowExceed,
        isActive: r.isActive,
        createdBy: session.userId,
      })),
    );
    await recordAudit(
      {
        userId: session.userId,
        action: "leave_rule.copy_year",
        entityName: "leave_entitlement",
        entityId: `${fromAyId}->${ayId}`,
        newValue: {
          from: from.label,
          to: to.label,
          copied: copy.length,
          staff: copy.filter((r) => leaveRuleKind(r) === "staff").length,
          student: copy.filter((r) => leaveRuleKind(r) === "student").length,
          skippedExisting: alreadyThere,
          sourceRuleIds: copy.map((r) => r.id),
        },
      },
      tx,
    );
  });

  revalidatePath(AY_PAGE);
  revalidatePath("/staff/leave-rules");
  revalidatePath("/students/leave-rules");
  ok(
    target,
    `Copied ${copy.length} leave rule${copy.length === 1 ? "" : "s"} from ${from.label} to ${to.label}. Check the days on the Leave Rules pages.`,
  );
}

// ---- Users -----------------------------------------------------------------

const userSchema = z.object({
  name: z.string().trim().max(150).optional(),
  username: z.string().trim().max(100).optional(),
  email: z.string().trim().email().max(255).optional().or(z.literal("")),
  phone: z.string().trim().max(20).optional(),
  password: z.string().optional(),
});

export async function createUser(formData: FormData): Promise<void> {
  const session = await requirePermission("core.user.add");
  const target = back(formData, "/core/users");
  const parsed = userSchema.safeParse({
    name: formData.get("name") ?? "",
    username: formData.get("username") ?? "",
    email: formData.get("email") ?? "",
    phone: formData.get("phone") ?? "",
    password: formData.get("password") ?? "",
  });

  const rawRoleIds = formData
    .getAll("roleIds")
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0);
  const singleRoleId = Number(formData.get("roleId"));
  const roleIds =
    rawRoleIds.length > 0
      ? [...new Set(rawRoleIds)]
      : Number.isInteger(singleRoleId) && singleRoleId > 0
        ? [singleRoleId]
        : [];

  if (!parsed.success || roleIds.length === 0) {
    err(target, "Check user details and select at least one role.");
  }
  const grantError = await checkRoleGrant(session, roleIds);
  if (grantError) err(target, grantError);
  if (await includesStudentRole(roleIds)) {
    err(
      target,
      "Student logins are made on admission or from the student's record, not here.",
    );
  }

  const email = emptyToNull(parsed.data.email);
  const phone = emptyToNull(parsed.data.phone);
  const username = emptyToNull(parsed.data.username);
  const name = parsed.data.name?.trim() || username || email || "ERP User";
  const manualPassword = parsed.data.password?.trim() ?? "";

  let noticeMsg = "User created.";
  if (email && !manualPassword) {
    try {
      const created = await createUserAccount({
        email,
        phone,
        name,
        username,
        roleIds,
        actorUserId: session.userId,
        sendCredentialsEmail: true,
      });
      const delivery = await dispatchOutboxIds([created.outboxId]);
      noticeMsg =
        delivery.sent > 0
          ? `Login '${created.username}' created and its login details emailed.`
          : `Login '${created.username}' created, but the email hasn't gone yet. Check Outbox.`;
    } catch (error) {
      if (isDuplicate(error)) {
        err(target, "That username or email is already in use.");
      }
      err(
        target,
        error instanceof Error ? error.message : "Failed to create user.",
      );
    }
  } else {
    if (!username || username.length < 3) {
      err(
        target,
        "Enter a username (at least 3 characters), or an email to make one from.",
      );
    }
    if (manualPassword.length < 8) {
      err(
        target,
        "Without an email, enter a temporary password of at least 8 characters.",
      );
    }
    const passwordHash = await bcrypt.hash(manualPassword, 10);
    const { queueMessage } = await import("@/lib/messaging/outbox");
    const { getSetting } = await import("@/lib/settings");
    const { env } = await import("@/lib/env");
    const [instRows, appBaseUrl] = await Promise.all([
      db.select({ name: institution.name }).from(institution).limit(1),
      getSetting<string>("auth.app_base_url", env.APP_BASE_URL),
    ]);

    try {
      let manualOutboxId: number | null = null;
      await withTransaction(async (tx) => {
        const result = await tx.insert(userAccount).values({
          username,
          email,
          phone,
          passwordHash,
          status: "active",
          mustChangePassword: 1,
        });
        const id = Number(result[0].insertId);
        for (const roleId of roleIds) {
          await tx.insert(userRole).values({ userId: id, roleId });
        }
        let outboxId: number | null = null;
        if (email) {
          outboxId = await queueMessage(
            {
              channel: "email",
              toAddress: email,
              templateCode: "user_credentials",
              variables: {
                name,
                username,
                temp_password: manualPassword,
                login_url: `${appBaseUrl.replace(/\/+$/, "")}/login`,
                institution_name: instRows[0]?.name ?? env.APP_NAME,
              },
              relatedEntity: "user_account",
              relatedId: id,
            },
            tx,
          );
          manualOutboxId = outboxId;
        }
        await recordAudit(
          {
            userId: session.userId,
            action: "user.create",
            entityName: "user_account",
            entityId: id,
            newValue: { username, email, phone, roleIds, outboxId },
          },
          tx,
        );
      });
      if (manualOutboxId) {
        const delivery = await dispatchOutboxIds([manualOutboxId]);
        noticeMsg =
          delivery.sent > 0
            ? `Login '${username}' created and its login details emailed.`
            : `Login '${username}' created, but the email hasn't gone yet. Check Outbox.`;
      } else {
        noticeMsg = `Login '${username}' created. Give them the temporary password; they must change it when they first sign in.`;
      }
    } catch (error) {
      if (isDuplicate(error)) {
        err(target, "That username or email is already in use.");
      }
      err(
        target,
        error instanceof Error ? error.message : "Failed to create user.",
      );
    }
  }

  revalidatePath("/core/users");
  revalidatePath("/core/outbox");
  revalidatePath("/core");
  ok(target, noticeMsg);
}

export async function updateUserRoles(formData: FormData): Promise<void> {
  const session = await requirePermission("core.user.edit");
  const target = back(formData, "/core/users");
  const userId = Number(formData.get("userId"));
  const roleIds = [
    ...new Set(
      formData
        .getAll("roleIds")
        .map((v) => Number(v))
        .filter((n) => Number.isInteger(n) && n > 0),
    ),
  ];

  if (!userId || roleIds.length === 0) {
    err(target, "Select at least one role for this user.");
  }
  const [linkedStudent] = await db
    .select({ studentId: student.studentId })
    .from(student)
    .where(eq(student.userId, userId))
    .limit(1);
  if (linkedStudent)
    err(
      target,
      "A student's login keeps the Student role; it can't be changed here.",
    );
  const grantError = await checkRoleGrant(session, roleIds);
  if (grantError) err(target, grantError);
  if (await includesStudentRole(roleIds)) {
    err(
      target,
      "The Student role comes with admission; it can't be given here.",
    );
  }

  const currentRoles = await db
    .select({ roleId: role.roleId, isSuper: role.isSuper, name: role.name })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.roleId))
    .where(eq(userRole.userId, userId));

  const nextSuperRoles = await db
    .select({ roleId: role.roleId })
    .from(role)
    .where(and(inArray(role.roleId, roleIds), eq(role.isSuper, 1)));

  const wasSuper = currentRoles.some((r) => r.isSuper === 1);
  if (wasSuper && nextSuperRoles.length === 0) {
    const [activeSupers] = await db
      .select({ value: count() })
      .from(userRole)
      .innerJoin(role, eq(userRole.roleId, role.roleId))
      .innerJoin(userAccount, eq(userRole.userId, userAccount.userId))
      .where(and(eq(role.isSuper, 1), eq(userAccount.status, "active")));
    if (activeSupers.value <= 1) {
      err(
        target,
        "Cannot remove Super Admin from the last active super administrator.",
      );
    }
  }

  await withTransaction(async (tx) => {
    await tx.delete(userRole).where(eq(userRole.userId, userId));
    for (const rId of roleIds) {
      await tx.insert(userRole).values({ userId, roleId: rId });
    }
    await recordAudit(
      {
        userId: session.userId,
        action: "user.roles_update",
        entityName: "user_account",
        entityId: userId,
        oldValue: { roleIds: currentRoles.map((r) => r.roleId) },
        newValue: { roleIds },
      },
      tx,
    );
  });

  revalidatePath("/core/users");
  revalidatePath("/core");
  ok(target, "Roles saved.");
}

export async function adminResetUserPassword(
  formData: FormData,
): Promise<void> {
  const session = await requirePermission("core.user.reset_password");
  const target = back(formData, "/core/users");
  const userId = Number(formData.get("userId"));
  const manualTemp = String(formData.get("manualPassword") ?? "").trim();
  if (!userId) err(target, "Missing user id.");

  const rows = await db
    .select()
    .from(userAccount)
    .where(eq(userAccount.userId, userId))
    .limit(1);
  if (rows.length === 0) err(target, "User account not found.");

  const targetUser = rows[0];
  let noticeMsg = "Password reset.";

  if (targetUser.email && !manualTemp) {
    const res = await resetUserPasswordByAdmin({
      userId,
      actorUserId: session.userId,
    });
    const delivery = await dispatchOutboxIds([res.outboxId]);
    noticeMsg =
      delivery.sent > 0
        ? `New temporary password emailed to '${targetUser.username}'. They are signed out everywhere.`
        : `Password reset for '${targetUser.username}', but the email hasn't gone yet. Check Outbox. They are signed out everywhere.`;
  } else {
    if (manualTemp.length < 8) {
      err(
        target,
        "This login has no email: enter a temporary password of at least 8 characters.",
      );
    }
    const passwordHash = await bcrypt.hash(manualTemp, 10);
    await db
      .update(userAccount)
      .set({
        passwordHash,
        mustChangePassword: 1,
        passwordResetToken: null,
        resetExpiresAt: null,
      })
      .where(eq(userAccount.userId, userId));
    await recordAudit({
      userId: session.userId,
      action: "user.admin_reset_password",
      entityName: "user_account",
      entityId: userId,
      newValue: { mustChangePassword: 1 },
    });
    noticeMsg = `Password reset for '${targetUser.username}'. Give them the temporary password; they are signed out everywhere and must change it when they next sign in.`;
  }

  revalidatePath("/core/users");
  revalidatePath("/core/outbox");
  revalidatePath("/core");
  ok(target, noticeMsg);
}

export async function setUserStatus(formData: FormData): Promise<void> {
  const session = await requirePermission("core.user.edit");
  const target = back(formData, "/core/users");
  const userId = Number(formData.get("id"));
  const status = formData.get("status");
  if (!userId || (status !== "active" && status !== "inactive")) {
    err(target, "Invalid status change.");
  }
  if (userId === session.userId) {
    err(target, "You cannot change your own status.");
  }

  if (status === "inactive") {
    const userRoles = await db
      .select({ isSuper: role.isSuper })
      .from(userRole)
      .innerJoin(role, eq(userRole.roleId, role.roleId))
      .where(eq(userRole.userId, userId));
    if (userRoles.some((r) => r.isSuper === 1)) {
      const [activeSupers] = await db
        .select({ value: count() })
        .from(userRole)
        .innerJoin(role, eq(userRole.roleId, role.roleId))
        .innerJoin(userAccount, eq(userRole.userId, userAccount.userId))
        .where(and(eq(role.isSuper, 1), eq(userAccount.status, "active")));
      if (activeSupers.value <= 1) {
        err(
          target,
          "This is the last active Super Admin; it can't be switched off.",
        );
      }
    }
  }

  await db
    .update(userAccount)
    .set({ status })
    .where(eq(userAccount.userId, userId));
  await recordAudit({
    userId: session.userId,
    action: "user.set_status",
    entityName: "user_account",
    entityId: userId,
    newValue: { status },
  });

  revalidatePath("/core/users");
  revalidatePath("/core");
  ok(
    target,
    status === "active"
      ? "Login switched on."
      : "Login switched off. They are signed out straight away.",
  );
}

/** True when any of these roles is the Student role. */
async function includesStudentRole(
  roleIds: readonly number[],
): Promise<boolean> {
  if (roleIds.length === 0) return false;
  const rows = await db
    .select({ roleId: role.roleId })
    .from(role)
    .where(
      and(inArray(role.roleId, [...roleIds]), eq(role.name, STUDENT_ROLE_NAME)),
    )
    .limit(1);
  return rows.length > 0;
}

const contactSchema = z.object({
  email: z
    .string()
    .trim()
    .email("Enter a valid email address.")
    .max(255)
    .or(z.literal("")),
  phone: z
    .string()
    .trim()
    .max(20)
    .refine(
      (v) => v === "" || /^\+?[\d\s-]{10,16}$/.test(v),
      "Enter a valid phone number.",
    ),
});

/** Changes a login's email and phone; a linked staff or student record gets the same. */
export async function updateUserContact(formData: FormData): Promise<void> {
  const session = await requirePermission("core.user.edit");
  const target = back(formData, "/core/users");
  const userId = Number(formData.get("userId"));
  const parsed = contactSchema.safeParse({
    email: formData.get("email") ?? "",
    phone: formData.get("phone") ?? "",
  });
  if (!userId) err(target, "Missing user.");
  if (!parsed.success)
    err(
      target,
      parsed.error.issues[0]?.message ?? "Check the email and phone.",
    );
  const email = emptyToNull(parsed.data.email);
  const phone = emptyToNull(parsed.data.phone);

  const [account] = await db
    .select()
    .from(userAccount)
    .where(eq(userAccount.userId, userId))
    .limit(1);
  if (!account) err(target, "Login not found.");
  if (email) {
    const clash = await db
      .select({ userId: userAccount.userId })
      .from(userAccount)
      .where(and(eq(userAccount.email, email), ne(userAccount.userId, userId)))
      .limit(1);
    if (clash.length > 0) err(target, "Another login already uses that email.");
  }

  const [linkedStaff] = await db
    .select({ staffId: staff.staffId })
    .from(staff)
    .where(eq(staff.userId, userId))
    .limit(1);
  const [linkedStudent] = await db
    .select({ studentId: student.studentId })
    .from(student)
    .where(eq(student.userId, userId))
    .limit(1);

  await withTransaction(async (tx) => {
    await tx
      .update(userAccount)
      .set({ email, phone })
      .where(eq(userAccount.userId, userId));
    if (linkedStaff)
      await tx
        .update(staff)
        .set({ email, phone })
        .where(eq(staff.staffId, linkedStaff.staffId));
    if (linkedStudent) {
      await tx
        .update(student)
        .set({ email, phone })
        .where(eq(student.studentId, linkedStudent.studentId));
    }
    await recordAudit(
      {
        userId: session.userId,
        action: "user.contact_update",
        entityName: "user_account",
        entityId: userId,
        oldValue: { email: account.email, phone: account.phone },
        newValue: {
          email,
          phone,
          staffId: linkedStaff?.staffId ?? null,
          studentId: linkedStudent?.studentId ?? null,
        },
      },
      tx,
    );
  });

  revalidatePath("/core/users");
  ok(
    target,
    `Contact details saved for '${account.username}'${
      linkedStaff
        ? " and their staff record"
        : linkedStudent
          ? " and their student record"
          : ""
    }.`,
  );
}

/** Links a login that belongs to nobody to a staff member who has no login. */
export async function linkUserToStaff(formData: FormData): Promise<void> {
  const session = await requirePermission("core.user.edit");
  const target = back(formData, "/core/users");
  const userId = Number(formData.get("userId"));
  const staffId = Number(formData.get("staffId"));
  if (!userId || !staffId) err(target, "Choose a staff member.");

  const [account] = await db
    .select()
    .from(userAccount)
    .where(eq(userAccount.userId, userId))
    .limit(1);
  if (!account) err(target, "Login not found.");
  const [alreadyStaff] = await db
    .select({ staffId: staff.staffId })
    .from(staff)
    .where(eq(staff.userId, userId))
    .limit(1);
  const [alreadyStudent] = await db
    .select({ studentId: student.studentId })
    .from(student)
    .where(eq(student.userId, userId))
    .limit(1);
  if (alreadyStaff || alreadyStudent)
    err(target, "This login already belongs to someone.");
  const [member] = await db
    .select({
      staffId: staff.staffId,
      name: staff.name,
      userId: staff.userId,
      email: staff.email,
      status: staff.status,
    })
    .from(staff)
    .where(eq(staff.staffId, staffId))
    .limit(1);
  if (!member) err(target, "Staff member not found.");
  if (member.userId) err(target, `${member.name} already has a login.`);

  await withTransaction(async (tx) => {
    await tx
      .update(staff)
      .set({ userId })
      .where(and(eq(staff.staffId, staffId), isNull(staff.userId)));
    await recordAudit(
      {
        userId: session.userId,
        action: "staff.link_login",
        entityName: "staff",
        entityId: staffId,
        oldValue: { userId: null },
        newValue: { userId, username: account.username },
      },
      tx,
    );
  });
  // The login takes the staff email when it has none; an inactive staff record switches the login off.
  const mail = account.email
    ? "unchanged"
    : await syncLoginEmail({
        userId,
        email: member.email,
        actorUserId: session.userId,
      });
  const active =
    member.status === "inactive"
      ? await syncLoginActive({
          userId,
          active: false,
          actorUserId: session.userId,
          reason: "linked to an inactive staff record",
        })
      : "unchanged";

  revalidatePath("/core/users");
  revalidatePath(`/staff/directory/${staffId}`);
  ok(
    target,
    `'${account.username}' is now ${member.name}'s login.${loginSyncNote(active, mail)}`,
  );
}

// ---- Roles & permission matrix ---------------------------------------------

const ROLES_PAGE = "/core/roles";

function roleTarget(roleId: number): string {
  return `${ROLES_PAGE}?role=${roleId}`;
}

const roleSchema = z.object({
  name: z.string().trim().min(2, "Enter a role name.").max(100),
  description: z.string().trim().max(255).optional(),
});

type RoleRow = typeof role.$inferSelect;
type SessionLike = {
  userId: number;
  isSuper: boolean;
  roles: string[];
  permissions: string[];
};

async function loadRole(roleId: number, target: string): Promise<RoleRow> {
  if (!roleId) err(target, "Missing role.");
  const [row] = await db
    .select()
    .from(role)
    .where(eq(role.roleId, roleId))
    .limit(1);
  if (!row) err(target, "Role not found.");
  return row;
}

async function roleGrantCodes(roleId: number): Promise<string[]> {
  const rows = await db
    .select({ code: permission.code })
    .from(rolePermission)
    .innerJoin(
      permission,
      eq(rolePermission.permissionId, permission.permissionId),
    )
    .where(eq(rolePermission.roleId, roleId));
  return rows.map((r) => r.code);
}

/**
 * Replaces a role's permissions after the safety checks: never the Super Admin role; the editor's limits.
 * Returns why it was refused (nothing is changed then), or null once saved.
 */
async function applyRolePermissions(
  session: SessionLike,
  target: RoleRow,
  requested: readonly string[],
  action: string,
): Promise<string | null> {
  if (target.isSuper === 1)
    return "Super Admin always has every permission; it can't be changed.";
  const perms = await db
    .select({ permissionId: permission.permissionId, code: permission.code })
    .from(permission);
  const byCode = new Map(perms.map((p) => [p.code, p.permissionId]));
  const codes = [...new Set(requested.filter((c) => byCode.has(c)))];

  const previous = await roleGrantCodes(target.roleId);
  const prevSet = new Set(previous);
  const problem = roleChangeProblem({
    actorIsSuper: session.isSuper,
    actorRoleNames: session.roles,
    actorPermissions: session.permissions,
    roleName: target.name,
    adding: codes.filter((c) => !prevSet.has(c)),
  });
  if (problem) return problem;

  await withTransaction(async (tx) => {
    await tx
      .delete(rolePermission)
      .where(eq(rolePermission.roleId, target.roleId));
    for (const code of codes) {
      await tx
        .insert(rolePermission)
        .values({ roleId: target.roleId, permissionId: byCode.get(code)! });
    }
    await recordAudit(
      {
        userId: session.userId,
        action,
        entityName: "role",
        entityId: target.roleId,
        oldValue: { permissions: previous },
        newValue: { permissions: codes },
      },
      tx,
    );
  });
  return null;
}

export async function createRole(formData: FormData): Promise<void> {
  const session = await requirePermission("core.role.add");
  const parsed = roleSchema.safeParse({
    name: formData.get("name"),
    description: formData.get("description") ?? "",
  });
  if (!parsed.success)
    err(ROLES_PAGE, parsed.error.issues[0]?.message ?? "Enter a role name.");
  const copyFrom = Number(formData.get("copyFromRoleId") ?? 0);
  let source: RoleRow | null = null;
  if (copyFrom) {
    source = await loadRole(copyFrom, ROLES_PAGE);
    if (source.isSuper === 1)
      err(ROLES_PAGE, "Super Admin can't be copied. Start from another role.");
  }

  let roleId = 0;
  try {
    const result = await db.insert(role).values({
      name: parsed.data.name,
      description: emptyToNull(parsed.data.description),
      isSuper: 0,
      isActive: 1,
    });
    roleId = Number(result[0].insertId);
    await recordAudit({
      userId: session.userId,
      action: "role.create",
      entityName: "role",
      entityId: roleId,
      newValue: { ...parsed.data, copiedFrom: source?.name ?? null },
    });
  } catch (error) {
    if (isDuplicate(error))
      err(ROLES_PAGE, "A role with this name already exists.");
    throw error;
  }

  let note = "";
  if (source) {
    const created = await loadRole(roleId, ROLES_PAGE);
    const codes = await roleGrantCodes(source.roleId);
    const problem = await applyRolePermissions(
      session,
      created,
      codes,
      "role.permissions_copy",
    );
    if (problem)
      err(
        roleTarget(roleId),
        `Role '${parsed.data.name}' created with no permissions. ${problem}`,
      );
    note = ` Started with the permissions of ${source.name}.`;
  }

  revalidatePath(ROLES_PAGE);
  revalidatePath("/core");
  ok(roleTarget(roleId), `Role '${parsed.data.name}' created.${note}`);
}

/** Renames a custom role and edits any role's description. Built-in role names are used by the ERP and stay. */
export async function updateRoleDetails(formData: FormData): Promise<void> {
  const session = await requirePermission("core.role.edit");
  const roleId = Number(formData.get("roleId"));
  const target = roleTarget(roleId);
  const current = await loadRole(roleId, target);
  if (!session.isSuper && session.roles.includes(current.name)) {
    err(
      target,
      "You can't change a role you hold yourself. Ask a Super Admin.",
    );
  }
  const builtIn = isBuiltInRole(current.name) || current.isSuper === 1;
  const parsed = roleSchema.safeParse({
    name: builtIn ? current.name : formData.get("name"),
    description: formData.get("description") ?? "",
  });
  if (!parsed.success)
    err(target, parsed.error.issues[0]?.message ?? "Check the name.");
  if (!builtIn && isBuiltInRole(parsed.data.name))
    err(target, "That name belongs to a built-in role.");

  try {
    await db
      .update(role)
      .set({
        name: parsed.data.name,
        description: emptyToNull(parsed.data.description),
      })
      .where(eq(role.roleId, roleId));
  } catch (error) {
    if (isDuplicate(error))
      err(target, "A role with this name already exists.");
    throw error;
  }
  await recordAudit({
    userId: session.userId,
    action: "role.update",
    entityName: "role",
    entityId: roleId,
    oldValue: { name: current.name, description: current.description },
    newValue: {
      name: parsed.data.name,
      description: emptyToNull(parsed.data.description),
    },
  });

  revalidatePath(ROLES_PAGE);
  revalidatePath("/core/users");
  ok(target, `Saved '${parsed.data.name}'.`);
}

export async function toggleRoleStatus(formData: FormData): Promise<void> {
  const session = await requirePermission("core.role.deactivate");
  const roleId = Number(formData.get("roleId"));
  const target = roleTarget(roleId);
  const nextActive = Number(formData.get("isActive")) === 1 ? 1 : 0;
  const targetRole = await loadRole(roleId, target);

  if (nextActive === 0) {
    if (targetRole.isSuper === 1)
      err(target, "The Super Admin role can't be switched off.");
    if (targetRole.name === STUDENT_ROLE_NAME) {
      err(
        target,
        "The Student role can't be switched off: every student would lose access.",
      );
    }
    if (!session.isSuper && session.roles.includes(targetRole.name)) {
      err(target, "You can't switch off a role you hold yourself.");
    }
  }

  await db
    .update(role)
    .set({ isActive: nextActive })
    .where(eq(role.roleId, roleId));
  await recordAudit({
    userId: session.userId,
    action: "role.set_active",
    entityName: "role",
    entityId: roleId,
    oldValue: { isActive: targetRole.isActive },
    newValue: { isActive: nextActive },
  });

  revalidatePath(ROLES_PAGE);
  revalidatePath("/core");
  ok(
    target,
    nextActive
      ? `Role '${targetRole.name}' switched on.`
      : `Role '${targetRole.name}' switched off. People who hold it lose its permissions straight away.`,
  );
}

export type SaveRolePermissionsState = { error: string } | null;

/**
 * Saves the ticked permissions. A refusal comes back as `{ error }` instead of a redirect, so the
 * page keeps the unsaved ticks (a redirect with new search params remounts it).
 */
export async function saveRolePermissions(
  _prev: SaveRolePermissionsState,
  formData: FormData,
): Promise<SaveRolePermissionsState> {
  const session = await requirePermission("core.role.edit");
  const roleId = Number(formData.get("roleId"));
  const target = roleTarget(roleId);
  if (!roleId) return { error: "Missing role." };
  const [current] = await db
    .select()
    .from(role)
    .where(eq(role.roleId, roleId))
    .limit(1);
  if (!current) return { error: "Role not found." };
  const problem = await applyRolePermissions(
    session,
    current,
    formData.getAll("perm").map(String),
    "role.permissions_update",
  );
  if (problem) return { error: problem };

  revalidatePath(ROLES_PAGE);
  revalidatePath("/core");
  ok(target, `Permissions saved for ${current.name}.`);
}

/** Puts a built-in role's permissions back to the ERP's defaults. */
export async function resetRolePermissions(formData: FormData): Promise<void> {
  const session = await requirePermission("core.role.edit");
  const roleId = Number(formData.get("roleId"));
  const target = roleTarget(roleId);
  const current = await loadRole(roleId, target);
  const defaults = defaultPermissionsFor(current.name);
  if (!defaults) err(target, "Only built-in roles have default permissions.");
  const problem = await applyRolePermissions(
    session,
    current,
    defaults,
    "role.permissions_reset",
  );
  if (problem) err(target, problem);

  revalidatePath(ROLES_PAGE);
  revalidatePath("/core");
  ok(target, `${current.name} is back to its default permissions.`);
}

// ---- Masters ---------------------------------------------------------------

const masterTypeSchema = z.object({
  code: z
    .string()
    .trim()
    .min(2)
    .max(100)
    .regex(
      /^[a-z0-9_]+$/,
      "Use lowercase letters, numbers, and underscores only",
    ),
  name: z.string().trim().min(1).max(150),
  description: z.string().trim().max(500).optional(),
});

export async function createMasterType(formData: FormData): Promise<void> {
  const session = await requirePermission("core.master.add");
  const target = back(formData, "/core/masters");
  const parsed = masterTypeSchema.safeParse({
    code: formData.get("code"),
    name: formData.get("name"),
    description: formData.get("description") ?? "",
  });
  if (!parsed.success) {
    err(target, parsed.error.issues[0]?.message ?? "Invalid master type.");
  }

  try {
    const res = await db.insert(masterType).values({
      code: parsed.data.code,
      name: parsed.data.name,
      description: emptyToNull(parsed.data.description),
      isSystem: 0,
    });
    const newId = Number(res[0].insertId);
    await recordAudit({
      userId: session.userId,
      action: "master_type.create",
      entityName: "master_type",
      entityId: newId,
      newValue: parsed.data,
    });
  } catch (error) {
    if (isDuplicate(error))
      err(target, "A master type with this code already exists.");
    throw error;
  }

  revalidatePath("/core/masters");
  revalidatePath("/core");
  const nextUrl = target.startsWith("/core/masters")
    ? `/core/masters?type=${encodeURIComponent(parsed.data.code)}`
    : target;
  ok(nextUrl, `Master type '${parsed.data.name}' created.`);
}

const masterValueSchema = z.object({
  masterTypeId: z.coerce.number().int().positive(),
  code: z
    .string()
    .trim()
    .max(100)
    .regex(
      /^[a-zA-Z0-9_.-]*$/,
      "The code may contain only letters, numbers, _, - and .",
    ),
  label: z.string().trim().min(1, "Enter a label.").max(150),
  sortOrder: z.coerce.number().int().default(0),
});

/** Reads a form's setting fields for a list (see master-catalog). */
function formReader(formData: FormData) {
  return (name: string) => {
    const v = formData.get(name);
    return typeof v === "string" ? v : null;
  };
}

export async function createMasterValue(formData: FormData): Promise<void> {
  const session = await requirePermission("core.master.add");
  const target = back(formData, "/core/masters");
  const parsed = masterValueSchema.safeParse({
    masterTypeId: formData.get("masterTypeId"),
    code: formData.get("code") ?? "",
    label: formData.get("label"),
    sortOrder: formData.get("sortOrder") || "0",
  });
  if (!parsed.success) {
    err(target, parsed.error.issues[0]?.message ?? "Invalid master value.");
  }

  const typeCode = await masterTypeCode(parsed.data.masterTypeId);
  if (!typeCode) err(target, "That list no longer exists.");
  const labelError = masterLabelError(typeCode, parsed.data.label);
  if (labelError) err(target, labelError);

  const built = buildMasterExtra(typeCode, formReader(formData), null);
  if ("error" in built) err(target, built.error);
  const extraJson = built.extra;

  const taken = await db
    .select({ code: masterValue.code })
    .from(masterValue)
    .where(eq(masterValue.masterTypeId, parsed.data.masterTypeId));
  const code =
    parsed.data.code ||
    codeFromLabel(
      parsed.data.label,
      taken.map((t) => t.code),
    );
  if (taken.some((t) => t.code.toLowerCase() === code.toLowerCase())) {
    err(
      target,
      `The code “${code}” is already used in this list. Pick another.`,
    );
  }

  try {
    const res = await db.insert(masterValue).values({
      masterTypeId: parsed.data.masterTypeId,
      code,
      label: parsed.data.label,
      sortOrder: parsed.data.sortOrder,
      isActive: 1,
      extra: extraJson as never,
    });
    await recordAudit({
      userId: session.userId,
      action: "master_value.create",
      entityName: "master_value",
      entityId: Number(res[0].insertId),
      newValue: { ...parsed.data, code, extra: extraJson },
    });
  } catch (error) {
    if (isDuplicate(error))
      err(target, "That value code already exists for this list.");
    throw error;
  }

  revalidatePath("/core/masters");
  revalidatePath("/core");
  ok(target, `Added “${parsed.data.label}”.`);
}

async function masterTypeCode(masterTypeId: number): Promise<string | null> {
  const [row] = await db
    .select({ code: masterType.code })
    .from(masterType)
    .where(eq(masterType.masterTypeId, masterTypeId))
    .limit(1);
  return row?.code ?? null;
}

export async function updateMasterValue(formData: FormData): Promise<void> {
  const session = await requirePermission("core.master.edit");
  const target = back(formData, "/core/masters");
  const valueId = Number(formData.get("valueId"));
  const label = String(formData.get("label") ?? "").trim();
  const sortOrder = Number(formData.get("sortOrder") ?? 0);

  if (!valueId || !label || !Number.isFinite(sortOrder)) {
    err(target, "Provide valid label and sort order.");
  }
  if (label.length > 150) err(target, "Keep the label to 150 characters.");

  const existing = await db
    .select()
    .from(masterValue)
    .where(eq(masterValue.valueId, valueId))
    .limit(1);
  if (existing.length === 0) err(target, "Master value not found.");
  const typeCode = await masterTypeCode(existing[0].masterTypeId);
  const labelError = masterLabelError(typeCode, label);
  if (labelError) err(target, labelError);

  const oldExtra = parseExtra(existing[0].extra);
  const built = buildMasterExtra(typeCode, formReader(formData), oldExtra);
  if ("error" in built) err(target, built.error);
  const extraJson = built.extra;

  await db
    .update(masterValue)
    .set({ label, sortOrder: Math.trunc(sortOrder), extra: extraJson as never })
    .where(eq(masterValue.valueId, valueId));

  await recordAudit({
    userId: session.userId,
    action: "master_value.update",
    entityName: "master_value",
    entityId: valueId,
    oldValue: {
      label: existing[0].label,
      sortOrder: existing[0].sortOrder,
      extra: oldExtra,
    },
    newValue: { label, sortOrder: Math.trunc(sortOrder), extra: extraJson },
  });

  revalidatePath("/core/masters");
  revalidatePath("/core");
  ok(target, `Saved “${label}”.`);
}

/** Moves a shown value one place up or down its dropdown. */
export async function moveMasterValue(formData: FormData): Promise<void> {
  const session = await requirePermission("core.master.edit");
  const target = back(formData, "/core/masters");
  const valueId = Number(formData.get("valueId"));
  const direction = formData.get("direction") === "up" ? "up" : "down";
  if (!valueId) err(target, "Missing value id.");

  const [row] = await db
    .select({
      masterTypeId: masterValue.masterTypeId,
      label: masterValue.label,
    })
    .from(masterValue)
    .where(eq(masterValue.valueId, valueId))
    .limit(1);
  if (!row) err(target, "Master value not found.");

  const shown = await db
    .select({ valueId: masterValue.valueId, sortOrder: masterValue.sortOrder })
    .from(masterValue)
    .where(
      and(
        eq(masterValue.masterTypeId, row.masterTypeId),
        eq(masterValue.isActive, 1),
      ),
    )
    .orderBy(asc(masterValue.sortOrder), asc(masterValue.label));
  const moves = planMasterMove(shown, valueId, direction);
  if (moves.length === 0)
    ok(
      target,
      `“${row.label}” is already at the ${direction === "up" ? "top" : "bottom"}.`,
    );

  await withTransaction(async (tx) => {
    for (const m of moves) {
      await tx
        .update(masterValue)
        .set({ sortOrder: m.to })
        .where(eq(masterValue.valueId, m.valueId));
    }
  });
  for (const m of moves) {
    await recordAudit({
      userId: session.userId,
      action: "master_value.reorder",
      entityName: "master_value",
      entityId: m.valueId,
      oldValue: { sortOrder: m.from },
      newValue: { sortOrder: m.to },
    });
  }

  revalidatePath("/core/masters");
  ok(target, `Moved “${row.label}” ${direction}.`);
}

export async function toggleMasterValueActive(
  formData: FormData,
): Promise<void> {
  const session = await requirePermission("core.master.deactivate");
  const target = back(formData, "/core/masters");
  const valueId = Number(formData.get("valueId"));
  const isActive = Number(formData.get("isActive")) === 1 ? 1 : 0;
  if (!valueId) err(target, "Missing value id.");

  const existing = await db
    .select()
    .from(masterValue)
    .where(eq(masterValue.valueId, valueId))
    .limit(1);
  if (existing.length === 0) err(target, "Master value not found.");
  const typeCode = await masterTypeCode(existing[0].masterTypeId);
  if (!isActive && isLockedMasterValue(typeCode, existing[0].code)) {
    err(
      target,
      `“${existing[0].label}” is used by the system and can't be hidden. You can still rename it.`,
    );
  }
  if (!isActive && typeCode === "document_type") {
    const needed = await documentTypesNeededForAdmission();
    if (needed.has(existing[0].code)) {
      err(
        target,
        `“${existing[0].label}” is needed before admission (Settings → Admissions). Take it off that list first.`,
      );
    }
  }

  await db
    .update(masterValue)
    .set({ isActive })
    .where(eq(masterValue.valueId, valueId));

  await recordAudit({
    userId: session.userId,
    action: isActive ? "master_value.activate" : "master_value.deactivate",
    entityName: "master_value",
    entityId: valueId,
    oldValue: { isActive: existing[0].isActive },
    newValue: { isActive },
  });

  revalidatePath("/core/masters");
  revalidatePath("/core");
  ok(
    target,
    `“${existing[0].label}” ${isActive ? "is shown again" : "is now hidden"}.`,
  );
}

// ---- Settings --------------------------------------------------------------

/** Saves one setting from the Settings page, checked against its entry in the settings list. */
export async function saveSetting(formData: FormData): Promise<void> {
  const session = await requirePermission("core.setting.edit");
  const key = String(formData.get("key") ?? "").trim();
  const def = getSettingDef(key);
  const target = `/core/settings${def ? `?group=${def.group}` : ""}`;
  if (!def) err(target, "That setting can't be changed here.");

  const parsed = parseSettingInput(def, (name) => {
    const v = formData.get(name);
    return typeof v === "string" ? v : null;
  });
  if (!parsed.ok) err(target, parsed.error);

  if (def.kind === "fee_head") {
    const [head] = await db
      .select({ name: feeHead.name })
      .from(feeHead)
      .where(
        and(eq(feeHead.name, String(parsed.value)), eq(feeHead.isActive, 1)),
      )
      .limit(1);
    if (!head) err(target, "Choose an active fee head.");
  }

  await setSetting({
    key,
    value: parsed.value,
    module: def.module,
    actorUserId: session.userId,
  });

  const extra = await recountAttendance([key], session.userId);

  revalidatePath("/core/settings");
  revalidatePath("/core");
  ok(target, `Saved "${def.label}".${extra}`);
}

/** Works out again what was stored with the old rule; says so in the message. */
async function recountAttendance(keys: readonly string[], userId: number): Promise<string> {
  if (keys.some((k) => HOURS_RECOMPUTE_KEYS.includes(k))) await recomputeStudentHoursFromSessions({ actorUserId: userId });
  if (!keys.some((k) => ATTENDANCE_RECOMPUTE_KEYS.includes(k))) return "";
  const res = await recomputeAllAttendanceSummaries(userId);
  return ` Exam eligibility re-checked for ${res.enrollmentsUpdated} enrolment${res.enrollmentsUpdated === 1 ? "" : "s"}.`;
}

export type SaveSettingsState = { error: string } | null;

/**
 * Saves several settings of one group at once (the Settings page's save bar).
 * The form names each setting in `key` and its fields as `<key>::<field>`.
 * Every value is checked first, so nothing is saved if one is wrong; the
 * problem comes back as `error` (no redirect, so the page keeps the edits).
 * Values that didn't change are skipped; each change gets its own audit row.
 */
export async function saveSettings(
  _prev: SaveSettingsState,
  formData: FormData,
): Promise<SaveSettingsState> {
  const session = await requirePermission("core.setting.edit");
  const group = String(formData.get("group") ?? "");
  const target = `/core/settings${/^[a-z]+$/.test(group) ? `?group=${group}` : ""}`;
  const keys = [
    ...new Set(formData.getAll("key").map((k) => String(k).trim())),
  ].filter(Boolean);
  if (keys.length === 0) ok(target, "Nothing to save.");

  const current = new Map(
    (await listSettings()).map((r) => [r.key, r.value as unknown]),
  );
  const changes: Array<{ def: SettingDef; value: unknown }> = [];
  for (const key of keys) {
    const def = getSettingDef(key);
    if (!def || def.kind === "boolean") {
      return { error: "That setting can't be changed here." };
    }
    const parsed = parseSettingInput(def, (name) => {
      const v = formData.get(`${key}::${name}`);
      return typeof v === "string" ? v : null;
    });
    if (!parsed.ok) return { error: parsed.error };
    if (def.kind === "fee_head") {
      const [head] = await db
        .select({ name: feeHead.name })
        .from(feeHead)
        .where(
          and(eq(feeHead.name, String(parsed.value)), eq(feeHead.isActive, 1)),
        )
        .limit(1);
      if (!head) return { error: `"${def.label}": choose an active fee head.` };
    }
    if (
      JSON.stringify(current.get(key) ?? null) !== JSON.stringify(parsed.value)
    ) {
      changes.push({ def, value: parsed.value });
    }
  }
  if (changes.length === 0) ok(target, "No changes to save.");

  for (const c of changes) {
    await setSetting({
      key: c.def.key,
      value: c.value,
      module: c.def.module,
      actorUserId: session.userId,
    });
  }

  const extra = await recountAttendance(changes.map((c) => c.def.key), session.userId);

  revalidatePath("/core/settings");
  revalidatePath("/core");
  ok(
    target,
    changes.length === 1
      ? `Saved "${changes[0].def.label}".${extra}`
      : `Saved ${changes.length} settings.${extra}`,
  );
}

/** Saves the documents required before admission: the default list and any programme's own list. */
export async function saveRequiredDocuments(formData: FormData): Promise<void> {
  const session = await requirePermission("core.setting.edit");
  const key = "admissions.required_documents_by_programme";
  const target = "/core/settings?group=admissions";
  const scope = String(formData.get("scope") ?? "default");
  if (scope !== "default" && !/^\d+$/.test(scope))
    err(target, "Unknown programme.");

  const docTypes = await getMaster("document_type");
  const current = await getSetting<Record<string, unknown>>(
    key,
    DEFAULT_REQUIRED_DOCS,
  );
  const next: Record<string, unknown> =
    current && typeof current === "object" && !Array.isArray(current)
      ? { ...current }
      : {};

  if (scope !== "default" && formData.get("useDefault") === "on") {
    delete next[scope];
  } else {
    const choices: Record<string, DocChoice> = {};
    for (const d of docTypes) {
      const v = String(formData.get(`doc.${d.code}`) ?? "none");
      choices[d.code] = v === "required" || v === "any" ? v : "none";
    }
    next[scope] = buildRequiredDocs(choices);
  }

  await setSetting({
    key,
    value: next,
    module: "admissions",
    actorUserId: session.userId,
  });
  revalidatePath("/core/settings");
  ok(
    target,
    scope === "default"
      ? "Saved the documents required for all programmes."
      : "Saved the programme's required documents.",
  );
}

// ---- Message templates & Outbox --------------------------------------------

/** Where the Templates page shows a template (its group), so saving returns to it. */
function templateTarget(code: string): string {
  const group = getTemplateDef(code)?.group;
  return `/core/templates${group ? `?group=${group}` : ""}`;
}

export type SaveTemplateState = { error: string } | null;

const templateTextSchema = z.object({
  subject: z.string().trim().max(255, "Keep the subject to 255 characters."),
  body: z
    .string()
    .trim()
    .min(1, "The text can't be empty.")
    .max(20000, "The text is too long."),
});

/**
 * Saves a template's subject (or certificate title) and text. The code and
 * channel never change here. A problem comes back as `error` (no redirect),
 * so the edit window stays open with the text as typed.
 */
export async function saveMessageTemplate(
  _prev: SaveTemplateState,
  formData: FormData,
): Promise<SaveTemplateState> {
  const session = await requirePermission("core.template.edit");
  const templateId = Number(formData.get("templateId"));
  if (!templateId) return { error: "Missing template." };

  const [existing] = await db
    .select()
    .from(messageTemplate)
    .where(eq(messageTemplate.templateId, templateId))
    .limit(1);
  if (!existing) return { error: "Template not found." };
  const target = templateTarget(existing.code);
  const def = getTemplateDef(existing.code);

  const parsed = templateTextSchema.safeParse({
    subject: existing.channel === "sms" ? "" : (formData.get("subject") ?? ""),
    body: formData.get("body"),
  });
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Invalid template." };
  }
  const subject = emptyToNull(parsed.data.subject);
  const body = parsed.data.body;

  if (def?.kind === "certificate" && !subject) {
    return { error: "Enter the certificate title." };
  }
  const { missing } = checkTemplate(def, subject ?? "", body);
  if (missing.length > 0) {
    return {
      error: `"${def?.label}" must keep ${missing.map((m) => `{{${m}}}`).join(", ")}; without it the message is useless.`,
    };
  }

  await db
    .update(messageTemplate)
    .set({ subject, body })
    .where(eq(messageTemplate.templateId, templateId));
  await recordAudit({
    userId: session.userId,
    action: "template.update",
    entityName: "message_template",
    entityId: templateId,
    oldValue: { subject: existing.subject, body: existing.body },
    newValue: { subject, body },
  });

  revalidatePath("/core/templates");
  ok(target, `Saved "${templateLabel(existing.code)}".`);
}

/** Puts a template's wording back to the ERP's default. */
export async function resetMessageTemplate(formData: FormData): Promise<void> {
  const session = await requirePermission("core.template.edit");
  const templateId = Number(formData.get("templateId"));
  const [existing] = await db
    .select()
    .from(messageTemplate)
    .where(eq(messageTemplate.templateId, templateId))
    .limit(1);
  if (!existing) err("/core/templates", "Template not found.");
  const target = templateTarget(existing.code);
  const seed = SEED_MESSAGE_TEMPLATES.find((t) => t.code === existing.code);
  if (!seed) err(target, "This template has no default wording.");

  await db
    .update(messageTemplate)
    .set({ subject: seed.subject, body: seed.body })
    .where(eq(messageTemplate.templateId, templateId));
  await recordAudit({
    userId: session.userId,
    action: "template.reset",
    entityName: "message_template",
    entityId: templateId,
    oldValue: { subject: existing.subject, body: existing.body },
    newValue: { subject: seed.subject, body: seed.body },
  });

  revalidatePath("/core/templates");
  ok(
    target,
    `"${templateLabel(existing.code)}" is back to the default wording.`,
  );
}

export async function toggleMessageTemplate(formData: FormData): Promise<void> {
  const session = await requirePermission("core.template.edit");
  const templateId = Number(formData.get("templateId"));
  const isActive = Number(formData.get("isActive")) === 1 ? 1 : 0;
  if (!templateId) err("/core/templates", "Missing template id.");

  const [existing] = await db
    .select()
    .from(messageTemplate)
    .where(eq(messageTemplate.templateId, templateId))
    .limit(1);
  if (!existing) err("/core/templates", "Template not found.");
  const target = templateTarget(existing.code);
  const label = templateLabel(existing.code);

  if (!isActive) {
    if (getTemplateDef(existing.code)?.alwaysOn) {
      err(
        target,
        `"${label}" can't be turned off: people would not get their login details.`,
      );
    }
    const rules = await db
      .select({ name: reminderRule.name })
      .from(reminderRule)
      .where(
        and(
          eq(reminderRule.templateCode, existing.code),
          eq(reminderRule.isActive, 1),
        ),
      );
    if (rules.length > 0) {
      err(
        target,
        `"${label}" is used by the fee reminder rule${rules.length === 1 ? "" : "s"} ${rules
          .map((r) => `"${r.name}"`)
          .join(
            ", ",
          )}. Change or pause ${rules.length === 1 ? "that rule" : "those rules"} first.`,
      );
    }
  }

  await db
    .update(messageTemplate)
    .set({ isActive })
    .where(eq(messageTemplate.templateId, templateId));
  await recordAudit({
    userId: session.userId,
    action: isActive ? "template.activate" : "template.deactivate",
    entityName: "message_template",
    entityId: templateId,
    oldValue: { isActive: existing.isActive },
    newValue: { isActive },
  });

  revalidatePath("/core/templates");
  ok(target, `"${label}" turned ${isActive ? "on" : "off"}.`);
}

export async function runOutboxWorkerAction(formData: FormData): Promise<void> {
  const session = await requirePermission("core.outbox.manage");
  const target = back(formData, "/core/outbox");
  const summary = await processOutbox({ limit: 50 });

  await recordAudit({
    userId: session.userId,
    action: "outbox.process",
    entityName: "message_outbox",
    newValue: summary,
  });

  revalidatePath("/core/outbox");
  revalidatePath("/core");
  ok(
    target,
    `Processed ${summary.picked} message(s): ${summary.sent} sent, ${summary.failed} failed.`,
  );
}

/**
 * Sends one plain email straight away so an admin can check that the email
 * server works. The message is logged in the Outbox like any other.
 */
export async function sendTestEmailAction(formData: FormData): Promise<void> {
  const session = await requirePermission("core.outbox.manage");
  const target = back(formData, "/core/outbox");
  const to = String(formData.get("to") ?? "").trim();
  if (!z.email().safeParse(to).success) {
    err(target, "Enter a valid email address to send the test to.");
  }

  const [inst] = await db
    .select({ name: institution.name })
    .from(institution)
    .limit(1);
  const collegeName = inst?.name ?? "Nursing College";
  const baseUrl = await getSetting<unknown>("auth.app_base_url", "");
  const sentAt = new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Kolkata",
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    hour12: true,
  }).format(new Date());

  const outboxId = await queueMessage({
    channel: "email",
    toAddress: to,
    subject: `Test email from ${collegeName} ERP`,
    body: [
      "Hello,",
      "",
      `This is a test email from the ${collegeName} ERP, sent by ${session.username} on ${sentAt}.`,
      "If you are reading this, the college's email settings are working.",
      typeof baseUrl === "string" && baseUrl ? `\nERP address: ${baseUrl}` : "",
      "",
      "No reply is needed.",
    ].join("\n"),
    relatedEntity: "test_email",
  });

  await recordAudit({
    userId: session.userId,
    action: "outbox.test_email",
    entityName: "message_outbox",
    entityId: outboxId,
    newValue: { to },
  });

  await dispatchOutboxIds([outboxId]);
  const [row] = await db
    .select({ status: messageOutbox.status, error: messageOutbox.error })
    .from(messageOutbox)
    .where(eq(messageOutbox.id, outboxId))
    .limit(1);

  revalidatePath("/core/outbox");
  revalidatePath("/core");
  if (row?.status === "sent") {
    ok(
      target,
      `Test email sent to ${to}. Check that inbox (and the spam folder).`,
    );
  }
  err(
    target,
    `The test email to ${to} could not be sent: ${row?.error ?? "unknown error"}. Check the email (SMTP) settings on the server.`,
  );
}

export async function retryOutboxAction(formData: FormData): Promise<void> {
  const session = await requirePermission("core.outbox.manage");
  const target = back(formData, "/core/outbox");
  const id = Number(formData.get("id"));
  if (!id) err(target, "Missing outbox id.");
  await retryOutboxMessage(id, session.userId);
  const delivery = await dispatchOutboxIds([id]);
  revalidatePath("/core/outbox");
  revalidatePath("/core");
  ok(
    target,
    delivery.sent > 0
      ? `Message #${id} retried and sent.`
      : `Message #${id} retry failed — see error details in Outbox.`,
  );
}

/** Tries every failed message once more. */
export async function retryAllFailedOutboxAction(
  formData: FormData,
): Promise<void> {
  const session = await requirePermission("core.outbox.manage");
  const target = back(formData, "/core/outbox");
  const res = await retryAllFailed(session.userId);
  revalidatePath("/core/outbox");
  revalidatePath("/core");
  if (res.retried === 0) ok(target, "There are no failed messages to retry.");
  const stillFailing = res.retried - res.sent;
  const msg = `Retried ${res.retried} message${res.retried === 1 ? "" : "s"}: ${res.sent} sent${
    stillFailing > 0
      ? `, ${stillFailing} still not sent (see the errors below)`
      : ""
  }.`;
  if (stillFailing > 0) err(target, msg);
  ok(target, msg);
}

export async function cancelOutboxAction(formData: FormData): Promise<void> {
  const session = await requirePermission("core.outbox.manage");
  const target = back(formData, "/core/outbox");
  const id = Number(formData.get("id"));
  if (!id) err(target, "Missing outbox id.");
  await cancelOutboxMessage(id, session.userId);
  revalidatePath("/core/outbox");
  revalidatePath("/core");
  ok(target, `Message #${id} cancelled.`);
}
