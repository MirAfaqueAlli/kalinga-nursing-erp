"use server";

import { and, eq, inArray, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  department,
  designation,
  institution,
  leaveBalance,
  leaveEntitlement,
  leaveType,
  staff,
  staffLeave,
} from "@/db/schema";
import { tellCoversCancelled } from "@/lib/academic-calendar";
import { syncOpenSubstitutionsForStaffLeave } from "@/lib/academics";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { cancelCoversForLeave, followDuties, releaseCoversOf, tellClassesHeld } from "@/lib/class-cover";
import { daysOffBetween } from "@/lib/days-off";
import { isDuplicate } from "@/lib/db-errors";
import {
  deptInScope,
  getDepartmentScope,
  LEAVE_ADD_ANY,
  LEAVE_ADD_DEPARTMENT,
  LEAVE_APPROVE_DEPARTMENT,
  leaveDecisionError,
  NOT_YOUR_DEPARTMENT,
  staffLeaveApprovedStatus,
} from "@/lib/department-scope";
import {
  ensureStaffLeaveBalancesForAcademicYear,
  formatIndiaDate,
  getLeavePrincipalThreshold,
  isNoLimitRule,
  isValidIsoDate,
  ownLeaveCancelError,
  todayKolkataIso,
  validateLeaveApplication,
} from "@/lib/leave";
import { getMaster } from "@/lib/masters";
import { dispatchOutboxIds, queueMessageIfActive } from "@/lib/messaging/outbox";
import { setSetting } from "@/lib/settings";
import {
  academicYearOn,
  getTypesSkippingHolidays,
  listOwnLeave,
  listPrincipalUserIds,
  SKIP_HOLIDAYS_SETTING,
} from "@/lib/staff-leave";
import { DOCUMENT_MIME_TYPES, isUploadFile, saveUploadedFile } from "@/lib/storage";
import { sendUpdate } from "@/lib/user-updates";

type FormState = { error: string } | null;

const LEAVE = "/staff/leave";
const RULES = "/staff/leave-rules";
const MY_LEAVE = "/staff/my-leave";

/** Back to a staff page as it was, with a message; never anywhere else. */
function done(formData: FormData, fallback: string, message: string, kind: "notice" | "error" = "notice"): never {
  const raw = formData.get("returnTo");
  const target = typeof raw === "string" && /^\/staff(\/|\?|$)/.test(raw) ? raw : fallback;
  const [path, query] = target.split("?");
  const params = new URLSearchParams(query);
  params.delete("error");
  params.delete("notice");
  params.set(kind, message);
  redirect(`${path}?${params}`);
}

function text(formData: FormData, key: string): string {
  const v = formData.get(key);
  return typeof v === "string" ? v.trim() : "";
}

function nowMysqlUtc(): string {
  return new Date().toISOString().slice(0, 19).replace("T", " ");
}

function revalidateLeavePaths(staffId?: number) {
  for (const p of ["/staff", LEAVE, RULES, MY_LEAVE, "/staff/my-profile", "/staff/calendar"]) revalidatePath(p);
  if (staffId) revalidatePath(`/staff/directory/${staffId}`);
}

const daysText = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** The note staff read with a decision. */
function noteError(note: string, label: string): string | null {
  if (note.length < 5) return `Write ${label} (at least 5 characters).`;
  if (note.length > 500) return "Keep it to 500 characters.";
  return null;
}

// =============================================================================
// 1. ASKING FOR LEAVE
// =============================================================================

const applicationSchema = z.object({
  staffId: z.coerce.number().int().positive("Choose the staff member."),
  leaveTypeId: z.coerce.number().int().positive("Choose the leave type."),
  fromDate: z.string().refine(isValidIsoDate, "Enter the first day of the leave."),
  toDate: z.string().refine(isValidIsoDate, "Enter the last day of the leave."),
  reason: z.string().min(3, "Write the reason.").max(2000),
});

/** One's own leave, or someone else's for those who may file it. */
export async function applyStaffLeave(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAnyPermission(["staff.leave.add", "staff.self.view"]);
  const halfDay = text(formData, "halfDay") === "1" || text(formData, "halfDay") === "on";
  const fromDate = text(formData, "fromDate");
  const parsed = applicationSchema.safeParse({
    staffId: formData.get("staffId"),
    leaveTypeId: formData.get("leaveTypeId"),
    fromDate,
    // A half day is one day: the last day may be left empty.
    toDate: text(formData, "toDate") || (halfDay ? fromDate : ""),
    reason: text(formData, "reason"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check the leave details." };
  const data = parsed.data;

  const [target] = await db.select().from(staff).where(eq(staff.staffId, data.staffId)).limit(1);
  if (!target) return { error: "Staff member not found." };
  const isSelf = target.userId === session.userId;
  if (!isSelf) {
    const fileScope = await getDepartmentScope(session, { any: LEAVE_ADD_ANY, own: LEAVE_ADD_DEPARTMENT });
    if (!deptInScope(fileScope, target.deptId)) {
      if (hasPermission(session, LEAVE_ADD_DEPARTMENT)) return { error: NOT_YOUR_DEPARTMENT };
      redirect("/403");
    }
  }
  if (target.status !== "active") return { error: `${target.name} is not active.` };

  // The days count against the year the leave starts in, not today's year.
  const ay = await academicYearOn(data.fromDate);
  if (!ay) return { error: `No academic year covers ${formatIndiaDate(data.fromDate)}.` };

  const [[rule], [balance], own, thresholdDays, [type], skipping] = await Promise.all([
    db
      .select()
      .from(leaveEntitlement)
      .where(
        and(
          eq(leaveEntitlement.ayId, ay.ayId),
          eq(leaveEntitlement.designationId, target.designationId),
          eq(leaveEntitlement.leaveTypeId, data.leaveTypeId),
          eq(leaveEntitlement.isActive, 1),
        ),
      )
      .limit(1),
    db
      .select()
      .from(leaveBalance)
      .where(
        and(
          eq(leaveBalance.personType, "staff"),
          eq(leaveBalance.staffId, target.staffId),
          eq(leaveBalance.ayId, ay.ayId),
          eq(leaveBalance.leaveTypeId, data.leaveTypeId),
        ),
      )
      .limit(1),
    listOwnLeave(target.staffId),
    getLeavePrincipalThreshold(),
    db.select().from(leaveType).where(eq(leaveType.leaveTypeId, data.leaveTypeId)).limit(1),
    getTypesSkippingHolidays(),
  ]);
  if (!type || type.isActive !== 1) return { error: "Choose a leave type from the list." };
  if (!rule) return { error: `${type.name} is not set up for this designation in ${ay.label}.` };

  const holidays =
    skipping.has(type.leaveTypeId) && data.toDate >= data.fromDate
      ? new Set((await daysOffBetween(data.fromDate, data.toDate, "staff")).keys())
      : undefined;
  const file = formData.get("documentFile");
  const hasFile = isUploadFile(file);

  const check = validateLeaveApplication({
    leaveTypeId: data.leaveTypeId,
    fromDate: data.fromDate,
    toDate: data.toDate,
    halfDay,
    appliedDate: todayKolkataIso(),
    // Checked before the file is stored, so a refusal leaves no stray file.
    documentUrl: hasFile ? "attached" : null,
    principalThresholdDays: thresholdDays,
    entitlement: {
      id: rule.id,
      leaveTypeId: rule.leaveTypeId,
      leaveTypeName: type.name,
      ayId: rule.ayId,
      designationId: rule.designationId,
      allowedDays: Number(rule.allowedDays),
      carryForwardDays: Number(rule.carryForwardDays),
      maxConsecutiveDays: rule.maxConsecutiveDays != null ? Number(rule.maxConsecutiveDays) : null,
      minNoticeDays: rule.minNoticeDays,
      requiresDocument: rule.requiresDocument === 1,
      halfDayAllowed: rule.halfDayAllowed === 1,
      allowExceed: rule.allowExceed === 1,
      isActive: true,
    },
    balance: balance
      ? { allowedDays: Number(balance.allowedDays), availedDays: Number(balance.availedDays) }
      : null,
    existingLeaves: own.map((l) => ({
      ...l,
      days: Number(l.days),
      otherYear: l.ayId != null && l.ayId !== ay.ayId,
    })),
    skipHolidays: holidays,
  });
  if (!check.valid) return { error: check.errors[0] ?? "This leave can't be asked for." };

  // Only an uploaded file is stored: a path typed into the form could point at someone else's document.
  let documentUrl: string | null = null;
  if (hasFile) {
    try {
      documentUrl = await saveUploadedFile({ file, subdir: "leave-docs", allowedMimeTypes: DOCUMENT_MIME_TYPES });
    } catch (e) {
      return { error: e instanceof Error ? e.message : "The document could not be saved." };
    }
  }

  const refused = await withTransaction(async (tx): Promise<string | null> => {
    // One request at a time per person: a double click must not file it twice.
    await tx.select({ id: staff.staffId }).from(staff).where(eq(staff.staffId, target.staffId)).for("update");
    const now = await listOwnLeave(target.staffId, tx);
    if (
      now.some(
        (l) =>
          !own.some((o) => o.leaveId === l.leaveId) &&
          l.status !== "rejected" &&
          l.fromDate <= data.toDate &&
          l.toDate >= data.fromDate,
      )
    ) {
      return "This leave was just added.";
    }
    await ensureStaffLeaveBalancesForAcademicYear(
      { ayId: ay.ayId, staffId: target.staffId, actorUserId: session.userId, onlyMissing: true },
      tx,
    );
    const slot = text(formData, "halfDaySlot") === "second_half" ? "second_half" : "first_half";
    const [res] = await tx.insert(staffLeave).values({
      staffId: target.staffId,
      leaveTypeId: data.leaveTypeId,
      ayId: ay.ayId,
      fromDate: data.fromDate,
      toDate: data.toDate,
      days: check.days.toFixed(2),
      halfDay: halfDay ? 1 : 0,
      halfDaySlot: halfDay ? slot : null,
      reason: data.reason,
      documentUrl,
      status: "pending",
      requiresPrincipal: check.requiresPrincipal ? 1 : 0,
      createdBy: session.userId,
    });
    await recordAudit(
      {
        userId: session.userId,
        action: "staff_leave.apply",
        entityName: "staff_leave",
        entityId: Number(res.insertId),
        newValue: {
          staffId: target.staffId,
          leaveTypeName: type.name,
          year: ay.label,
          fromDate: data.fromDate,
          toDate: data.toDate,
          days: check.days,
          halfDay,
          requiresPrincipal: check.requiresPrincipal,
          warnings: check.warnings,
        },
      },
      tx,
    );
    return null;
  });
  if (refused) return { error: refused };

  revalidateLeavePaths(target.staffId);
  done(
    formData,
    isSelf ? MY_LEAVE : LEAVE,
    [
      `${daysText(check.days)} of ${type.name} ${isSelf ? "sent for approval" : `added for ${target.name}: waiting for approval`}.`,
      check.warnings[0],
    ]
      .filter(Boolean)
      .join(" "),
  );
}

// =============================================================================
// 2. DECIDING AND CANCELLING
// =============================================================================

class LeaveChangedError extends Error {}

/** Locks a leave row and checks it still has the status the decision was based on. */
async function lockLeaveAtStatus(tx: Tx, leaveId: number, expected: string): Promise<void> {
  const [fresh] = await tx
    .select({ status: staffLeave.status })
    .from(staffLeave)
    .where(eq(staffLeave.leaveId, leaveId))
    .for("update");
  if (!fresh || fresh.status !== expected) {
    throw new LeaveChangedError("Someone else has just changed this leave. Reload the page.");
  }
}

async function loadLeave(leaveId: number) {
  if (!Number.isInteger(leaveId) || leaveId <= 0) return null;
  const [row] = await db
    .select({
      leave: staffLeave,
      staffName: staff.name,
      staffEmail: staff.email,
      staffUserId: staff.userId,
      designationId: staff.designationId,
      deptId: staff.deptId,
      deptHeadUserId: department.headUserId,
      leaveTypeName: leaveType.name,
    })
    .from(staffLeave)
    .innerJoin(staff, eq(staffLeave.staffId, staff.staffId))
    .innerJoin(department, eq(staff.deptId, department.deptId))
    .innerJoin(leaveType, eq(staffLeave.leaveTypeId, leaveType.leaveTypeId))
    .where(eq(staffLeave.leaveId, leaveId))
    .limit(1);
  return row ?? null;
}

const datesText = (l: { fromDate: string; toDate: string }) =>
  l.fromDate === l.toDate
    ? formatIndiaDate(l.fromDate)
    : `${formatIndiaDate(l.fromDate)} to ${formatIndiaDate(l.toDate)}`;

/** Takes the days off the balance. Returns why it can't, or null. */
async function takeDays(
  tx: Tx,
  p: { staffId: number; designationId: number; leaveTypeId: number; ayId: number; days: number; actorUserId: number },
): Promise<string | null> {
  await ensureStaffLeaveBalancesForAcademicYear(
    { ayId: p.ayId, staffId: p.staffId, actorUserId: p.actorUserId, onlyMissing: true },
    tx,
  );
  const [[bal], [rule]] = [
    await tx
      .select()
      .from(leaveBalance)
      .where(
        and(
          eq(leaveBalance.personType, "staff"),
          eq(leaveBalance.staffId, p.staffId),
          eq(leaveBalance.ayId, p.ayId),
          eq(leaveBalance.leaveTypeId, p.leaveTypeId),
        ),
      )
      .limit(1)
      .for("update"),
    await tx
      .select({ allowedDays: leaveEntitlement.allowedDays, allowExceed: leaveEntitlement.allowExceed })
      .from(leaveEntitlement)
      .where(
        and(
          eq(leaveEntitlement.ayId, p.ayId),
          eq(leaveEntitlement.designationId, p.designationId),
          eq(leaveEntitlement.leaveTypeId, p.leaveTypeId),
          eq(leaveEntitlement.isActive, 1),
        ),
      )
      .limit(1),
  ];
  const allowed = bal ? Number(bal.allowedDays) : 0;
  const left = Number((allowed - (bal ? Number(bal.availedDays) : 0)).toFixed(2));
  if (p.days > left && rule?.allowExceed !== 1) {
    return `Only ${daysText(Math.max(0, left))} left. Reject it, or give more days under Leave Rules & Balances.`;
  }
  if (bal) {
    await tx
      .update(leaveBalance)
      .set({ availedDays: sql`${leaveBalance.availedDays} + ${p.days.toFixed(2)}` })
      .where(eq(leaveBalance.id, bal.id));
  } else {
    await tx.insert(leaveBalance).values({
      personType: "staff",
      staffId: p.staffId,
      enrollmentId: null,
      ayId: p.ayId,
      leaveTypeId: p.leaveTypeId,
      allowedDays: "0.00",
      availedDays: p.days.toFixed(2),
      createdBy: p.actorUserId,
    });
  }
  return null;
}

export async function decideStaffLeave(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAnyPermission([
    "staff.leave.approve",
    LEAVE_APPROVE_DEPARTMENT,
    "staff.leave.approve_principal",
  ]);
  const decision = text(formData, "decision");
  const note = text(formData, "decisionNote");
  if (decision !== "approved" && decision !== "rejected") return { error: "Choose approve or reject." };

  const target = await loadLeave(Number(formData.get("id")));
  if (!target) return { error: "Leave request not found." };
  const row = target.leave;

  const approveScope = await getDepartmentScope(session, { any: "staff.leave.approve", own: LEAVE_APPROVE_DEPARTMENT });
  const actorIsFinal = session.isSuper || hasPermission(session, "staff.leave.approve_principal");
  const blocked = leaveDecisionError({
    status: row.status,
    isOwnLeave: target.staffUserId === session.userId,
    isSuper: session.isSuper,
    firstStageInScope: deptInScope(approveScope, target.deptId),
    scopeAll: approveScope.all,
    canPrincipal: hasPermission(session, "staff.leave.approve_principal"),
    deptHeadUserId: target.deptHeadUserId,
    actorUserId: session.userId,
  });
  if (blocked) return { error: blocked };

  // The Principal's leave: only the admin login, and with what the Chairman said.
  if (target.staffUserId != null && (await listPrincipalUserIds()).has(target.staffUserId)) {
    if (!session.isSuper) return { error: "The Principal's leave is decided by the admin login." };
    const e = noteError(note, "the Chairman's decision");
    if (e) return { error: e };
  } else if (decision === "rejected") {
    const e = noteError(note, "the reason");
    if (e) return { error: e };
  } else if (note.length > 500) {
    return { error: "Keep the note to 500 characters." };
  }

  const [[actor], [inst], fallbackAy] = await Promise.all([
    db
      .select({ staffId: staff.staffId, name: staff.name })
      .from(staff)
      .where(eq(staff.userId, session.userId))
      .limit(1),
    db.select({ name: institution.name }).from(institution).limit(1),
    row.ayId ? Promise.resolve(null) : academicYearOn(row.fromDate),
  ]);
  const actorStaffId = actor?.staffId ?? null;
  const decisionNote = note || null;
  const days = Number(row.days);
  const ayId = row.ayId ?? fallbackAy?.ayId ?? null;
  const nextStatus =
    decision === "rejected"
      ? ("rejected" as const)
      : staffLeaveApprovedStatus({
          status: row.status,
          requiresPrincipal: row.requiresPrincipal === 1,
          actorIsFinal,
        });
  const statusLabel = { rejected: "Rejected", approved: "Approved", hod_approved: "Sent to the Principal" }[nextStatus];
  let outboxId: number | null = null;

  try {
    await withTransaction(async (tx) => {
      // Lock the leave and re-check: two approvers must not both decide it.
      await lockLeaveAtStatus(tx, row.leaveId, row.status);
      const now = nowMysqlUtc();
      if (nextStatus === "approved" && ayId) {
        const short = await takeDays(tx, {
          staffId: row.staffId,
          designationId: target.designationId,
          leaveTypeId: row.leaveTypeId,
          ayId,
          days,
          actorUserId: session.userId,
        });
        if (short) throw new LeaveChangedError(short);
      }
      await tx
        .update(staffLeave)
        .set(
          nextStatus === "hod_approved"
            ? { status: nextStatus, hodApprovedBy: actorStaffId, hodDecidedOn: now, decisionNote }
            : { status: nextStatus, approvedBy: actorStaffId, decidedOn: now, decisionNote },
        )
        .where(eq(staffLeave.leaveId, row.leaveId));

      if (target.staffEmail) {
        outboxId = await queueMessageIfActive(
          {
            channel: "email",
            toAddress: target.staffEmail,
            templateCode: "staff_leave_status",
            variables: {
              institution_name: inst?.name ?? "Nursing College",
              staff_name: target.staffName,
              leave_type: target.leaveTypeName,
              from_date: formatIndiaDate(row.fromDate),
              to_date: formatIndiaDate(row.toDate),
              days: String(days),
              status_label: statusLabel,
              decision_note: decisionNote ?? "—",
              reviewed_by: actor?.name ?? session.username,
            },
            relatedEntity: "staff_leave",
            relatedId: row.leaveId,
          },
          tx,
        );
      }
      if (nextStatus !== "hod_approved") {
        await sendUpdate(
          [target.staffUserId],
          {
            kind: `leave.${nextStatus}`,
            title: `${target.leaveTypeName}, ${datesText(row)}: ${nextStatus}`,
            body: decisionNote,
            link: MY_LEAVE,
          },
          tx,
        );
      }
      await recordAudit(
        {
          userId: session.userId,
          action: `staff_leave.${nextStatus}`,
          entityName: "staff_leave",
          entityId: row.leaveId,
          oldValue: { status: row.status },
          newValue: { status: nextStatus, approvedBy: actorStaffId, decisionNote, days },
        },
        tx,
      );
    });
  } catch (e) {
    if (e instanceof LeaveChangedError) return { error: e.message };
    throw e;
  }

  await dispatchOutboxIds([outboxId]);

  let covers = 0;
  let released = 0;
  if (nextStatus === "approved") {
    const res = await syncOpenSubstitutionsForStaffLeave({
      staffId: row.staffId,
      fromDate: row.fromDate,
      toDate: row.toDate,
      leaveId: row.leaveId,
      actorUserId: session.userId,
    });
    covers = res.createdOrUpdated;
    released = await releaseCoversOf({
      staffId: row.staffId,
      from: row.fromDate,
      to: row.toDate,
      half: { halfDay: row.halfDay === 1, halfDaySlot: row.halfDaySlot },
      userId: session.userId,
    });
    for (const p of ["/academics/substitutions", "/academics/my-classes", "/academics/student-timetable"]) {
      revalidatePath(p);
    }
  }

  revalidateLeavePaths(row.staffId);
  done(
    formData,
    LEAVE,
    [
      nextStatus === "hod_approved"
        ? `${target.staffName}'s leave sent to the Principal.`
        : `${target.staffName}'s leave ${nextStatus}.`,
      covers > 0 ? `${covers} ${covers === 1 ? "class needs" : "classes need"} a substitute.` : "",
      released > 0 ? `${released} ${released === 1 ? "class they had agreed to take needs" : "classes they had agreed to take need"} someone else.` : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
}

export async function cancelStaffLeave(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAnyPermission([
    "staff.leave.add",
    "staff.leave.approve",
    LEAVE_APPROVE_DEPARTMENT,
    "staff.leave.approve_principal",
    "staff.self.view",
  ]);
  const note = text(formData, "decisionNote");
  const target = await loadLeave(Number(formData.get("id")));
  if (!target) return { error: "Leave request not found." };
  const row = target.leave;

  const isOwner = target.staffUserId === session.userId;
  if (isOwner && !session.isSuper) {
    const e = ownLeaveCancelError({ status: row.status, fromDate: row.fromDate, today: todayKolkataIso() });
    if (e) {
      return {
        error:
          row.status === "approved" && hasPermission(session, "staff.leave.approve_principal")
            ? "This leave has already started. The admin login can cancel it."
            : e,
      };
    }
  } else {
    const scope = await getDepartmentScope(session, { any: "staff.leave.approve", own: LEAVE_APPROVE_DEPARTMENT });
    if (!hasPermission(session, "staff.leave.approve_principal") && !deptInScope(scope, target.deptId)) {
      if (hasPermission(session, LEAVE_APPROVE_DEPARTMENT)) return { error: NOT_YOUR_DEPARTMENT };
      redirect("/403");
    }
    if (row.status === "rejected" || row.status === "cancelled") {
      return { error: `This leave is already ${row.status}.` };
    }
    const e = noteError(note, "the reason");
    if (e) return { error: e };
  }

  const [[inst], fallbackAy] = await Promise.all([
    db.select({ name: institution.name }).from(institution).limit(1),
    row.ayId ? Promise.resolve(null) : academicYearOn(row.fromDate),
  ]);
  const decisionNote = note || "Cancelled";
  const days = Number(row.days);
  const ayId = row.ayId ?? fallbackAy?.ayId ?? null;
  const wasApproved = row.status === "approved";
  let outboxId: number | null = null;
  let covers: Awaited<ReturnType<typeof cancelCoversForLeave>> = [];

  try {
    await withTransaction(async (tx) => {
      await lockLeaveAtStatus(tx, row.leaveId, row.status);
      if (wasApproved && ayId) {
        await tx
          .update(leaveBalance)
          .set({ availedDays: sql`GREATEST(0, ${leaveBalance.availedDays} - ${days.toFixed(2)})` })
          .where(
            and(
              eq(leaveBalance.personType, "staff"),
              eq(leaveBalance.staffId, row.staffId),
              eq(leaveBalance.ayId, ayId),
              eq(leaveBalance.leaveTypeId, row.leaveTypeId),
            ),
          );
      }
      await tx
        .update(staffLeave)
        .set({ status: "cancelled", decidedOn: nowMysqlUtc(), decisionNote })
        .where(eq(staffLeave.leaveId, row.leaveId));

      // Untaken covers, and accepted ones from today on, go with the leave.
      covers = await cancelCoversForLeave(tx, row.leaveId, todayKolkataIso());

      if (!isOwner) {
        if (target.staffEmail) {
          outboxId = await queueMessageIfActive(
            {
              channel: "email",
              toAddress: target.staffEmail,
              templateCode: "staff_leave_status",
              variables: {
                institution_name: inst?.name ?? "Nursing College",
                staff_name: target.staffName,
                leave_type: target.leaveTypeName,
                from_date: formatIndiaDate(row.fromDate),
                to_date: formatIndiaDate(row.toDate),
                days: String(days),
                status_label: "Cancelled",
                decision_note: decisionNote,
                reviewed_by: session.username,
              },
              relatedEntity: "staff_leave",
              relatedId: row.leaveId,
            },
            tx,
          );
        }
        await sendUpdate(
          [target.staffUserId],
          {
            kind: "leave.cancelled",
            title: `${target.leaveTypeName}, ${datesText(row)}: cancelled`,
            body: decisionNote,
            link: MY_LEAVE,
          },
          tx,
        );
      }
      await recordAudit(
        {
          userId: session.userId,
          action: "staff_leave.cancelled",
          entityName: "staff_leave",
          entityId: row.leaveId,
          oldValue: { status: row.status },
          newValue: {
            status: "cancelled",
            restoredBalance: wasApproved ? days : 0,
            decisionNote,
            coversCancelled: covers.length,
          },
        },
        tx,
      );
    });
  } catch (e) {
    if (e instanceof LeaveChangedError) return { error: e.message };
    throw e;
  }

  await tellCoversCancelled(covers, `${target.staffName} takes it`);
  await tellClassesHeld(covers);
  // Back from leave, they may be at the hospital or on exam duty on some of those days.
  if (wasApproved) await followDuties(session.userId);
  await dispatchOutboxIds([outboxId]);
  revalidateLeavePaths(row.staffId);
  revalidatePath("/academics/substitutions");
  done(
    formData,
    isOwner ? MY_LEAVE : LEAVE,
    wasApproved ? `Leave cancelled: ${daysText(days)} back on the balance.` : "Leave cancelled.",
  );
}

/** My Leave's plain form: a refusal comes back as a banner. */
export async function cancelMyLeave(formData: FormData): Promise<void> {
  const res = await cancelStaffLeave(null, formData);
  if (res) done(formData, MY_LEAVE, res.error, "error");
}

// =============================================================================
// 3. RULES (days a year for each designation and leave type)
// =============================================================================

const num = (max: number, message: string) => z.coerce.number({ message }).min(0, message).max(max, message);

const ruleSchema = z.object({
  allowedDays: num(365, "Days a year: 0 to 365."),
  carryForwardDays: num(365, "Days carried over: 0 to 365."),
  maxConsecutiveDays: z.union([z.literal(""), num(365, "Most days at a time: 1 to 365, or empty.")]),
  minNoticeDays: num(365, "Days' notice: 0 to 365.").int("Days' notice: whole days."),
  requiresDocument: z.boolean(),
  halfDayAllowed: z.boolean(),
  allowExceed: z.boolean(),
});
type RuleInput = z.infer<typeof ruleSchema>;

/** Saves one rule (new, changed or switched back on) with its audit entry. */
async function putRule(
  tx: Tx,
  actorUserId: number,
  key: { ayId: number; designationId: number; leaveTypeId: number },
  d: RuleInput,
): Promise<void> {
  const payload = {
    ...key,
    programmeId: null,
    yearNo: null,
    allowedDays: d.allowedDays.toFixed(2),
    carryForwardDays: d.carryForwardDays.toFixed(2),
    // 0 would mean nobody can ever ask for it; empty means no limit.
    maxConsecutiveDays: d.maxConsecutiveDays ? d.maxConsecutiveDays.toFixed(2) : null,
    minNoticeDays: d.minNoticeDays,
    requiresDocument: d.requiresDocument ? 1 : 0,
    halfDayAllowed: d.halfDayAllowed ? 1 : 0,
    allowExceed: d.allowExceed ? 1 : 0,
    isActive: 1,
  };
  const found = await tx
    .select()
    .from(leaveEntitlement)
    .where(
      and(
        eq(leaveEntitlement.ayId, key.ayId),
        eq(leaveEntitlement.designationId, key.designationId),
        eq(leaveEntitlement.leaveTypeId, key.leaveTypeId),
      ),
    );
  const old = found.find((x) => x.isActive === 1) ?? found[0];
  if (old) {
    if (Object.entries(payload).every(([k, v]) => old[k as keyof typeof payload] === v)) return;
    await tx.update(leaveEntitlement).set(payload).where(eq(leaveEntitlement.id, old.id));
    await recordAudit(
      {
        userId: actorUserId,
        action: "leave_entitlement.update",
        entityName: "leave_entitlement",
        entityId: old.id,
        oldValue: old,
        newValue: payload,
      },
      tx,
    );
    return;
  }
  const [res] = await tx.insert(leaveEntitlement).values({ ...payload, createdBy: actorUserId });
  await recordAudit(
    {
      userId: actorUserId,
      action: "leave_entitlement.create",
      entityName: "leave_entitlement",
      entityId: Number(res.insertId),
      newValue: payload,
    },
    tx,
  );
}

/** A year whose leave can still change, or why not. */
async function openYear(ayId: number): Promise<{ ay: { ayId: number; label: string } } | { error: string }> {
  const [ay] = ayId ? await db.select().from(academicYear).where(eq(academicYear.ayId, ayId)).limit(1) : [];
  if (!ay) return { error: "Choose the academic year." };
  if (ay.endDate && ay.endDate < todayKolkataIso()) return { error: `${ay.label} is over: its leave can't change.` };
  return { ay };
}

function listActiveDesignationIds() {
  return db
    .select({ id: designation.designationId })
    .from(designation)
    .where(eq(designation.isActive, 1))
    .then((rows) => rows.map((r) => r.id));
}

const keptText = (kept: number) =>
  kept > 0 ? `${kept} ${kept === 1 ? "balance" : "balances"} set by hand left as set.` : "";

export async function saveStaffLeaveRule(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requireAnyPermission(["staff.leave_rule.add", "staff.leave_rule.edit"]);
  const parsed = ruleSchema.safeParse({
    allowedDays: text(formData, "allowedDays") || Number.NaN,
    carryForwardDays: text(formData, "carryForwardDays") || 0,
    maxConsecutiveDays: text(formData, "maxConsecutiveDays"),
    minNoticeDays: text(formData, "minNoticeDays") || 0,
    requiresDocument: text(formData, "requiresDocument") === "1",
    halfDayAllowed: text(formData, "halfDayAllowed") === "1",
    allowExceed: text(formData, "allowExceed") === "1",
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Please check the rule." };

  const designationId = Number(formData.get("designationId"));
  const leaveTypeId = Number(formData.get("leaveTypeId"));
  const year = await openYear(Number(formData.get("ayId")));
  if ("error" in year) return year;
  const [[type], activeIds] = await Promise.all([
    db.select().from(leaveType).where(eq(leaveType.leaveTypeId, leaveTypeId)).limit(1),
    listActiveDesignationIds(),
  ]);
  if (!type || type.appliesTo === "student") return { error: "Leave type not found." };
  if (!activeIds.includes(designationId)) return { error: "Designation not found." };

  const everyone = text(formData, "everyone") === "1";
  const ids = everyone ? activeIds : [designationId];
  const existing = await db
    .select({ designationId: leaveEntitlement.designationId })
    .from(leaveEntitlement)
    .where(
      and(
        eq(leaveEntitlement.ayId, year.ay.ayId),
        eq(leaveEntitlement.leaveTypeId, leaveTypeId),
        inArray(leaveEntitlement.designationId, ids),
      ),
    );
  const have = new Set(existing.map((x) => x.designationId));
  if (
    (ids.some((id) => have.has(id)) && !hasPermission(session, "staff.leave_rule.edit")) ||
    (ids.some((id) => !have.has(id)) && !hasPermission(session, "staff.leave_rule.add"))
  ) {
    redirect("/403");
  }

  const res = await withTransaction(async (tx) => {
    for (const id of ids) {
      await putRule(tx, session.userId, { ayId: year.ay.ayId, designationId: id, leaveTypeId }, parsed.data);
    }
    return ensureStaffLeaveBalancesForAcademicYear({ ayId: year.ay.ayId, actorUserId: session.userId }, tx);
  });

  revalidateLeavePaths();
  done(
    formData,
    RULES,
    [`${type.name} saved${everyone ? " for every designation" : ""}.`, keptText(res.kept)].filter(Boolean).join(" "),
  );
}

export async function switchStaffLeaveRule(formData: FormData): Promise<void> {
  const session = await requirePermission("staff.leave_rule.deactivate");
  const id = Number(formData.get("id"));
  const [rule] = id ? await db.select().from(leaveEntitlement).where(eq(leaveEntitlement.id, id)).limit(1) : [];
  if (!rule || rule.designationId == null) done(formData, RULES, "Leave rule not found.", "error");
  const year = await openYear(rule.ayId);
  if ("error" in year) done(formData, RULES, year.error, "error");
  if (rule.isActive === 1) {
    await withTransaction(async (tx) => {
      await tx.update(leaveEntitlement).set({ isActive: 0 }).where(eq(leaveEntitlement.id, id));
      await recordAudit(
        {
          userId: session.userId,
          action: "leave_entitlement.deactivate",
          entityName: "leave_entitlement",
          entityId: id,
          oldValue: { isActive: true },
          newValue: { isActive: false },
        },
        tx,
      );
    });
  }
  revalidateLeavePaths();
  done(formData, RULES, "Leave rule switched off.");
}

// =============================================================================
// 4. BALANCES
// =============================================================================

export async function refreshStaffLeaveBalances(formData: FormData): Promise<void> {
  const session = await requirePermission("staff.leave.balance.manage");
  const year = await openYear(Number(formData.get("ayId")));
  if ("error" in year) done(formData, RULES, year.error, "error");
  const res = await ensureStaffLeaveBalancesForAcademicYear({ ayId: year.ay.ayId, actorUserId: session.userId });
  revalidateLeavePaths();
  done(
    formData,
    RULES,
    res.balancesUpserted === 0
      ? `No leave rules for ${year.ay.label} yet.`
      : [
          res.created + res.updated > 0
            ? `Balances set for ${year.ay.label}: ${res.created} new, ${res.updated} changed.`
            : "Balances already match the rules.",
          keptText(res.kept),
        ]
          .filter(Boolean)
          .join(" "),
    res.balancesUpserted === 0 ? "error" : "notice",
  );
}

/** Sets one person's days by hand, e.g. a compensatory day off for working on a holiday. */
export async function changeStaffLeaveDays(_prev: FormState, formData: FormData): Promise<FormState> {
  const session = await requirePermission("staff.leave.balance.manage");
  const staffId = Number(formData.get("staffId"));
  const [person] = staffId ? await db.select().from(staff).where(eq(staff.staffId, staffId)).limit(1) : [];
  if (!person) return { error: "Staff member not found." };
  if (person.userId === session.userId && !session.isSuper) {
    return { error: "You can't change your own days. The admin login can." };
  }
  const year = await openYear(Number(formData.get("ayId")));
  if ("error" in year) return year;

  const wanted = new Map<number, number>();
  for (const [key, value] of formData.entries()) {
    const m = /^days_(\d+)$/.exec(key);
    if (!m || typeof value !== "string") continue;
    const n = value.trim() === "" ? Number.NaN : Number(value);
    if (!Number.isFinite(n) || n < 0 || n > 365 || n * 2 !== Math.round(n * 2)) {
      return { error: "Days are 0 to 365, in whole or half days." };
    }
    // Untouched in the window: leave it, even if it changed meanwhile.
    if (text(formData, `was_${m[1]}`) === String(n)) continue;
    wanted.set(Number(m[1]), n);
  }
  const reason = text(formData, "reason");

  const res = await withTransaction(async (tx): Promise<{ error: string } | { changed: number }> => {
    await ensureStaffLeaveBalancesForAcademicYear(
      { ayId: year.ay.ayId, staffId, actorUserId: session.userId, onlyMissing: true },
      tx,
    );
    const rows = await tx
      .select({
        id: leaveBalance.id,
        leaveTypeId: leaveBalance.leaveTypeId,
        allowedDays: leaveBalance.allowedDays,
        name: leaveType.name,
      })
      .from(leaveBalance)
      .innerJoin(leaveType, eq(leaveBalance.leaveTypeId, leaveType.leaveTypeId))
      .where(
        and(
          eq(leaveBalance.personType, "staff"),
          eq(leaveBalance.staffId, staffId),
          eq(leaveBalance.ayId, year.ay.ayId),
        ),
      )
      .for("update");
    const changes = rows.filter((b) => wanted.has(b.leaveTypeId) && wanted.get(b.leaveTypeId) !== Number(b.allowedDays));
    if (changes.length === 0) return { changed: 0 };
    const e = noteError(reason, "the reason");
    if (e) return { error: e };
    for (const b of changes) {
      const allowedDays = wanted.get(b.leaveTypeId)!;
      await tx.update(leaveBalance).set({ allowedDays: allowedDays.toFixed(2) }).where(eq(leaveBalance.id, b.id));
      await recordAudit(
        {
          userId: session.userId,
          // This action marks the balance as set by hand (see ensureStaffLeaveBalancesForAcademicYear).
          action: "leave_balance.adjust",
          entityName: "leave_balance",
          entityId: b.id,
          oldValue: { allowedDays: Number(b.allowedDays) },
          newValue: { allowedDays, staffId, leaveType: b.name, year: year.ay.label, reason },
        },
        tx,
      );
    }
    return { changed: changes.length };
  });
  if ("error" in res) return res;

  revalidateLeavePaths(staffId);
  done(formData, `${RULES}?tab=balances`, res.changed > 0 ? `${person.name}'s days changed.` : "Nothing changed.");
}

// =============================================================================
// 5. LEAVE TYPES
// =============================================================================

const typeNameSchema = z.string().min(2, "Write the name of the leave.").max(100, "Keep the name to 100 characters.");

async function saveSkipsHolidays(leaveTypeId: number, skips: boolean, actorUserId: number): Promise<boolean> {
  const now = await getTypesSkippingHolidays();
  if (now.has(leaveTypeId) === skips) return false;
  if (skips) now.add(leaveTypeId);
  else now.delete(leaveTypeId);
  await setSetting({
    key: SKIP_HOLIDAYS_SETTING,
    value: [...now].sort((x, y) => x - y),
    description: "Leave types whose days don't count Sundays and holidays (leave_type_id list).",
    module: "staff",
    actorUserId,
  });
  return true;
}

/** Adds a leave type with a rule for every designation, or renames one. */
export async function saveStaffLeaveType(_prev: FormState, formData: FormData): Promise<FormState> {
  const id = Number(formData.get("id")) || 0;
  const session = await requirePermission(id ? "staff.leave_rule.edit" : "staff.leave_rule.add");
  const name = typeNameSchema.safeParse(text(formData, "name").replace(/\s+/g, " "));
  if (!name.success) return { error: name.error.issues[0].message };
  const skips = text(formData, "skipHolidays") === "1";

  if (id) {
    const [old] = await db.select().from(leaveType).where(eq(leaveType.leaveTypeId, id)).limit(1);
    if (!old || old.appliesTo === "student") return { error: "Leave type not found." };
    const renamed = old.name !== name.data;
    if (renamed) {
      // Casual Leave skips Sundays by its name until someone chooses: keep today's answer.
      try {
        await withTransaction(async (tx) => {
          await tx.update(leaveType).set({ name: name.data }).where(eq(leaveType.leaveTypeId, id));
          await recordAudit(
            {
              userId: session.userId,
              action: "leave_type.update",
              entityName: "leave_type",
              entityId: id,
              oldValue: { name: old.name },
              newValue: { name: name.data },
            },
            tx,
          );
        });
      } catch (e) {
        if (isDuplicate(e)) return { error: "Another leave type already has that name." };
        throw e;
      }
    }
    const changed = await saveSkipsHolidays(id, skips, session.userId);
    revalidateLeavePaths();
    done(formData, `${RULES}?tab=types`, renamed || changed ? `${name.data} saved.` : "Nothing changed.");
  }

  const noLimit = text(formData, "noLimit") === "1";
  const days = noLimit ? 0 : Number(text(formData, "days") || Number.NaN);
  if (!Number.isFinite(days) || days < 0 || days > 365) return { error: "Days a year: 0 to 365." };
  const year = await openYear(Number(formData.get("ayId")));
  if ("error" in year) return year;
  const [designationIds, applies] = await Promise.all([listActiveDesignationIds(), getMaster("leave_applies_to")]);

  let newId = 0;
  try {
    await withTransaction(async (tx) => {
      const [res] = await tx.insert(leaveType).values({
        name: name.data,
        daysPerYear: Math.round(days),
        appliesTo: "staff",
        appliesToId: applies.find((x) => x.code === "staff")?.valueId ?? null,
        isActive: 1,
        createdBy: session.userId,
      });
      newId = Number(res.insertId);
      await recordAudit(
        {
          userId: session.userId,
          action: "leave_type.create",
          entityName: "leave_type",
          entityId: newId,
          newValue: { name: name.data, days, noLimit, appliesTo: "staff" },
        },
        tx,
      );
      for (const designationId of designationIds) {
        await putRule(
          tx,
          session.userId,
          { ayId: year.ay.ayId, designationId, leaveTypeId: newId },
          {
            allowedDays: days,
            carryForwardDays: 0,
            maxConsecutiveDays: "",
            minNoticeDays: 0,
            requiresDocument: false,
            halfDayAllowed: true,
            allowExceed: noLimit,
          },
        );
      }
      await ensureStaffLeaveBalancesForAcademicYear({ ayId: year.ay.ayId, actorUserId: session.userId }, tx);
    });
  } catch (e) {
    if (isDuplicate(e)) return { error: "There is already a leave type with that name." };
    throw e;
  }
  await saveSkipsHolidays(newId, skips, session.userId);
  revalidateLeavePaths();
  done(
    formData,
    RULES,
    `${name.data} added for every designation${isNoLimitRule({ allowedDays: days, allowExceed: noLimit }) ? ", with no limit" : ` with ${daysText(days)}`}.`,
  );
}

export async function switchStaffLeaveType(formData: FormData): Promise<void> {
  const session = await requirePermission("staff.leave_rule.deactivate");
  const id = Number(formData.get("id"));
  const isActive = text(formData, "nextActive") === "1" ? 1 : 0;
  const [old] = id ? await db.select().from(leaveType).where(eq(leaveType.leaveTypeId, id)).limit(1) : [];
  if (!old || old.appliesTo === "student") done(formData, `${RULES}?tab=types`, "Leave type not found.", "error");
  if (old.isActive !== isActive) {
    await withTransaction(async (tx) => {
      await tx.update(leaveType).set({ isActive }).where(eq(leaveType.leaveTypeId, id));
      await recordAudit(
        {
          userId: session.userId,
          action: isActive ? "leave_type.activate" : "leave_type.deactivate",
          entityName: "leave_type",
          entityId: id,
          oldValue: { isActive: old.isActive === 1 },
          newValue: { isActive: isActive === 1 },
        },
        tx,
      );
    });
  }
  revalidateLeavePaths();
  revalidatePath("/students/leave-rules");
  done(formData, `${RULES}?tab=types`, `${old.name} switched ${isActive ? "on" : "off"}.`);
}
