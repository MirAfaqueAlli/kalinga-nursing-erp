"use server";

import { and, count, desc, eq, gt, inArray, ne, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction } from "@/db";
import {
  department,
  designation,
  facultyProfile,
  facultyQualification,
  role,
  staff,
  staffAttendance,
  staffDocument,
  userAccount,
} from "@/db/schema";
import {
  deptInScope,
  getDepartmentScope,
  NOT_YOUR_DEPARTMENT,
  PROFILE_EDIT_DEPARTMENT,
  staffDeptId,
} from "@/lib/department-scope";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission, requirePermission, type SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { releaseCoversOf } from "@/lib/class-cover";
import { isDuplicate } from "@/lib/db-errors";
import {
  ensureStaffLeaveBalancesForAcademicYear,
  formatIndiaDate,
  todayKolkataIso,
} from "@/lib/leave";
import { getMaster } from "@/lib/masters";
import {
  changedFields,
  DESIGNATION_GROUPS,
  hasTeachingDetails,
  staffDatesError,
  staffPhotoFromForm,
} from "@/lib/staff-directory-rules";
import { copyStaffLeaveRules } from "@/lib/staff-leave";
import { sameRegNo, validateQualificationInput } from "@/lib/staff-qualification-rules";
import { councilNumberTaken } from "@/lib/staff-qualifications";
import {
  councilDateError,
  listStaffDocuments,
  loadStaffService,
  NO_SERVICE,
  readLeaving,
  readStaffDocument,
  saveStaffService,
  staffDocLabel,
} from "@/lib/staff-service";
import { dispatchOutboxIds } from "@/lib/messaging/outbox";
import {
  DOCUMENT_MIME_TYPES,
  IMAGE_MIME_TYPES,
  isUploadFile,
  saveUploadedFile,
} from "@/lib/storage";
import { getCurrentAcademicYear } from "@/lib/structure";
import { createUserAccount } from "@/lib/users/create-user-account";
import { loginSyncNote, STUDENT_ROLE_NAME, syncLoginActive, syncLoginEmail } from "@/lib/users/account-sync";
import { checkRoleGrant } from "@/lib/users/role-grant";

type FormState = { error: string } | null;

function sanitizeReturnTo(
  raw: FormDataEntryValue | null,
  fallback = "/staff",
): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (s.startsWith("/staff")) return s;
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

function revalidateStaffPaths(staffId?: number) {
  revalidatePath("/staff");
  revalidatePath("/staff/directory");
  if (staffId) revalidatePath(`/staff/directory/${staffId}`);
  revalidatePath("/staff/settings");
  revalidatePath("/staff/leave");
  revalidatePath("/staff/leave-rules");
  revalidatePath("/staff/my-profile");
  revalidatePath("/staff/my-leave");
  revalidatePath("/staff/calendar");
  revalidatePath("/staff/attendance");
}

// =============================================================================
// 1. DESIGNATIONS
// =============================================================================

const DESIGNATIONS = "/staff/settings";

function readDesignation(formData: FormData, oldCategory?: string | null) {
  const title = String(formData.get("title") ?? "").trim().replace(/\s+/g, " ");
  const category = emptyToNull(formData.get("category"));
  if (!title) return { error: "Enter the designation." };
  if (title.length > 150) return { error: "The designation must be 150 characters or fewer." };
  // An older group typed in by hand may stay until someone picks one from the list.
  if (!DESIGNATION_GROUPS.some((x) => x.value === category) && category !== (oldCategory ?? undefined)) {
    return { error: "Choose the group." };
  }
  return { title, category };
}

/** Adds a designation, with another one's leave rules if wanted. */
export async function createDesignation(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission("staff.designation.add");
  const next = readDesignation(formData);
  if ("error" in next) return { error: next.error ?? "Please check the designation." };
  const rulesFrom = Number(formData.get("rulesFrom")) || 0;
  if (rulesFrom && !hasPermission(session, "staff.leave_rule.add")) redirect("/403");

  let rules = 0;
  try {
    await withTransaction(async (tx) => {
      const [res] = await tx.insert(designation).values({ ...next, isActive: 1 });
      const designationId = Number(res.insertId);
      await recordAudit(
        {
          userId: session.userId,
          action: "designation.create",
          entityName: "designation",
          entityId: designationId,
          newValue: next,
        },
        tx,
      );
      if (rulesFrom) {
        rules = await copyStaffLeaveRules(
          { fromDesignationId: rulesFrom, toDesignationId: designationId, today: todayKolkataIso(), actorUserId: session.userId },
          tx,
        );
      }
    });
  } catch (error) {
    if (isDuplicate(error)) return { error: `${next.title} is already on the list.` };
    throw error;
  }

  revalidateStaffPaths();
  ok(DESIGNATIONS, `${next.title} added${rules ? " with its leave rules" : ""}.`);
}

export async function updateDesignation(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission("staff.designation.edit");
  const id = Number(formData.get("id"));
  const [old] = id ? await db.select().from(designation).where(eq(designation.designationId, id)).limit(1) : [];
  if (!old) return { error: "Designation not found." };
  const next = readDesignation(formData, old.category);
  if ("error" in next) return { error: next.error ?? "Please check the designation." };
  const changes = changedFields(old, next);
  if (!changes.any) ok(DESIGNATIONS, "Nothing changed.");

  try {
    await withTransaction(async (tx) => {
      await tx.update(designation).set(next).where(eq(designation.designationId, id));
      await recordAudit(
        {
          userId: session.userId,
          action: "designation.update",
          entityName: "designation",
          entityId: id,
          oldValue: changes.old,
          newValue: changes.now,
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) return { error: `${next.title} is already on the list.` };
    throw error;
  }

  revalidateStaffPaths();
  ok(DESIGNATIONS, `${next.title} saved.`);
}

export async function toggleDesignationActive(formData: FormData): Promise<void> {
  const session = await requirePermission("staff.designation.deactivate");
  const id = Number(formData.get("id"));
  const isActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;
  const [old] = id ? await db.select().from(designation).where(eq(designation.designationId, id)).limit(1) : [];
  if (!old) err(DESIGNATIONS, "Designation not found.");
  if (old.isActive === isActive) ok(DESIGNATIONS, "Nothing changed.");

  if (isActive === 0) {
    const [holders] = await db
      .select({ v: count() })
      .from(staff)
      .where(and(eq(staff.designationId, id), eq(staff.status, "active")));
    const n = Number(holders.v);
    if (n > 0) {
      err(DESIGNATIONS, `${n} active staff ${n === 1 ? "is" : "are"} ${old.title}. Change their designation first.`);
    }
  }

  await withTransaction(async (tx) => {
    await tx.update(designation).set({ isActive }).where(eq(designation.designationId, id));
    await recordAudit(
      {
        userId: session.userId,
        action: isActive ? "designation.activate" : "designation.deactivate",
        entityName: "designation",
        entityId: id,
        oldValue: { isActive: old.isActive },
        newValue: { isActive },
      },
      tx,
    );
  });

  revalidateStaffPaths();
  ok(DESIGNATIONS, `${old.title} switched ${isActive ? "on" : "off"}.`);
}

// =============================================================================
// 2. STAFF CRUD, LOGIN ACCOUNT PROVISIONING (`createUserAccount`), PHOTO & QUALS
// =============================================================================

const staffFieldsSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(255),
  employeeCode: z.string().trim().min(1, "Employee code is required").max(50),
  deptId: z.coerce.number().int().positive("Department is required"),
  designationId: z.coerce.number().int().positive("Designation is required"),
  staffTypeId: z.coerce.number().int().positive("Staff type is required"),
  gender: z.string().trim().max(20).optional(),
  dob: z.string().optional(),
  phone: z
    .string()
    .trim()
    .max(20)
    .optional()
    .refine(
      (v) => !v || /^(\+91[\s-]?)?[6-9]\d{9}$/.test(v.replace(/\s+/g, "")),
      "Phone should be a valid 10-digit Indian mobile number (optional +91)",
    ),
  email: z
    .string()
    .trim()
    .max(255)
    .optional()
    .refine((v) => !v || z.string().email().safeParse(v).success, "Invalid email address"),
  address: z.string().trim().max(500).optional(),
  joinDate: z.string().optional(),
  councilFacultyRegNo: z.string().trim().max(100).optional(),
  councilValidTill: z.string().trim().max(10).optional(),
  specialization: z.string().trim().max(150).optional(),
  experienceYears: z.coerce.number().int().min(0).max(60).optional(),
});

function readStaffFields(formData: FormData) {
  const str = (k: string) => String(formData.get(k) ?? "");
  return staffFieldsSchema.safeParse({
    name: str("name"),
    employeeCode: str("employeeCode"),
    deptId: str("deptId"),
    designationId: str("designationId"),
    staffTypeId: str("staffTypeId"),
    gender: str("gender"),
    dob: str("dob"),
    phone: str("phone"),
    email: str("email"),
    address: str("address"),
    joinDate: str("joinDate"),
    councilFacultyRegNo: str("councilFacultyRegNo"),
    councilValidTill: str("councilValidTill"),
    specialization: str("specialization"),
    experienceYears: str("experienceYears") || "0",
  });
}

const LOGIN_ADD = "core.user.add";

function readRoleIds(formData: FormData): number[] {
  return formData
    .getAll("roleIds")
    .map((v) => Number(v))
    .filter((id) => Number.isInteger(id) && id > 0);
}

/** Why these roles or this email can't be used for a new staff login, or null. */
async function staffLoginError(
  session: SessionUser,
  p: { email: string | null; username: string | null; roleIds: number[] },
): Promise<string | null> {
  if (!p.email) return "Enter an email: the login details are sent there.";
  if (!z.string().email().safeParse(p.email).success) return "Invalid email address";
  if (p.roleIds.length === 0) return "Tick at least one role for the login.";
  const roleError = await checkRoleGrant(session, p.roleIds);
  if (roleError) return roleError;
  const [[studentRole], [sameEmail], [sameUsername]] = await Promise.all([
    db
      .select({ roleId: role.roleId })
      .from(role)
      .where(and(eq(role.name, STUDENT_ROLE_NAME), inArray(role.roleId, p.roleIds)))
      .limit(1),
    db
      .select({ username: userAccount.username })
      .from(userAccount)
      .where(eq(userAccount.email, p.email.toLowerCase()))
      .limit(1),
    p.username
      ? db.select({ id: userAccount.userId }).from(userAccount).where(eq(userAccount.username, p.username)).limit(1)
      : Promise.resolve([]),
  ]);
  if (studentRole) return "The Student role is only for students.";
  if (sameEmail) {
    return `A login with this email already exists (@${sameEmail.username}). Link it to the staff record in Core → Users.`;
  }
  if (sameUsername) return `The username ${p.username} is already taken.`;
  return null;
}

/** Why this code, department or designation can't be saved, or null. Unchanged ones always can. */
async function staffPostError(
  next: { employeeCode: string; deptId: number; designationId: number },
  old?: { staffId: number; deptId: number; designationId: number },
): Promise<string | null> {
  const [[sameCode], [dept], [post]] = await Promise.all([
    db
      .select({ name: staff.name })
      .from(staff)
      .where(and(eq(staff.employeeCode, next.employeeCode), old ? ne(staff.staffId, old.staffId) : undefined))
      .limit(1),
    db.select({ on: department.isActive }).from(department).where(eq(department.deptId, next.deptId)).limit(1),
    db
      .select({ on: designation.isActive })
      .from(designation)
      .where(eq(designation.designationId, next.designationId))
      .limit(1),
  ]);
  if (sameCode) return `Employee code ${next.employeeCode} is already used by ${sameCode.name}.`;
  if (!dept?.on && next.deptId !== old?.deptId) return "Choose a department that is switched on.";
  if (!post?.on && next.designationId !== old?.designationId) return "Choose a designation from the list.";
  return null;
}

/** Adds a staff member. A refusal comes back as a message, so the window keeps what was typed. */
export async function createStaff(
  _prev: FormState,
  formData: FormData,
): Promise<FormState> {
  const session = await requirePermission("staff.profile.add");
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/staff/directory");

  const parsed = readStaffFields(formData);
  if (!parsed.success) {
    return { error: parsed.error.issues[0]?.message ?? "Please check the staff details." };
  }

  const data = parsed.data;
  const createLogin = formData.get("createLogin") === "1";
  // A login gives roles, so only who manages logins makes one.
  if (createLogin && !hasPermission(session, LOGIN_ADD)) return { error: "Only the admin can give a login. Add them without one." };
  const roleIds = readRoleIds(formData);
  const datesError = staffDatesError(emptyToNull(data.dob), emptyToNull(data.joinDate), todayKolkataIso());
  if (datesError) return { error: datesError };

  const { ready: serviceReady } = await loadStaffService(0);
  const councilValidTill = serviceReady ? emptyToNull(data.councilValidTill) : null;

  const loginUsername = emptyToNull(formData.get("loginUsername"));
  const refused =
    (await staffPostError(data)) ??
    councilDateError(councilValidTill, emptyToNull(data.councilFacultyRegNo)) ??
    (data.councilFacultyRegNo ? await councilNumberTaken(data.councilFacultyRegNo, 0) : null) ??
    (createLogin
      ? await staffLoginError(session, { email: emptyToNull(data.email), username: loginUsername, roleIds })
      : null);
  if (refused) return { error: refused };

  const [staffTypes, currentAy] = await Promise.all([
    getMaster("staff_type"),
    getCurrentAcademicYear(),
  ]);
  const matchedStaffType = staffTypes.find((t) => t.valueId === data.staffTypeId);
  if (!matchedStaffType) return { error: "Choose a staff type from the list." };

  const photoUrl = staffPhotoFromForm(formData.get("photoUrl")) ?? null;

  let createdUsername: string | null = null;
  let queuedOutboxId: number | null = null;
  let createdStaffId = 0;

  try {
    await withTransaction(async (tx) => {
      let userId: number | null = null;

      if (createLogin && data.email) {
        const account = await createUserAccount(
          {
            email: data.email,
            phone: emptyToNull(data.phone),
            name: data.name,
            username: loginUsername,
            roleIds,
            actorUserId: session.userId,
            sendCredentialsEmail: true,
          },
          tx,
        );
        userId = account.userId;
        createdUsername = account.username;
        queuedOutboxId = account.outboxId;
      }

      const [res] = await tx.insert(staff).values({
        userId,
        deptId: data.deptId,
        designationId: data.designationId,
        employeeCode: data.employeeCode,
        name: data.name,
        gender: emptyToNull(data.gender),
        genderId: null,
        dob: emptyToNull(data.dob),
        phone: emptyToNull(data.phone),
        email: emptyToNull(data.email),
        address: emptyToNull(data.address),
        photoUrl,
        staffType: matchedStaffType.code,
        staffTypeId: matchedStaffType.valueId,
        joinDate: emptyToNull(data.joinDate),
        status: "active",
        createdBy: session.userId,
      });
      createdStaffId = Number(res.insertId);

      const isFacultyType =
        hasTeachingDetails(matchedStaffType.code) || Boolean(data.councilFacultyRegNo) || Boolean(data.specialization);

      if (isFacultyType) {
        await tx.insert(facultyProfile).values({
          staffId: createdStaffId,
          councilFacultyRegNo: emptyToNull(data.councilFacultyRegNo),
          specialization: emptyToNull(data.specialization),
          experienceYears: data.experienceYears ?? 0,
          isClinicalInstructor: matchedStaffType.code === "clinical_instructor" ? 1 : 0,
        });
      }
      if (councilValidTill) {
        await saveStaffService(tx, createdStaffId, { ...NO_SERVICE, councilValidTill }, session.userId);
      }

      if (currentAy) {
        await ensureStaffLeaveBalancesForAcademicYear(
          {
            ayId: currentAy.ayId,
            staffId: createdStaffId,
            actorUserId: session.userId,
          },
          tx,
        );
      }

      await recordAudit(
        {
          userId: session.userId,
          action: "staff.create",
          entityName: "staff",
          entityId: createdStaffId,
          newValue: {
            name: data.name,
            employeeCode: data.employeeCode,
            staffType: matchedStaffType.code,
            userId,
            outboxId: queuedOutboxId,
            ...(councilValidTill ? { councilValidTill } : {}),
          },
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      return { error: "The employee code, username or email is already used." };
    }
    throw error;
  }

  revalidateStaffPaths(createdStaffId);
  if (queuedOutboxId) {
    await dispatchOutboxIds([queuedOutboxId]);
  }
  const msg = createdUsername
    ? `${data.name} added. Login @${createdUsername}: the temporary password goes to ${data.email}.`
    : `${data.name} added.`;
  ok(returnTo, msg);
}

/** Departments whose staff records the actor edits: every one, or those they head. */
function getProfileEditScope(session: SessionUser) {
  return getDepartmentScope(session, { any: "staff.profile.edit", own: PROFILE_EDIT_DEPARTMENT });
}

/** Why the actor may not edit this staff member's record, or null. */
async function profileEditError(session: SessionUser, staffId: number): Promise<string | null> {
  const [scope, deptId] = await Promise.all([getProfileEditScope(session), staffDeptId(staffId)]);
  if (deptId == null) return "Staff member not found.";
  return deptInScope(scope, deptId) ? null : NOT_YOUR_DEPARTMENT;
}

/** Creating a login gives roles, so it stays with the admin. */
export async function provisionStaffLogin(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission(LOGIN_ADD);
  const staffId = Number(formData.get("staffId"));
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/staff/directory/${staffId}`,
  );
  const [target] = await db.select().from(staff).where(eq(staff.staffId, staffId)).limit(1);
  if (!target) return { error: "Staff member not found." };
  if (target.userId) return { error: `${target.name} already has a login.` };
  if (target.status !== "active") return { error: "Set them to Active first." };

  const roleIds = readRoleIds(formData);
  const loginUsername = emptyToNull(formData.get("loginUsername"));
  const emailInput = emptyToNull(formData.get("email"));
  const refused = await staffLoginError(session, { email: emailInput, username: loginUsername, roleIds });
  if (refused || !emailInput) return { error: refused ?? "Enter an email." };

  let username = "";
  let provisionOutboxId: number | null = null;
  try {
    await withTransaction(async (tx) => {
      const account = await createUserAccount(
        {
          email: emailInput,
          phone: target.phone,
          name: target.name,
          username: loginUsername,
          roleIds,
          actorUserId: session.userId,
          sendCredentialsEmail: true,
        },
        tx,
      );
      username = account.username;
      provisionOutboxId = account.outboxId;

      await tx
        .update(staff)
        .set({ userId: account.userId, email: emailInput })
        .where(eq(staff.staffId, staffId));

      await recordAudit(
        {
          userId: session.userId,
          action: "staff.provision_login",
          entityName: "staff",
          entityId: staffId,
          oldValue: { userId: null },
          newValue: { userId: account.userId, username, outboxId: account.outboxId },
        },
        tx,
      );
    });
  } catch (error) {
    if (isDuplicate(error)) {
      return { error: "The username or email is already used." };
    }
    throw error;
  }

  await dispatchOutboxIds([provisionOutboxId]);
  revalidateStaffPaths(staffId);
  ok(returnTo, `Login @${username} created: the temporary password goes to ${emailInput}.`);
}

/** A staff member's own contact details, from My Profile. */
export async function updateStaffProfile(formData: FormData): Promise<void> {
  const session = await requirePermission("staff.self.view");
  const staffId = Number(formData.get("staffId"));
  const returnTo = "/staff/my-profile";
  const [old] = staffId ? await db.select().from(staff).where(eq(staff.staffId, staffId)).limit(1) : [];
  if (!old) err(returnTo, "Staff member not found.");
  if (old.userId !== session.userId) redirect("/403");

  const given = (key: "phone" | "gender" | "dob" | "address") =>
    formData.has(key) ? emptyToNull(formData.get(key)) : old[key];
  const next: Partial<typeof staff.$inferInsert> = {
    phone: given("phone"),
    gender: given("gender"),
    dob: given("dob"),
    address: given("address"),
  };
  if (next.phone && !staffFieldsSchema.shape.phone.safeParse(next.phone).success) {
    err(returnTo, "Phone should be a valid 10-digit Indian mobile number.");
  }
  if (next.dob !== old.dob) {
    const datesError = staffDatesError(next.dob ?? null, old.joinDate, todayKolkataIso());
    if (datesError) err(returnTo, datesError);
  }

  const photoFile = formData.get("photoFile");
  if (isUploadFile(photoFile)) {
    try {
      next.photoUrl = await saveUploadedFile({
        file: photoFile,
        subdir: "staff-photos",
        allowedMimeTypes: IMAGE_MIME_TYPES,
      });
    } catch (e) {
      err(returnTo, e instanceof Error ? e.message : "Failed to upload photo.");
    }
  }

  const changes = changedFields(old, next);
  if (!changes.any) ok(returnTo, "Nothing changed.");
  await withTransaction(async (tx) => {
    await tx.update(staff).set(next).where(eq(staff.staffId, staffId));
    await recordAudit(
      {
        userId: session.userId,
        action: "staff.update",
        entityName: "staff",
        entityId: staffId,
        oldValue: changes.old,
        newValue: changes.now,
      },
      tx,
    );
  });

  revalidateStaffPaths(staffId);
  ok(returnTo, "Saved.");
}

/** The office's Edit details window: work, teaching and personal details in one save. */
export async function saveStaffRecord(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAnyPermission(["staff.profile.edit", PROFILE_EDIT_DEPARTMENT]);
  const staffId = Number(formData.get("staffId"));
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), `/staff/directory/${staffId}`);

  const [old] = staffId ? await db.select().from(staff).where(eq(staff.staffId, staffId)).limit(1) : [];
  if (!old) return { error: "Staff member not found." };
  const scope = await getProfileEditScope(session);
  if (!deptInScope(scope, old.deptId)) return { error: NOT_YOUR_DEPARTMENT };

  const parsed = readStaffFields(formData);
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check the details." };
  const data = parsed.data;
  if (data.deptId !== old.deptId && !deptInScope(scope, data.deptId)) {
    return { error: "You can move staff only to a department you head." };
  }
  const status = formData.get("status") === "inactive" ? "inactive" : "active";
  if (status === "inactive" && old.status === "active" && old.userId === session.userId) {
    return { error: "You can't make your own record inactive: it would sign you out." };
  }
  const refused =
    staffDatesError(emptyToNull(data.dob), emptyToNull(data.joinDate), todayKolkataIso()) ??
    (await staffPostError(data, old));
  if (refused) return { error: refused };
  const type = (await getMaster("staff_type", { includeInactive: true })).find((t) => t.valueId === data.staffTypeId);
  if (!type || (!type.isActive && type.valueId !== old.staffTypeId)) {
    return { error: "Choose a staff type from the list." };
  }

  const photo = staffPhotoFromForm(formData.get("photoUrl"));
  const next = {
    name: data.name,
    employeeCode: data.employeeCode,
    deptId: data.deptId,
    designationId: data.designationId,
    staffType: type.code,
    staffTypeId: type.valueId,
    status,
    joinDate: emptyToNull(data.joinDate),
    gender: emptyToNull(data.gender),
    dob: emptyToNull(data.dob),
    phone: emptyToNull(data.phone),
    email: emptyToNull(data.email),
    address: emptyToNull(data.address),
    photoUrl: photo === undefined ? old.photoUrl : photo,
  };
  const changes = changedFields(old, next);

  // When and why they left, and the council date. Coming back clears the leaving details.
  const service = await loadStaffService(staffId);
  const oldService = service.of.get(staffId) ?? NO_SERVICE;
  const nextService = { ...oldService };
  if (service.ready) {
    const leaving =
      status === "active"
        ? { ok: true as const, value: { leftOn: null, leftReason: null, leftNote: null } }
        : readLeaving(
            {
              leftOn: String(formData.get("leftOn") ?? ""),
              leftReason: String(formData.get("leftReason") ?? ""),
              leftNote: String(formData.get("leftNote") ?? ""),
            },
            { joinDate: next.joinDate, today: todayKolkataIso(), required: old.status === "active" || oldService.leftOn !== null },
          );
    if (!leaving.ok) return { error: leaving.error };
    Object.assign(nextService, leaving.value);
    if (nextService.leftOn && nextService.leftOn !== oldService.leftOn) {
      const [worked] = await db
        .select({ on: staffAttendance.workDate })
        .from(staffAttendance)
        .where(
          and(
            eq(staffAttendance.staffId, staffId),
            gt(staffAttendance.workDate, nextService.leftOn),
            inArray(staffAttendance.status, ["present", "half_day", "on_duty"]),
          ),
        )
        .orderBy(desc(staffAttendance.workDate))
        .limit(1);
      if (worked) {
        return { error: `They are marked as working on ${formatIndiaDate(worked.on)}, after that last working day.` };
      }
    }
    if (hasTeachingDetails(type.code)) {
      nextService.councilValidTill = emptyToNull(data.councilValidTill);
      if (nextService.councilValidTill !== oldService.councilValidTill) {
        if (old.userId === session.userId) {
          return { error: "Ask someone else in the office to change your own council registration date." };
        }
      }
      const wrong = councilDateError(nextService.councilValidTill, emptyToNull(data.councilFacultyRegNo));
      if (wrong) return { error: wrong };
    }
  }
  const serviceChanges = changedFields(oldService, nextService);

  // Teaching details are on the form only for teaching types; otherwise they stay as they are.
  const [oldTeaching] = await db.select().from(facultyProfile).where(eq(facultyProfile.staffId, staffId)).limit(1);
  const teaching = hasTeachingDetails(type.code)
    ? {
        councilFacultyRegNo: emptyToNull(data.councilFacultyRegNo),
        specialization: emptyToNull(data.specialization),
        experienceYears: data.experienceYears ?? 0,
        isClinicalInstructor: type.code === "clinical_instructor" ? 1 : 0,
      }
    : null;
  const teachingChanges = teaching
    ? changedFields(
        oldTeaching ?? { councilFacultyRegNo: null, specialization: null, experienceYears: 0, isClinicalInstructor: 0 },
        teaching,
      )
    : null;
  if (!changes.any && !teachingChanges?.any && !serviceChanges.any) ok(returnTo, "Nothing changed.");
  if (teaching && !sameRegNo(teaching.councilFacultyRegNo, oldTeaching?.councilFacultyRegNo)) {
    if (old.userId === session.userId && teaching.councilFacultyRegNo) {
      return { error: "Send your own council number from My Profile, so someone else can check it." };
    }
    const taken = teaching.councilFacultyRegNo
      ? await councilNumberTaken(teaching.councilFacultyRegNo, staffId)
      : null;
    if (taken) return { error: taken };
  }

  const currentAy = await getCurrentAcademicYear();
  let note = "";
  try {
    await withTransaction(async (tx) => {
      if (changes.any) {
        await tx.update(staff).set(next).where(eq(staff.staffId, staffId));
        await recordAudit(
          {
            userId: session.userId,
            action: "staff.update",
            entityName: "staff",
            entityId: staffId,
            oldValue: changes.old,
            newValue: changes.now,
          },
          tx,
        );
      }
      // Another designation can mean other leave days.
      if (next.designationId !== old.designationId && status === "active" && currentAy) {
        await ensureStaffLeaveBalancesForAcademicYear(
          { ayId: currentAy.ayId, staffId, actorUserId: session.userId },
          tx,
        );
      }
      if (teaching && teachingChanges?.any) {
        await tx
          .insert(facultyProfile)
          .values({ staffId, ...teaching })
          .onDuplicateKeyUpdate({ set: teaching });
        await recordAudit(
          {
            userId: session.userId,
            action: "faculty_profile.update",
            entityName: "faculty_profile",
            entityId: staffId,
            oldValue: teachingChanges.old,
            newValue: teachingChanges.now,
          },
          tx,
        );
      }
      if (serviceChanges.any) {
        await saveStaffService(tx, staffId, nextService, session.userId);
        await recordAudit(
          {
            userId: session.userId,
            action: "staff.service_update",
            entityName: "staff",
            entityId: staffId,
            oldValue: serviceChanges.old,
            newValue: serviceChanges.now,
          },
          tx,
        );
      }
      if (old.userId) {
        const active =
          status !== old.status
            ? await syncLoginActive({
                userId: old.userId,
                active: status === "active",
                actorUserId: session.userId,
                reason: `staff record marked ${status}`,
                tx,
              })
            : "unchanged";
        const mail =
          next.email !== old.email
            ? await syncLoginEmail({ userId: old.userId, email: next.email, actorUserId: session.userId, tx })
            : "unchanged";
        note = loginSyncNote(active, mail);
      }
    });
  } catch (error) {
    if (isDuplicate(error)) return { error: "The employee code is already used." };
    throw error;
  }

  if (status === "inactive" && old.status === "active") {
    const released = await releaseCoversOf({ staffId, from: todayKolkataIso(), to: null, userId: session.userId });
    if (released > 0) {
      note += ` ${released} ${released === 1 ? "class they had agreed to take needs" : "classes they had agreed to take need"} someone else.`;
      revalidatePath("/academics/substitutions");
    }
  }
  revalidateStaffPaths(staffId);
  revalidatePath("/core/users");
  ok(returnTo, `Saved.${note}`);
}

/** Adds a qualification from the office, or (with an id) corrects one. */
export async function saveQualification(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAnyPermission(["staff.profile.edit", PROFILE_EDIT_DEPARTMENT]);
  const staffId = Number(formData.get("staffId"));
  const qualId = Number(formData.get("id")) || 0;
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), `/staff/directory/${staffId}`);
  const refused = await profileEditError(session, staffId);
  if (refused) return { error: refused };

  const parsed = validateQualificationInput(
    {
      degree: String(formData.get("degree") ?? ""),
      university: String(formData.get("university") ?? ""),
      yearPassed: String(formData.get("yearPassed") ?? ""),
    },
    Number(todayKolkataIso().slice(0, 4)),
  );
  if (!parsed.ok) return { error: parsed.error };

  const [[person], [old]] = await Promise.all([
    db.select({ userId: staff.userId }).from(staff).where(eq(staff.staffId, staffId)).limit(1),
    qualId
      ? db
          .select()
          .from(facultyQualification)
          .where(and(eq(facultyQualification.qualId, qualId), eq(facultyQualification.staffId, staffId)))
          .limit(1)
      : Promise.resolve([]),
  ]);
  if (qualId && !old) return { error: "Qualification not found." };
  if (old && old.verificationStatus !== "verified") {
    return { error: "Check it on the Verifications page first." };
  }

  // Only an uploaded file is stored: a path typed into the form could point at
  // someone else's document.
  let fileUrl: string | null = old?.fileUrl ?? null;
  const certFile = formData.get("certificateFile");
  if (isUploadFile(certFile)) {
    try {
      fileUrl = await saveUploadedFile({
        file: certFile,
        subdir: "qualifications",
        allowedMimeTypes: DOCUMENT_MIME_TYPES,
      });
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Certificate upload failed." };
    }
  }

  const next = { ...parsed.value, fileUrl };
  const changes = old ? changedFields(old, next) : null;
  if (changes && !changes.any) ok(returnTo, "Nothing changed.");

  // The office enters qualifications from the originals, so they count as
  // verified; one's own is still checked by someone else.
  const own = person?.userId === session.userId;
  const check = own
    ? { verificationStatus: "pending", verifiedBy: null, verifiedAt: null }
    : { verificationStatus: "verified", verifiedBy: session.userId, verifiedAt: sql`CURRENT_TIMESTAMP` };
  await withTransaction(async (tx) => {
    let id = qualId;
    if (old) {
      await tx
        .update(facultyQualification)
        .set({ ...next, ...check })
        .where(eq(facultyQualification.qualId, qualId));
    } else {
      const [res] = await tx
        .insert(facultyQualification)
        .values({ staffId, ...next, ...check, isActive: 1, createdBy: session.userId });
      id = Number(res.insertId);
    }
    await recordAudit(
      {
        userId: session.userId,
        action: old ? "faculty_qualification.update" : "faculty_qualification.create",
        entityName: "faculty_qualification",
        entityId: id,
        ...(changes ? { oldValue: changes.old } : {}),
        newValue: { staffId, ...(changes ? changes.now : next), verificationStatus: check.verificationStatus },
      },
      tx,
    );
  });

  revalidateStaffPaths(staffId);
  revalidatePath("/staff/verifications");
  ok(returnTo, `${next.degree} saved.${own ? " Someone else in the office has to verify it." : ""}`);
}

export async function toggleQualificationActive(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(["staff.profile.edit", PROFILE_EDIT_DEPARTMENT]);
  const qualId = Number(formData.get("id"));
  const staffId = Number(formData.get("staffId"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    `/staff/directory/${staffId}`,
  );
  if (!qualId || !staffId) err(returnTo, "Missing qualification id.");
  const refused = await profileEditError(session, staffId);
  if (refused) err(returnTo, refused);

  const result = await db
    .update(facultyQualification)
    .set({ isActive: nextActive })
    .where(and(eq(facultyQualification.qualId, qualId), eq(facultyQualification.staffId, staffId)));
  if (result[0].affectedRows === 0) err(returnTo, "Qualification not found for this staff member.");

  await recordAudit({
    userId: session.userId,
    action: nextActive ? "faculty_qualification.activate" : "faculty_qualification.deactivate",
    entityName: "faculty_qualification",
    entityId: qualId,
    newValue: { isActive: nextActive === 1 },
  });

  revalidateStaffPaths(staffId);
  ok(returnTo, `Qualification switched ${nextActive ? "on" : "off"}.`);
}

/** Adds a paper to a staff record. */
export async function addStaffDocument(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAnyPermission(["staff.profile.edit", PROFILE_EDIT_DEPARTMENT]);
  const staffId = Number(formData.get("staffId"));
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), `/staff/directory/${staffId}?tab=documents`);
  const refused = await profileEditError(session, staffId);
  if (refused) return { error: refused };
  if ((await listStaffDocuments(staffId)) === null) return { error: "Documents can be added after the database update." };

  const parsed = readStaffDocument({
    docType: String(formData.get("docType") ?? ""),
    title: String(formData.get("title") ?? ""),
  });
  if (!parsed.ok) return { error: parsed.error };
  const file = formData.get("file");
  if (!isUploadFile(file)) return { error: "Choose the file: a PDF or a photo." };
  let fileUrl: string;
  try {
    fileUrl = await saveUploadedFile({ file, subdir: "staff-docs", allowedMimeTypes: DOCUMENT_MIME_TYPES });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "The file could not be saved." };
  }

  await withTransaction(async (tx) => {
    const [res] = await tx
      .insert(staffDocument)
      .values({ staffId, ...parsed.value, fileUrl, isActive: 1, createdBy: session.userId });
    await recordAudit(
      {
        userId: session.userId,
        action: "staff_document.create",
        entityName: "staff_document",
        entityId: Number(res.insertId),
        newValue: { staffId, ...parsed.value, fileUrl },
      },
      tx,
    );
  });
  revalidateStaffPaths(staffId);
  ok(returnTo, `${staffDocLabel(parsed.value.docType)} added.`);
}

export async function toggleStaffDocument(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(["staff.profile.edit", PROFILE_EDIT_DEPARTMENT]);
  const docId = Number(formData.get("id"));
  const staffId = Number(formData.get("staffId"));
  const isActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), `/staff/directory/${staffId}?tab=documents`);
  const refused = await profileEditError(session, staffId);
  if (refused) err(returnTo, refused);
  const doc = (await listStaffDocuments(staffId))?.find((x) => x.docId === docId);
  if (!doc) err(returnTo, "Document not found on this record.");
  if (doc.isActive === isActive) ok(returnTo, "Nothing changed.");

  await withTransaction(async (tx) => {
    await tx.update(staffDocument).set({ isActive }).where(eq(staffDocument.docId, docId));
    await recordAudit(
      {
        userId: session.userId,
        action: isActive ? "staff_document.activate" : "staff_document.deactivate",
        entityName: "staff_document",
        entityId: docId,
        oldValue: { isActive: doc.isActive },
        newValue: { isActive },
      },
      tx,
    );
  });
  revalidateStaffPaths(staffId);
  ok(returnTo, `${staffDocLabel(doc.docType)} switched ${isActive ? "on" : "off"}.`);
}
