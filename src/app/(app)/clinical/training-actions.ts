"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireAnyPermission, requireAuth, type SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  batchDeptId,
  CLINICAL_ATTENDANCE_DEPARTMENT,
  coversDepartment,
  deptInScope,
  getDepartmentScope,
  LOGBOOK_DEPARTMENT,
} from "@/lib/department-scope";
import {
  ClinicalError,
  addLogEntry,
  addStudentsToRotation,
  cancelRotation,
  completePosting,
  completeReadyPostings,
  createRotation,
  getLogSupervisor,
  getPostingSupervisor,
  getRotation,
  getShiftOptions,
  getStaffIdForUser,
  getStudentIdForUser,
  listBatchOptions,
  reopenPosting,
  rescheduleRotation,
  reviewLogEntry,
  saveDutyAttendance,
  updateRotation,
  withdrawLogEntry,
  withdrawPosting,
} from "@/lib/clinical";
import {
  canActOnRotation,
  canPlanForBatch,
  POSTING_DEPARTMENT,
  POSTING_MANAGE,
  emailNoticeText,
  defaultRotationHours,
} from "@/lib/clinical-training-rules";
import { followDutiesText } from "@/lib/class-cover";
import type { QueuedEmails } from "@/lib/clinical-notify";
import { dispatchOutboxIds } from "@/lib/messaging/outbox";

function redirectWith(path: string, kind: "error" | "notice", message: string): never {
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

function back(formData: FormData, fallback: string): string {
  const raw = formData.get("returnTo");
  if (typeof raw === "string" && raw.startsWith("/") && !raw.startsWith("//")) return raw;
  return fallback;
}

/** Runs a clinical write; a rule failure becomes a message, anything else is rethrown. */
async function attempt<T>(fn: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await fn() };
  } catch (e) {
    if (e instanceof ClinicalError) return { error: e.message };
    throw e;
  }
}

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

const optionalId = z
  .union([z.literal(""), z.coerce.number().int().positive()])
  .optional()
  .transform((v) => (typeof v === "number" ? v : null));

function revalidateRotation(rotationId?: number | null) {
  revalidatePath("/clinical");
  revalidatePath("/clinical/rotations");
  revalidatePath("/clinical/attendance");
  if (rotationId) revalidatePath(`/clinical/rotations/${rotationId}`);
}

/** Classes and substitute requests follow a changed rotation; returns what the planner should know. */
async function classesFollow(userId: number): Promise<string> {
  const said = await followDutiesText(userId);
  for (const x of ["", "/substitutions", "/my-classes", "/student-timetable", "/timetable"]) revalidatePath(`/academics${x}`);
  revalidatePath("/attendance", "layout");
  return said;
}

/** Sends the emails a saved change queued; returns " Emailing …" for the message, or "". */
async function sendEmails({ outboxIds, notice }: QueuedEmails): Promise<string> {
  // A whole class is sent in the background; failures stay in the outbox for a retry.
  await dispatchOutboxIds(outboxIds, { background: outboxIds.length > 10 });
  const said = emailNoticeText(notice);
  return said ? ` ${said}` : "";
}

// ---- Who may plan ------------------------------------------------------------

const NOT_YOUR_BATCH = "You can plan rotations only for batches you coordinate.";
const NOT_YOUR_BATCH_OR_DEPARTMENT =
  "You can plan rotations only for batches you coordinate or that belong to departments you head.";
const NOT_YOUR_DEPARTMENT_ROTATION = "You can do this only for rotations of departments you head.";

type PlanTarget = { coordinatorStaffId: number | null; deptId: number | null };

/** The departments whose rotations the actor manages: every one, or those they head. */
function getPostingScope(session: SessionUser) {
  return getDepartmentScope(session, { any: POSTING_MANAGE, own: POSTING_DEPARTMENT });
}

/**
 * Staff who plan rotations: any batch (`.manage`), the batches of departments
 * they head (`.department`) or the batches they coordinate (`.coordinate`).
 */
async function requirePlanner() {
  const session = await requireAnyPermission(["clinical.posting.coordinate", POSTING_MANAGE, POSTING_DEPARTMENT]);
  const [staffId, scope] = await Promise.all([getStaffIdForUser(session.userId), getPostingScope(session)]);
  const canPlan = (target: PlanTarget) =>
    canPlanForBatch({
      hasAny: deptInScope(scope, target.deptId),
      hasOwn: hasPermission(session, "clinical.posting.coordinate"),
      staffId,
      coordinatorStaffId: target.coordinatorStaffId,
    });
  const notYours = hasPermission(session, POSTING_DEPARTMENT) ? NOT_YOUR_BATCH_OR_DEPARTMENT : NOT_YOUR_BATCH;
  return { session, canPlan, notYours };
}

/** The signed-in planner and a rotation they may change; anything else goes back with an error. */
async function requirePlannerFor(rotationId: number) {
  const { session, canPlan, notYours } = await requirePlanner();
  const rotation = Number.isInteger(rotationId) && rotationId > 0 ? await getRotation(rotationId) : null;
  if (!rotation) err("/clinical/rotations", "Rotation not found.");
  const deptId = await batchDeptId(rotation.batchId);
  if (!canPlan({ coordinatorStaffId: rotation.coordinatorStaffId, deptId })) {
    err(`/clinical/rotations/${rotationId}`, notYours);
  }
  return { session, rotation };
}

// ---- Rotations ---------------------------------------------------------------

const rotationSchema = z.object({
  areaId: z.coerce.number().int().positive("Choose a clinical area"),
  batchId: z.coerce.number().int().positive("Choose a batch"),
  sectionId: optionalId,
  ccId: optionalId,
  supervisorStaffId: optionalId,
  startDate: z.string().trim().min(1, "Start date is required"),
  endDate: z.string().trim().min(1, "End date is required"),
  shiftCode: text(50),
  hoursPerDay: z.coerce.number().positive("Hours per day must be more than 0").max(24),
  hoursRequired: z
    .union([z.literal(""), z.coerce.number().int("Required hours must be a whole number").min(0).max(5000)])
    .optional(),
  remarks: text(500),
  postWholeClass: z.string().optional(),
});

export async function createRotationAction(formData: FormData): Promise<void> {
  const { session, canPlan, notYours } = await requirePlanner();
  const batchId = String(formData.get("batchId") ?? "");
  const formPath = `/clinical/rotations/new${batchId ? `?batchId=${encodeURIComponent(batchId)}` : ""}`;

  const parsed = rotationSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) err(formPath, parsed.error.issues[0]?.message ?? "Check the form.");
  const d = parsed.data;
  const batch = (await listBatchOptions()).find((b) => b.batchId === d.batchId && !b.passedOut);
  if (!batch) err("/clinical/rotations/new", "Choose a batch that is still running.");
  if (!canPlan(batch)) err("/clinical/rotations/new", notYours);

  if (d.shiftCode) {
    const shifts = await getShiftOptions();
    if (!shifts.some((s) => s.code === d.shiftCode)) err(formPath, "Choose a valid shift.");
  }
  const hoursRequired =
    typeof d.hoursRequired === "number"
      ? d.hoursRequired
      : defaultRotationHours(d.startDate, d.endDate, d.hoursPerDay);

  const result = await attempt(() =>
    createRotation(
      {
        areaId: d.areaId,
        batchId: d.batchId,
        sectionId: d.sectionId,
        ccId: d.ccId,
        supervisorStaffId: d.supervisorStaffId,
        startDate: d.startDate,
        endDate: d.endDate,
        shiftCode: d.shiftCode,
        hoursPerDay: d.hoursPerDay,
        hoursRequired,
        remarks: d.remarks,
        postWholeClass: d.postWholeClass === "on",
      },
      session.userId,
    ),
  );
  if ("error" in result) err(formPath, result.error);

  const { rotationId, posted, skipped, warnings } = result.value;
  revalidateRotation(rotationId);
  const [emailed, classes] = [await sendEmails(result.value), await classesFollow(session.userId)];
  const msg =
    d.postWholeClass === "on"
      ? `Rotation created. ${posted} student${posted === 1 ? "" : "s"} posted${skipped.length ? `; ${skipped.length} skipped — ${skipped.slice(0, 3).join(" ")}` : "."}${classes}${emailed}${noteWarnings(warnings)}`
      : `Rotation created. Now post students to it.${classes}${emailed}`;
  ok(`/clinical/rotations/${rotationId}`, msg.slice(0, 600));
}

const rotationEditSchema = z.object({
  rotationId: z.coerce.number().int().positive(),
  supervisorStaffId: optionalId,
  shiftCode: text(50),
  hoursPerDay: z.coerce.number().positive("Hours per day must be more than 0").max(24),
  hoursRequired: z.coerce.number().int("Required hours must be a whole number").min(0).max(5000),
  remarks: text(500),
});

export async function updateRotationAction(formData: FormData): Promise<void> {
  const { session } = await requirePlannerFor(Number(formData.get("rotationId")));
  const parsed = rotationEditSchema.safeParse(Object.fromEntries(formData));
  const path = back(formData, "/clinical/rotations");
  if (!parsed.success) err(path, parsed.error.issues[0]?.message ?? "Check the form.");
  const d = parsed.data;
  if (d.shiftCode) {
    const shifts = await getShiftOptions(true);
    if (!shifts.some((s) => s.code === d.shiftCode)) err(path, "Choose a valid shift.");
  }
  const result = await attempt(() =>
    updateRotation(
      d.rotationId,
      {
        supervisorStaffId: d.supervisorStaffId,
        shiftCode: d.shiftCode,
        hoursPerDay: d.hoursPerDay,
        hoursRequired: d.hoursRequired,
        remarks: d.remarks,
      },
      session.userId,
    ),
  );
  if ("error" in result) err(path, result.error);
  revalidateRotation(d.rotationId);
  ok(path, `Rotation updated.${await classesFollow(session.userId)}${await sendEmails(result.value)}`.slice(0, 600));
}

export async function rescheduleRotationAction(formData: FormData): Promise<void> {
  const rotationId = Number(formData.get("rotationId"));
  const { session } = await requirePlannerFor(rotationId);
  const path = `/clinical/rotations/${rotationId}`;
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 200);
  if (reason.length < 3) err(path, "Give a reason for changing the dates.");
  const healthOverride = formData.get("healthOverride") === "on";
  if (healthOverride && !hasPermission(session, "clinical.health.override")) {
    err(path, "You may not move students past their health clearance.");
  }
  const result = await attempt(() =>
    rescheduleRotation({
      rotationId,
      startDate: String(formData.get("startDate") ?? "").trim(),
      endDate: String(formData.get("endDate") ?? "").trim(),
      recalculateHours: formData.get("recalculateHours") === "on",
      healthOverride,
      reason,
      userId: session.userId,
    }),
  );
  if ("error" in result) err(path, result.error);
  revalidateRotation(rotationId);
  revalidatePath("/clinical/my");
  revalidatePath("/clinical/health");
  const { moved, keptSignedOff, hoursRequired, warnings } = result.value;
  const emailed = await sendEmails(result.value);
  ok(
    path,
    `Dates changed for ${moved} student${moved === 1 ? "" : "s"}; ${hoursRequired} h required.${keptSignedOff ? ` ${keptSignedOff} signed-off posting${keptSignedOff === 1 ? " keeps its" : "s keep their"} own dates.` : ""}${await classesFollow(session.userId)}${emailed}${noteWarnings(warnings)}`.slice(0, 600),
  );
}

export async function cancelRotationAction(formData: FormData): Promise<void> {
  const rotationId = Number(formData.get("rotationId"));
  const { session } = await requirePlannerFor(rotationId);
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 200);
  const path = back(formData, `/clinical/rotations/${rotationId}`);
  if (reason.length < 3) err(path, "Give a reason for cancelling the rotation.");
  const result = await attempt(() => cancelRotation(rotationId, reason, session.userId));
  if ("error" in result) err(path, result.error);
  revalidateRotation(rotationId);
  const emailed = await sendEmails(result.value);
  ok(path, `Rotation cancelled. Duty attendance and log entries already recorded are kept.${await classesFollow(session.userId)}${emailed}`.slice(0, 600));
}

// ---- Postings ----------------------------------------------------------------

export async function addStudentsAction(formData: FormData): Promise<void> {
  const rotationId = Number(formData.get("rotationId"));
  const { session } = await requirePlannerFor(rotationId);
  const path = `/clinical/rotations/${rotationId}`;
  const ids = formData
    .getAll("enrollmentId")
    .map((v) => Number(v))
    .filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) err(path, "Tick at least one student to post.");
  const overrideReason = String(formData.get("healthOverrideReason") ?? "").trim().slice(0, 255);
  if (overrideReason) {
    if (!hasPermission(session, "clinical.health.override")) {
      err(path, "You may not post students before their health clearance is complete.");
    }
    if (overrideReason.length < 5) err(path, "Give a reason (at least 5 characters) for posting without full health clearance.");
  }
  const result = await attempt(() =>
    addStudentsToRotation(rotationId, ids, session.userId, { healthOverride: overrideReason || null }),
  );
  if ("error" in result) err(path, result.error);
  revalidateRotation(rotationId);
  revalidatePath("/clinical/health");
  const n = result.value.posted;
  const emailed = await sendEmails(result.value);
  ok(path, `${n} student${n === 1 ? "" : "s"} posted.${await classesFollow(session.userId)}${emailed}${noteWarnings(result.value.warnings)}`.slice(0, 600));
}

/** " Note: …" with the first few posting warnings (health clearance), or "" when there are none. */
function noteWarnings(warnings: readonly string[]): string {
  if (warnings.length === 0) return "";
  const more = warnings.length > 3 ? ` (+${warnings.length - 3} more)` : "";
  return ` Note: ${warnings.slice(0, 3).join(" ")}${more}`;
}

export async function withdrawPostingAction(formData: FormData): Promise<void> {
  const { session, canPlan, notYours } = await requirePlanner();
  const postingId = Number(formData.get("postingId"));
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 200) || null;
  const path = back(formData, "/clinical/rotations");
  const target = Number.isInteger(postingId) && postingId > 0 ? await getPostingSupervisor(postingId) : null;
  if (!target) err(path, "Posting not found.");
  if (!canPlan(target)) err(path, notYours);
  const result = await attempt(() => withdrawPosting(postingId, reason, session.userId));
  if ("error" in result) err(path, result.error);
  revalidateRotation(result.value.rotationId);
  const emailed = await sendEmails(result.value);
  ok(path, `Student withdrawn from the rotation. Hours already recorded still count.${await classesFollow(session.userId)}${emailed}`.slice(0, 600));
}

// ---- Posting completion ------------------------------------------------------

const COMPLETE_PERMS = ["clinical.posting.complete", POSTING_MANAGE, POSTING_DEPARTMENT];

export async function completePostingAction(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(COMPLETE_PERMS);
  const postingId = Number(formData.get("postingId"));
  const path = back(formData, "/clinical/rotations");
  if (!Number.isInteger(postingId) || postingId <= 0) err(path, "Posting not found.");
  const target = await getPostingSupervisor(postingId);
  if (!target) err(path, "Posting not found.");
  const canManage = deptInScope(await getPostingScope(session), target.deptId);
  const staffId = await getStaffIdForUser(session.userId);
  if (
    !canActOnRotation({
      hasAny: canManage,
      hasOwn: hasPermission(session, "clinical.posting.complete"),
      staffId,
      supervisorStaffId: target.supervisorStaffId,
    })
  ) {
    err(path, "You can complete postings only on rotations you supervise.");
  }

  const rawOverride = formData.get("override");
  let override: string | null = null;
  if (rawOverride !== null) {
    if (!canManage) err(path, "Only staff who manage clinical postings can complete a posting that is short.");
    override = String(rawOverride).trim().slice(0, 300);
    if (override.length < 5) err(path, "Give a reason (at least 5 characters) for completing a posting that is short.");
  }

  const result = await attempt(() => completePosting({ postingId, userId: session.userId, override }));
  if ("error" in result) err(path, result.error);
  revalidateRotation(result.value);
  revalidatePath("/clinical/my");
  ok(path, override ? "Posting completed with an override. The reason is in the audit log." : "Posting completed.");
}

export async function completeReadyPostingsAction(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(COMPLETE_PERMS);
  const rotationId = Number(formData.get("rotationId"));
  const path = `/clinical/rotations/${rotationId}`;
  const rotation = Number.isInteger(rotationId) && rotationId > 0 ? await getRotation(rotationId) : null;
  if (!rotation) err("/clinical/rotations", "Rotation not found.");
  const staffId = await getStaffIdForUser(session.userId);
  const canManage = deptInScope(await getPostingScope(session), await batchDeptId(rotation.batchId));
  if (
    !canActOnRotation({
      hasAny: canManage,
      hasOwn: hasPermission(session, "clinical.posting.complete"),
      staffId,
      supervisorStaffId: rotation.supervisorStaffId,
    })
  ) {
    err(path, "You can complete postings only on rotations you supervise.");
  }
  const result = await attempt(() => completeReadyPostings(rotationId, session.userId));
  if ("error" in result) err(path, result.error);
  revalidateRotation(rotationId);
  revalidatePath("/clinical/my");
  const { completed, notReady } = result.value;
  if (completed === 0) err(path, "No posting is ready to complete yet.");
  ok(
    path,
    `${completed} posting${completed === 1 ? "" : "s"} completed.${notReady ? ` ${notReady} not ready yet.` : ""}`,
  );
}

export async function reopenPostingAction(formData: FormData): Promise<void> {
  const session = await requireAnyPermission([POSTING_MANAGE, POSTING_DEPARTMENT]);
  const postingId = Number(formData.get("postingId"));
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 300);
  const path = back(formData, "/clinical/rotations");
  if (!Number.isInteger(postingId) || postingId <= 0) err(path, "Posting not found.");
  const target = await getPostingSupervisor(postingId);
  if (!target) err(path, "Posting not found.");
  if (!deptInScope(await getPostingScope(session), target.deptId)) err(path, NOT_YOUR_DEPARTMENT_ROTATION);
  if (reason.length < 5) err(path, "Give a reason (at least 5 characters) for reopening the posting.");
  const result = await attempt(() => reopenPosting({ postingId, reason, userId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateRotation(result.value);
  revalidatePath("/clinical/my");
  ok(path, "Posting reopened. Correct its attendance or log book, then complete it again.");
}

// ---- Duty attendance ---------------------------------------------------------

export async function saveDutyAttendanceAction(formData: FormData): Promise<void> {
  const session = await requireAnyPermission([
    "clinical.attendance.mark",
    "clinical.attendance.manage",
    CLINICAL_ATTENDANCE_DEPARTMENT,
  ]);
  const rotationId = Number(formData.get("rotationId"));
  const dateIso = String(formData.get("dutyDate") ?? "");
  const path = `/clinical/rotations/${rotationId}/attendance?date=${encodeURIComponent(dateIso)}`;

  const rotation = await getRotation(rotationId);
  if (!rotation) err("/clinical/attendance", "Rotation not found.");
  const staffId = await getStaffIdForUser(session.userId);
  if (
    !canActOnRotation({
      hasAny: await coversDepartment(
        session,
        { any: "clinical.attendance.manage", own: CLINICAL_ATTENDANCE_DEPARTMENT },
        await batchDeptId(rotation.batchId),
      ),
      hasOwn: hasPermission(session, "clinical.attendance.mark"),
      staffId,
      supervisorStaffId: rotation.supervisorStaffId,
    })
  ) {
    err("/clinical/attendance", "You can mark attendance only for rotations you supervise or of departments you head.");
  }

  const entries: Array<{ postingId: number; status: string; hours: number | null; remarks: string | null }> = [];
  for (const raw of formData.getAll("postingId")) {
    const postingId = Number(raw);
    if (!Number.isInteger(postingId) || postingId <= 0) continue;
    const status = String(formData.get(`status_${postingId}`) ?? "").trim();
    if (!status) continue;
    const hoursRaw = String(formData.get(`hours_${postingId}`) ?? "").trim();
    const hours = hoursRaw === "" ? null : Number(hoursRaw);
    if (hours != null && (!Number.isFinite(hours) || hours < 0 || hours > 24)) {
      err(path, "Hours must be between 0 and 24.");
    }
    const remarks = String(formData.get(`remarks_${postingId}`) ?? "").trim().slice(0, 255) || null;
    entries.push({ postingId, status, hours, remarks });
  }
  if (entries.length === 0) err(path, "Choose a status for at least one student.");

  const result = await attempt(() =>
    saveDutyAttendance({
      rotationId,
      dateIso,
      entries,
      markedByStaffId: staffId,
      userId: session.userId,
    }),
  );
  if ("error" in result) err(path, result.error);
  revalidateRotation(rotationId);
  revalidatePath("/clinical/my");
  revalidatePath("/hours", "layout");
  ok(path, `Attendance saved for ${result.value} student${result.value === 1 ? "" : "s"}.`);
}

// ---- Procedure log book (student) ---------------------------------------------

const logSchema = z.object({
  postingId: z.coerce.number().int().positive("Choose the posting"),
  procedureId: z.coerce.number().int().positive("Choose the procedure"),
  performedOn: z.string().trim().min(1, "Choose the date"),
  performanceLevel: z.string().trim().min(1, "Choose how you took part"),
  patientRef: text(30),
  remarks: text(255),
});

async function requireStudent(path: string) {
  const session = await requireAuth();
  const studentId = await getStudentIdForUser(session.userId);
  if (!studentId) err(path, "Only students keep a procedure log book.");
  return { session, studentId };
}

export async function addLogEntryAction(formData: FormData): Promise<void> {
  const path = "/clinical/my";
  const { session, studentId } = await requireStudent(path);
  const parsed = logSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) err(path, parsed.error.issues[0]?.message ?? "Check the form.");
  const result = await attempt(() =>
    addLogEntry({ ...parsed.data, studentId, userId: session.userId }),
  );
  if ("error" in result) err(path, result.error);
  revalidatePath(path);
  revalidatePath("/clinical/verify");
  ok(path, "Procedure logged. It counts once your instructor verifies it.");
}

export async function withdrawLogEntryAction(formData: FormData): Promise<void> {
  const path = "/clinical/my";
  const { session, studentId } = await requireStudent(path);
  const logId = Number(formData.get("logId"));
  const result = await attempt(() => withdrawLogEntry({ studentId, userId: session.userId, logId }));
  if ("error" in result) err(path, result.error);
  revalidatePath(path);
  revalidatePath("/clinical/verify");
  ok(path, "Entry withdrawn.");
}

// ---- Verification (staff) ----------------------------------------------------

export async function reviewLogEntryAction(formData: FormData): Promise<void> {
  const session = await requireAnyPermission(["clinical.logbook.verify", "clinical.logbook.manage", LOGBOOK_DEPARTMENT]);
  const path = back(formData, "/clinical/verify");
  const logId = Number(formData.get("logId"));
  const decision = String(formData.get("decision") ?? "");
  if (decision !== "verified" && decision !== "rejected") err(path, "Choose verify or reject.");
  const remark = String(formData.get("remark") ?? "").trim().slice(0, 255) || null;

  const target = await getLogSupervisor(logId);
  if (!target) err(path, "Entry not found.");
  const staffId = await getStaffIdForUser(session.userId);
  if (
    !canActOnRotation({
      hasAny: await coversDepartment(session, { any: "clinical.logbook.manage", own: LOGBOOK_DEPARTMENT }, target.deptId),
      hasOwn: hasPermission(session, "clinical.logbook.verify"),
      staffId,
      supervisorStaffId: target.supervisorStaffId,
    })
  ) {
    err(path, "You can verify entries only for students on rotations you supervise or of departments you head.");
  }

  const result = await attempt(() =>
    reviewLogEntry({ logId, decision, remark, reviewerStaffId: staffId, userId: session.userId }),
  );
  if ("error" in result) err(path, result.error);
  revalidatePath("/clinical/verify");
  revalidatePath("/clinical/my");
  revalidatePath("/dashboard");
  ok(path, decision === "verified" ? "Entry verified." : "Entry rejected.");
}
