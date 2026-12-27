"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction, type Tx } from "@/db";
import {
  batch,
  department,
  enrollment,
  institution,
  leaveBalance,
  leaveEntitlement,
  leaveType,
  programme,
  staff,
  student,
  studentLeaveRequest,
} from "@/db/schema";
import { updateMarksForLeave } from "@/lib/attendance-leave";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission, requirePermission, type SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { isDuplicate } from "@/lib/db-errors";
import {
  formatIndiaDate,
  todayKolkataIso,
  validateLeaveApplication,
} from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { dispatchOutboxIds, queueMessageIfActive } from "@/lib/messaging/outbox";
import {
  DOCUMENT_MIME_TYPES,
  isUploadFile,
  saveUploadedFile,
} from "@/lib/storage";
import {
  applyLeaveRuleToStudents,
  createLeaveBalances,
  getStudentEnrollmentForUser,
  getStudentLeaveBalances,
  getStudentPrincipalThreshold,
  listStudentEntitlementsForYear,
} from "@/lib/student-leave";
import {
  canCancelLeaveRequest,
  checkLeaveDecision,
  getLeaveActor,
  ownStudentLeaveCancelError,
  studentLeaveApprovedStatus,
} from "@/lib/student-leave-access";

function sanitizeReturnTo(
  raw: FormDataEntryValue | null,
  fallback = "/students/leave",
): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (s.startsWith("/students") || s.startsWith("/staff")) return s;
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

function nowMysqlUtc(): string {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

function revalidateStudentLeavePaths(studentId?: number) {
  revalidatePath("/students");
  revalidatePath("/students/leave");
  revalidatePath("/students/leave-rules");
  revalidatePath("/students/my-leave");
  revalidatePath("/staff/settings");
  revalidatePath("/attendance", "layout");
  if (studentId) {
    revalidatePath(`/students/directory/${studentId}`);
    revalidatePath(`/students/${studentId}/docbook`);
  }
}

// ---- Student Leave Types & Entitlement Rules -------------------------------

const leaveTypeSchema = z.object({
  name: z.string().trim().min(1, "Leave type name is required").max(100),
  daysPerYear: z.coerce.number().int().min(0).max(365),
  appliesToCode: z.enum(["student", "both"]).default("student"),
});

export async function createStudentLeaveType(formData: FormData): Promise<void> {
  const session = await requirePermission("student.leave_rule.add");
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    "/students/leave-rules",
  );

  const parsed = leaveTypeSchema.safeParse({
    name: formData.get("name"),
    daysPerYear: formData.get("daysPerYear") || 0,
    appliesToCode: formData.get("appliesToCode") || "student",
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Invalid leave type.");
  }

  const appliesOpts = await getMaster("leave_applies_to");
  const appliesMaster = appliesOpts.find(
    (m) => m.code === parsed.data.appliesToCode,
  );
  // With days given, every programme year gets the rule straight away.
  const ayId = Number(formData.get("ayId")) || 0;
  const days = parsed.data.daysPerYear;
  const programmes =
    ayId > 0 && days > 0
      ? await db
          .select({ programmeId: programme.programmeId, durationYears: programme.durationYears })
          .from(programme)
          .where(eq(programme.isActive, 1))
      : [];

  try {
    await withTransaction(async (tx) => {
      const [res] = await tx.insert(leaveType).values({
        name: parsed.data.name,
        daysPerYear: days,
        appliesTo: appliesMaster?.code ?? parsed.data.appliesToCode,
        appliesToId: appliesMaster?.valueId ?? null,
        isActive: 1,
        createdBy: session.userId,
      });
      const leaveTypeId = Number(res.insertId);
      await recordAudit(
        {
          userId: session.userId,
          action: "leave_type.create_student",
          entityName: "leave_type",
          entityId: leaveTypeId,
          newValue: parsed.data,
        },
        tx,
      );
      for (const p of programmes) {
        for (let yearNo = 1; yearNo <= p.durationYears; yearNo += 1) {
          await saveRule(tx, session.userId, {
            ayId,
            programmeId: p.programmeId,
            yearNo,
            leaveTypeId,
            allowedDays: days,
            carryForwardDays: 0,
            minNoticeDays: 0,
            requiresDocument: false,
            allowExceed: false,
          });
        }
      }
    });
  } catch (error) {
    if (isDuplicate(error)) {
      err(returnTo, `A leave type named '${parsed.data.name}' already exists.`);
    }
    throw error;
  }

  revalidateStudentLeavePaths();
  ok(
    returnTo,
    programmes.length > 0
      ? `'${parsed.data.name}' added with ${days} days for every programme and year.`
      : `'${parsed.data.name}' added. Set its days for each programme and year.`,
  );
}

export async function toggleStudentLeaveTypeActive(
  formData: FormData,
): Promise<void> {
  const session = await requirePermission("student.leave_rule.deactivate");
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    "/students/leave-rules",
  );
  const leaveTypeId = Number(formData.get("id"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;
  if (!leaveTypeId) err(returnTo, "Invalid leave type id.");

  await db
    .update(leaveType)
    .set({ isActive: nextActive })
    .where(eq(leaveType.leaveTypeId, leaveTypeId));

  await recordAudit({
    userId: session.userId,
    action: nextActive ? "leave_type.activate" : "leave_type.deactivate",
    entityName: "leave_type",
    entityId: leaveTypeId,
    newValue: { isActive: nextActive },
  });

  revalidateStudentLeavePaths();
  ok(returnTo, nextActive ? "Leave type switched on." : "Leave type switched off.");
}

const entitlementSchema = z.object({
  ayId: z.coerce.number().int().positive("Select an academic year"),
  programmeId: z.coerce.number().int().positive("Select a programme"),
  yearNo: z.coerce.number().int().min(1).max(10),
  leaveTypeId: z.coerce.number().int().positive("Select a leave type"),
  allowedDays: z.coerce.number().min(0).max(365),
  carryForwardDays: z.coerce.number().min(0).max(365).default(0),
  maxConsecutiveDays: z.string().trim().optional(),
  minNoticeDays: z.coerce.number().int().min(0).max(365).default(0),
  requiresDocument: z.boolean().default(false),
  allowExceed: z.boolean().default(false),
});

type RuleInput = z.infer<typeof entitlementSchema>;

/** The rule for a programme year and leave type, switched on or not. */
async function findRule(
  q: Pick<Tx, "select">,
  d: Pick<RuleInput, "ayId" | "programmeId" | "yearNo" | "leaveTypeId">,
) {
  const rows = await q
    .select()
    .from(leaveEntitlement)
    .where(
      and(
        eq(leaveEntitlement.ayId, d.ayId),
        eq(leaveEntitlement.programmeId, d.programmeId),
        eq(leaveEntitlement.yearNo, d.yearNo),
        eq(leaveEntitlement.leaveTypeId, d.leaveTypeId),
      ),
    )
    .orderBy(sql`${leaveEntitlement.isActive} desc`)
    .limit(1);
  return rows[0] ?? null;
}

/** Adds or changes one rule (audited) and gives it to the students already in that year. */
async function saveRule(tx: Tx, userId: number, d: RuleInput): Promise<{ updated: number; kept: number }> {
  const max = d.maxConsecutiveDays ? Number(d.maxConsecutiveDays) : 0;
  const values = {
    ayId: d.ayId,
    programmeId: d.programmeId,
    yearNo: d.yearNo,
    designationId: null,
    leaveTypeId: d.leaveTypeId,
    allowedDays: d.allowedDays.toFixed(2),
    carryForwardDays: d.carryForwardDays.toFixed(2),
    maxConsecutiveDays: max > 0 ? max.toFixed(2) : null,
    minNoticeDays: d.minNoticeDays,
    requiresDocument: d.requiresDocument ? 1 : 0,
    halfDayAllowed: 0,
    allowExceed: d.allowExceed ? 1 : 0,
    isActive: 1,
  };
  const old = await findRule(tx, d);
  let id: number;
  if (old) {
    id = old.id;
    await tx.update(leaveEntitlement).set(values).where(eq(leaveEntitlement.id, id));
  } else {
    const [res] = await tx.insert(leaveEntitlement).values({ ...values, createdBy: userId });
    id = Number(res.insertId);
  }
  await recordAudit(
    {
      userId,
      action: old ? "leave_entitlement.student_update" : "leave_entitlement.student_create",
      entityName: "leave_entitlement",
      entityId: id,
      oldValue: old ?? undefined,
      newValue: values,
    },
    tx,
  );
  return applyLeaveRuleToStudents(
    {
      ayId: d.ayId,
      programmeId: d.programmeId,
      yearNo: d.yearNo,
      leaveTypeId: d.leaveTypeId,
      oldRule: old
        ? { allowedDays: Number(old.allowedDays), carryForwardDays: Number(old.carryForwardDays) }
        : null,
      newRule: { allowedDays: d.allowedDays, carryForwardDays: d.carryForwardDays },
      actorUserId: userId,
    },
    tx,
  );
}

export async function saveStudentLeaveEntitlement(
  formData: FormData,
): Promise<void> {
  const session = await requireAnyPermission([
    "student.leave_rule.add",
    "student.leave_rule.edit",
  ]);
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    "/students/leave-rules",
  );

  const parsed = entitlementSchema.safeParse({
    ayId: formData.get("ayId"),
    programmeId: formData.get("programmeId"),
    yearNo: formData.get("yearNo"),
    leaveTypeId: formData.get("leaveTypeId"),
    allowedDays: formData.get("allowedDays"),
    carryForwardDays: formData.get("carryForwardDays") || 0,
    maxConsecutiveDays: emptyToNull(formData.get("maxConsecutiveDays")) ?? undefined,
    minNoticeDays: formData.get("minNoticeDays") || 0,
    requiresDocument: formData.get("requiresDocument") === "1",
    allowExceed: formData.get("allowExceed") === "1",
  });
  if (!parsed.success) {
    err(returnTo, parsed.error.issues[0]?.message ?? "Check the leave rule and try again.");
  }
  const d = parsed.data;

  const [prog] = await db
    .select({ name: programme.name, durationYears: programme.durationYears })
    .from(programme)
    .where(eq(programme.programmeId, d.programmeId))
    .limit(1);
  if (!prog) err(returnTo, "Programme not found.");
  if (d.yearNo > prog.durationYears) {
    err(returnTo, `${prog.name} has ${prog.durationYears} years.`);
  }
  const existing = await findRule(db, d);
  if (!hasPermission(session, existing ? "student.leave_rule.edit" : "student.leave_rule.add")) {
    redirect("/403");
  }

  const { updated, kept } = await withTransaction((tx) => saveRule(tx, session.userId, d));

  revalidateStudentLeavePaths();
  const notes = [
    updated > 0 ? `${updated} student(s) updated.` : "",
    kept > 0 ? `${kept} kept the days set for them by hand.` : "",
  ].filter(Boolean);
  ok(returnTo, ["Leave rule saved.", ...notes].join(" "));
}

export async function toggleStudentLeaveEntitlementActive(
  formData: FormData,
): Promise<void> {
  const session = await requirePermission("student.leave_rule.deactivate");
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    "/students/leave-rules",
  );
  const id = Number(formData.get("id"));
  const nextActive = Number(formData.get("nextActive")) === 1 ? 1 : 0;
  if (!id) err(returnTo, "Invalid rule id.");

  await db
    .update(leaveEntitlement)
    .set({ isActive: nextActive })
    .where(eq(leaveEntitlement.id, id));

  await recordAudit({
    userId: session.userId,
    action: nextActive
      ? "leave_entitlement.student_activate"
      : "leave_entitlement.student_deactivate",
    entityName: "leave_entitlement",
    entityId: id,
    newValue: { isActive: nextActive },
  });

  revalidateStudentLeavePaths();
  ok(
    returnTo,
    nextActive
      ? "Leave rule switched on."
      : "Leave rule switched off.",
  );
}

/** Sets one student's allowed days for one leave type by hand. */
export async function adjustStudentLeaveBalance(
  formData: FormData,
): Promise<void> {
  const session = await requirePermission("student.leave.balance.manage");
  const returnTo = sanitizeReturnTo(
    formData.get("returnTo"),
    "/students/leave-rules",
  );
  const enrollmentId = Number(formData.get("enrollmentId"));
  const leaveTypeId = Number(formData.get("leaveTypeId"));
  const rawDays = emptyToNull(formData.get("allowedDays"));
  const allowedDays = Number(rawDays);
  if (!enrollmentId || !leaveTypeId) err(returnTo, "Leave balance not found.");
  if (rawDays === null || !Number.isFinite(allowedDays) || allowedDays < 0 || allowedDays > 365) {
    err(returnTo, "Enter the days allowed, from 0 to 365.");
  }

  const [en] = await db
    .select({ studentId: enrollment.studentId, ayId: enrollment.ayId })
    .from(enrollment)
    .where(eq(enrollment.enrollmentId, enrollmentId))
    .limit(1);
  if (!en) err(returnTo, "Enrollment not found.");

  const saved = await withTransaction(async (tx) => {
    await createLeaveBalances(enrollmentId, { actorUserId: session.userId, missingOnly: true }, tx);
    const [row] = await tx
      .select({ id: leaveBalance.id, allowedDays: leaveBalance.allowedDays })
      .from(leaveBalance)
      .where(
        and(
          eq(leaveBalance.personType, "student"),
          eq(leaveBalance.enrollmentId, enrollmentId),
          eq(leaveBalance.ayId, en.ayId),
          eq(leaveBalance.leaveTypeId, leaveTypeId),
        ),
      )
      .limit(1);
    if (!row) return false;
    await tx
      .update(leaveBalance)
      .set({ allowedDays: allowedDays.toFixed(2) })
      .where(eq(leaveBalance.id, row.id));
    await recordAudit(
      {
        userId: session.userId,
        action: "leave_balance.student_adjust",
        entityName: "leave_balance",
        entityId: row.id,
        oldValue: { allowedDays: row.allowedDays },
        newValue: { allowedDays: allowedDays.toFixed(2) },
      },
      tx,
    );
    return true;
  });
  if (!saved) err(returnTo, "There is no leave rule for this student's year. Add the rule first.");

  revalidateStudentLeavePaths(en.studentId);
  ok(returnTo, "Allowed days saved.");
}

// ---- Student Leave Request, Coordinator / Principal Approval & Cancel ------

const applyStudentLeaveSchema = z.object({
  enrollmentId: z.coerce.number().int().positive("Select a valid student enrollment"),
  leaveTypeId: z.coerce.number().int().positive("Select a leave type"),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid From date required"),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Valid To date required"),
  reason: z.string().trim().max(255).optional(),
});

/** The office writes a leave down for a student. */
export async function applyStudentLeave(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(["student.leave.add", "student.self.view"]);
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), hasPermission(session, "student.leave.add") ? "/students/leave" : "/students/my-leave");
  const res = await addLeave(session, formData);
  if ("error" in res) err(returnTo, res.error);
  ok(returnTo, res.message);
}

/** A student asks for leave; the window stays open with everything typed when it can't be asked. */
export async function askStudentLeave(_prev: { error: string } | null, formData: FormData): Promise<{ error: string } | null> {
  const session = await requirePermission("student.self.view");
  const res = await addLeave(session, formData);
  if ("error" in res) return res;
  ok("/students/my-leave", "Leave asked. You see the answer here.");
}

async function addLeave(session: SessionUser, formData: FormData): Promise<{ error: string } | { message: string }> {
  const isStaffSubmitter = hasPermission(session, "student.leave.add");

  let targetEnrollmentId = Number(formData.get("enrollmentId") || 0);
  if (!isStaffSubmitter) {
    const own = await getStudentEnrollmentForUser(session.userId);
    if (!own) return { error: "You are not in a batch yet. Ask the office." };
    targetEnrollmentId = own.enrollmentId;
  }

  const parsed = applyStudentLeaveSchema.safeParse({
    enrollmentId: targetEnrollmentId,
    leaveTypeId: formData.get("leaveTypeId"),
    fromDate: formData.get("fromDate"),
    toDate: formData.get("toDate"),
    reason: emptyToNull(formData.get("reason")) ?? undefined,
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Fill in the dates and the kind of leave." };

  const d = parsed.data;

  const enRows = await db
    .select({
      enrollmentId: enrollment.enrollmentId,
      studentId: enrollment.studentId,
      ayId: enrollment.ayId,
      yearNo: enrollment.yearNo,
      programmeId: batch.programmeId,
      programmeName: programme.name,
    })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .where(eq(enrollment.enrollmentId, d.enrollmentId))
    .limit(1);

  if (enRows.length === 0) return { error: "Enrollment record not found." };
  const targetEn = enRows[0];

  // Upload document if provided
  let documentUrl = emptyToNull(formData.get("documentUrl"));
  const docFile = formData.get("docFile") ?? formData.get("documentFile");
  if (isUploadFile(docFile)) {
    try {
      documentUrl = await saveUploadedFile({
        file: docFile,
        subdir: "leave-docs",
        allowedMimeTypes: DOCUMENT_MIME_TYPES,
      });
    } catch (e) {
      return { error: e instanceof Error ? e.message : "Failed to upload document." };
    }
  }

  const [rules, balances, existingReqs, principalThreshold] = await Promise.all([
    listStudentEntitlementsForYear(targetEn.ayId, {
      programmeId: targetEn.programmeId,
      yearNo: targetEn.yearNo,
    }),
    getStudentLeaveBalances(targetEn.enrollmentId, targetEn.ayId),
    db
      .select({
        leaveId: studentLeaveRequest.leaveId,
        leaveTypeId: studentLeaveRequest.leaveTypeId,
        fromDate: studentLeaveRequest.fromDate,
        toDate: studentLeaveRequest.toDate,
        days: studentLeaveRequest.days,
        status: studentLeaveRequest.status,
      })
      .from(studentLeaveRequest)
      .where(eq(studentLeaveRequest.enrollmentId, targetEn.enrollmentId)),
    getStudentPrincipalThreshold(),
  ]);

  const rule = rules.find((r) => r.leaveTypeId === d.leaveTypeId) ?? null;
  const bal = balances.find((b) => b.leaveTypeId === d.leaveTypeId) ?? null;

  const check = validateLeaveApplication({
    leaveTypeId: d.leaveTypeId,
    fromDate: d.fromDate,
    toDate: d.toDate,
    halfDay: false,
    appliedDate: todayKolkataIso(),
    documentUrl,
    principalThresholdDays: principalThreshold,
    entitlement: rule,
    balance: bal ? { allowedDays: bal.allowedDays, availedDays: bal.availedDays } : null,
    existingLeaves: existingReqs
      .filter((r) => r.leaveTypeId != null)
      .map((r) => ({
        leaveId: r.leaveId,
        leaveTypeId: r.leaveTypeId!,
        fromDate: r.fromDate,
        toDate: r.toDate,
        days: Number(r.days),
        status: r.status,
      })),
    scopeLabel: "programme year",
  });

  if (!check.valid) return { error: check.errors[0] ?? "This leave can't be asked." };

  const [res] = await db.insert(studentLeaveRequest).values({
    enrollmentId: targetEn.enrollmentId,
    ayId: targetEn.ayId,
    leaveTypeId: d.leaveTypeId,
    leaveType: rule?.leaveTypeName ?? "Leave",
    fromDate: d.fromDate,
    toDate: d.toDate,
    days: check.days.toFixed(2),
    reason: d.reason ?? null,
    documentUrl,
    requiresPrincipal: check.requiresPrincipal ? 1 : 0,
    status: "pending",
    createdBy: session.userId,
  });

  const newLeaveId = Number(res.insertId);
  await recordAudit({
    userId: session.userId,
    action: "student_leave.apply",
    entityName: "student_leave_request",
    entityId: newLeaveId,
    newValue: {
      enrollmentId: targetEn.enrollmentId,
      studentId: targetEn.studentId,
      leaveTypeId: d.leaveTypeId,
      fromDate: d.fromDate,
      toDate: d.toDate,
      days: check.days,
      requiresPrincipal: check.requiresPrincipal,
    },
  });

  revalidateStudentLeavePaths(targetEn.studentId);
  const warningSuffix =
    check.warnings.length > 0 ? ` Note: ${check.warnings.join(" ")}` : "";
  const principalSuffix = check.requiresPrincipal
    ? " The Principal has to approve it."
    : "";
  return { message: `Leave request added for ${check.days} day(s).${principalSuffix}${warningSuffix}` };
}

class LeaveAlreadyDecided extends Error {}

export async function decideStudentLeave(formData: FormData): Promise<void> {
  const session = await requireAnyPermission([
    "student.leave.approve",
    "student.leave.approve_principal",
  ]);
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/students/leave");
  const leaveId = Number(formData.get("id"));
  const decision = String(formData.get("decision") ?? "").trim();
  const decisionNote = emptyToNull(formData.get("decisionNote"));
  if (!leaveId || (decision !== "approved" && decision !== "rejected")) {
    err(returnTo, "Invalid student leave decision.");
  }

  const rows = await db
    .select({
      req: studentLeaveRequest,
      studentId: student.studentId,
      studentName: student.name,
      studentEmail: student.email,
      ayId: enrollment.ayId,
      yearNo: enrollment.yearNo,
      batchCoordinatorStaffId: batch.coordinatorStaffId,
      deptHeadUserId: department.headUserId,
      programmeName: programme.name,
      leaveTypeName: leaveType.name,
    })
    .from(studentLeaveRequest)
    .innerJoin(enrollment, eq(studentLeaveRequest.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .leftJoin(department, eq(programme.deptId, department.deptId))
    .leftJoin(leaveType, eq(studentLeaveRequest.leaveTypeId, leaveType.leaveTypeId))
    .where(eq(studentLeaveRequest.leaveId, leaveId))
    .limit(1);

  if (rows.length === 0) err(returnTo, "Student leave request not found.");
  const target = rows[0];
  const row = target.req;

  const actor = await getLeaveActor(session);
  const decisionCheck = checkLeaveDecision(
    actor,
    {
      coordinatorStaffId: target.batchCoordinatorStaffId,
      deptHeadUserId: target.deptHeadUserId,
    },
    row.status,
  );
  if (!decisionCheck.ok) err(returnTo, decisionCheck.reason);

  const [actorStaffRows, instRows] = await Promise.all([
    db
      .select({ staffId: staff.staffId, name: staff.name })
      .from(staff)
      .where(eq(staff.userId, session.userId))
      .limit(1),
    db.select({ name: institution.name }).from(institution).limit(1),
  ]);

  const actorStaffId = actorStaffRows[0]?.staffId ?? null;
  const actorName = actorStaffRows[0]?.name ?? session.username;
  const institutionName = instRows[0]?.name ?? "Nursing College";
  const approvedStatus = studentLeaveApprovedStatus(actor, {
    status: row.status,
    requiresPrincipal: row.requiresPrincipal === 1,
  });
  let nextStatus = "";
  let statusLabel = "";
  let decisionOutboxId: number | null = null;

  // Classes already marked on these days follow the leave.
  const leaveMarks = {
    enrollmentId: row.enrollmentId,
    studentName: target.studentName,
    from: row.fromDate,
    to: row.toDate,
    leaveTypeName: target.leaveTypeName ?? row.leaveType,
    actorUserId: session.userId,
  };

  // Only move the request on if nobody else decided it since it was read.
  const stillInStatus = and(
    eq(studentLeaveRequest.leaveId, leaveId),
    eq(studentLeaveRequest.status, row.status),
  );
  let alreadyDecided = false;

  try {
    await withTransaction(async (tx) => {
      const now = nowMysqlUtc();
      const ayId = row.ayId ?? target.ayId;
      const daysNum = Number(row.days);

      if (decision === "rejected") {
        nextStatus = "rejected";
        statusLabel = "Rejected";
        const [res] = await tx
          .update(studentLeaveRequest)
          .set({
            status: "rejected",
            approvedBy: actorStaffId,
            approvedByUserId: session.userId,
            decidedOn: now,
            decisionNote,
          })
          .where(stillInStatus);
        if (res.affectedRows === 0) throw new LeaveAlreadyDecided();
      } else if (approvedStatus === "coordinator_approved") {
        nextStatus = "coordinator_approved";
        statusLabel = "Coordinator Approved (Pending Principal Approval)";
        const [res] = await tx
          .update(studentLeaveRequest)
          .set({
            status: "coordinator_approved",
            coordinatorApprovedBy: session.userId,
            coordinatorDecidedOn: now,
            decisionNote,
          })
          .where(stillInStatus);
        if (res.affectedRows === 0) throw new LeaveAlreadyDecided();
      } else {
        nextStatus = "approved";
        statusLabel = "Approved";
        const [res] = await tx
          .update(studentLeaveRequest)
          .set({
            status: "approved",
            approvedBy: actorStaffId,
            approvedByUserId: session.userId,
            decidedOn: now,
            decisionNote,
            ...(row.coordinatorApprovedBy
              ? {}
              : { coordinatorApprovedBy: session.userId, coordinatorDecidedOn: now }),
          })
          .where(stillInStatus);
        if (res.affectedRows === 0) throw new LeaveAlreadyDecided();

        if (row.leaveTypeId) {
          // The days taken must count against the rule's days, not against an empty balance.
          await createLeaveBalances(
            row.enrollmentId,
            { actorUserId: session.userId, missingOnly: true },
            tx,
          );
          await tx
            .insert(leaveBalance)
            .values({
              personType: "student",
              staffId: null,
              enrollmentId: row.enrollmentId,
              ayId,
              leaveTypeId: row.leaveTypeId,
              allowedDays: "0.00",
              availedDays: daysNum.toFixed(2),
              createdBy: session.userId,
            })
            .onDuplicateKeyUpdate({
              set: {
                availedDays: sql`${leaveBalance.availedDays} + ${daysNum.toFixed(2)}`,
              },
            });
        }
        await updateMarksForLeave({ ...leaveMarks, approved: true }, tx);
      }

      if (target.studentEmail) {
        decisionOutboxId = await queueMessageIfActive(
          {
            channel: "email",
            toAddress: target.studentEmail,
            templateCode: "student_leave_status",
            variables: {
              institution_name: institutionName,
              student_name: target.studentName,
              leave_type: target.leaveTypeName ?? row.leaveType ?? "Leave",
              from_date: formatIndiaDate(row.fromDate),
              to_date: formatIndiaDate(row.toDate),
              days: String(daysNum),
              programme_year: `${target.programmeName} · Year ${target.yearNo}`,
              status_label: statusLabel,
              decision_note: decisionNote ?? "—",
              reviewed_by: actorName,
            },
            relatedEntity: "student_leave_request",
            relatedId: leaveId,
          },
          tx,
        );
      }

      await recordAudit(
        {
          userId: session.userId,
          action: `student_leave.${nextStatus}`,
          entityName: "student_leave_request",
          entityId: leaveId,
          oldValue: { status: row.status },
          newValue: {
            status: nextStatus,
            approvedByUserId: session.userId,
            decisionNote,
            days: daysNum,
          },
        },
        tx,
      );
    });
  } catch (e) {
    if (!(e instanceof LeaveAlreadyDecided)) throw e;
    alreadyDecided = true;
  }
  if (alreadyDecided) {
    err(returnTo, "Someone else decided this leave request first. Nothing was changed.");
  }

  await dispatchOutboxIds([decisionOutboxId]);

  revalidateStudentLeavePaths(target.studentId);
  const outcome =
    nextStatus === "approved"
      ? "approved"
      : nextStatus === "rejected"
        ? "rejected"
        : "sent to the Principal";
  ok(returnTo, `${target.studentName}'s leave ${outcome}.`);
}

export async function cancelStudentLeave(formData: FormData): Promise<void> {
  const session = await requireAnyPermission([
    "student.leave.cancel",
    "student.leave.approve",
    "student.leave.add",
    "student.self.view",
  ]);
  const returnTo = sanitizeReturnTo(formData.get("returnTo"), "/students/leave");
  const leaveId = Number(formData.get("id"));
  const decisionNote = emptyToNull(formData.get("decisionNote")) ?? "Cancelled";
  if (!leaveId) err(returnTo, "Invalid student leave id.");

  const rows = await db
    .select({
      req: studentLeaveRequest,
      studentId: student.studentId,
      studentUserId: student.userId,
      studentName: student.name,
      studentEmail: student.email,
      ayId: enrollment.ayId,
      yearNo: enrollment.yearNo,
      batchCoordinatorStaffId: batch.coordinatorStaffId,
      deptHeadUserId: department.headUserId,
      programmeName: programme.name,
      leaveTypeName: leaveType.name,
    })
    .from(studentLeaveRequest)
    .innerJoin(enrollment, eq(studentLeaveRequest.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .leftJoin(department, eq(programme.deptId, department.deptId))
    .leftJoin(leaveType, eq(studentLeaveRequest.leaveTypeId, leaveType.leaveTypeId))
    .where(eq(studentLeaveRequest.leaveId, leaveId))
    .limit(1);

  if (rows.length === 0) err(returnTo, "Student leave request not found.");
  const target = rows[0];
  const row = target.req;

  const isOwner = target.studentUserId === session.userId;
  const canStaffCancel =
    hasPermission(session, "student.leave.cancel") ||
    hasPermission(session, "student.leave.approve");
  if (!isOwner && !canStaffCancel) redirect("/403");
  if (
    !canCancelLeaveRequest(
      await getLeaveActor(session),
      {
        coordinatorStaffId: target.batchCoordinatorStaffId,
        deptHeadUserId: target.deptHeadUserId,
      },
      isOwner,
    )
  ) {
    err(
      returnTo,
      "You can only cancel leave requests for batches you coordinate. Ask the office or the Principal.",
    );
  }

  if (row.status === "rejected" || row.status === "cancelled") {
    err(returnTo, `Leave request is already ${row.status}.`);
  }
  // Once it has started, the attendance of those days hangs on it: only the college takes it away.
  const tooLate = canStaffCancel ? null : ownStudentLeaveCancelError({ status: row.status, fromDate: row.fromDate, today: todayKolkataIso() });
  if (tooLate) err(returnTo, tooLate);

  const instRows = await db.select({ name: institution.name }).from(institution).limit(1);
  const institutionName = instRows[0]?.name ?? "Nursing College";
  let cancelOutboxId: number | null = null;

  // Classes already marked on these days follow the leave.
  const leaveMarks = {
    enrollmentId: row.enrollmentId,
    studentName: target.studentName,
    from: row.fromDate,
    to: row.toDate,
    leaveTypeName: target.leaveTypeName ?? row.leaveType,
    actorUserId: session.userId,
  };

  let changedMeanwhile = false;
  try {
    await withTransaction(async (tx) => {
      const now = nowMysqlUtc();
      const ayId = row.ayId ?? target.ayId;
      const daysNum = Number(row.days);

      // Only if nobody decided or cancelled it since it was read, so days are given back once.
      const [res] = await tx
        .update(studentLeaveRequest)
        .set({ status: "cancelled", decidedOn: now, decisionNote })
        .where(and(eq(studentLeaveRequest.leaveId, leaveId), eq(studentLeaveRequest.status, row.status)));
      if (res.affectedRows === 0) throw new LeaveAlreadyDecided();

      if (row.status === "approved" && row.leaveTypeId) {
        await tx
          .update(leaveBalance)
          .set({
            availedDays: sql`GREATEST(0, ${leaveBalance.availedDays} - ${daysNum.toFixed(2)})`,
          })
          .where(
            and(
              eq(leaveBalance.personType, "student"),
              eq(leaveBalance.enrollmentId, row.enrollmentId),
              eq(leaveBalance.ayId, ayId),
              eq(leaveBalance.leaveTypeId, row.leaveTypeId),
            ),
          );
      }

      if (row.status === "approved") await updateMarksForLeave({ ...leaveMarks, approved: false }, tx);

      if (target.studentEmail && !isOwner) {
        cancelOutboxId = await queueMessageIfActive(
          {
            channel: "email",
            toAddress: target.studentEmail,
            templateCode: "student_leave_status",
            variables: {
              institution_name: institutionName,
              student_name: target.studentName,
              leave_type: target.leaveTypeName ?? row.leaveType ?? "Leave",
              from_date: formatIndiaDate(row.fromDate),
              to_date: formatIndiaDate(row.toDate),
              days: String(daysNum),
              programme_year: `${target.programmeName} · Year ${target.yearNo}`,
              status_label: "Cancelled",
              decision_note: decisionNote,
              reviewed_by: session.username,
            },
            relatedEntity: "student_leave_request",
            relatedId: leaveId,
          },
          tx,
        );
      }

      await recordAudit(
        {
          userId: session.userId,
          action: "student_leave.cancel",
          entityName: "student_leave_request",
          entityId: leaveId,
          oldValue: { status: row.status },
          newValue: { status: "cancelled", decisionNote, daysRestored: row.status === "approved" ? daysNum : 0 },
        },
        tx,
      );
    });
  } catch (e) {
    if (!(e instanceof LeaveAlreadyDecided)) throw e;
    changedMeanwhile = true;
  }
  if (changedMeanwhile) {
    err(returnTo, "Someone else changed this leave request first. Nothing was changed.");
  }

  await dispatchOutboxIds([cancelOutboxId]);

  revalidateStudentLeavePaths(target.studentId);
  ok(returnTo, isOwner ? "Leave cancelled." : `${target.studentName}'s leave cancelled.`);
}
