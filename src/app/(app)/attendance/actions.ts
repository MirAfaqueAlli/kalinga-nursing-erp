"use server";

import { and, eq, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction } from "@/db";
import type { Tx } from "@/db";
import {
  attendanceRecord,
  attendanceSession,
  course,
  courseOffering,
  curriculumCourse,
  section,
  timetableSlot,
} from "@/db/schema";
import {
  ASK_TO_CHANGE,
  CORRECTION_OVER,
  createAttendanceSession,
  getRegisterStudents,
  recomputeAttendanceSummaryForOffering,
  registerVersion,
  removedClassSavedAt,
  saveAttendanceRecords,
  SaveRefused,
  sessionSavedAt,
} from "@/lib/attendance";
import { formatTimeShort } from "@/lib/academics";
import { leavesOn, listHospitalDuty } from "@/lib/attendance-away";
import {
  ATTENDANCE_REPORT,
  CLASSES_PATH,
  dayPath,
  longDate,
  REGISTER_PATH,
  registerProblem,
  studentPath,
  type RegisterTarget,
} from "@/lib/attendance-day";
import { countText, markOf, settleMark, type Mark, type MarkCount } from "@/lib/attendance-day-rules";
import { changeOneMark } from "@/lib/attendance-records";
import { isCorrectionOver } from "@/lib/attendance-rules";
import { lockScansFor, markScansApplied, SheetError } from "@/lib/attendance-sheets";
import { recordAudit } from "@/lib/audit";
import { writeTopic } from "@/lib/class-topics";
import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { recomputeStudentHoursFromSessions } from "@/lib/hours";
import { getStaffByUserId } from "@/lib/leave";
import { formatIndiaDate } from "@/lib/leave-rules";
import { sendLowWarnings } from "@/lib/low-attendance";
import { getMaster } from "@/lib/masters";
import { getSetting } from "@/lib/settings";
import { canEditLockedAttendance, canTakeAttendanceFor } from "@/lib/teaching-access";
import { findEnrollmentsOutsideRoster } from "@/lib/teaching-access-rules";

const NOT_YOUR_CLASS =
  "You can only take attendance for classes you teach or are covering as a substitute.";

type AttendanceTarget = {
  sessionId: number | null;
  offeringId: number;
  slotId: number | null;
  sectionId: number | null;
  sessionDate: string;
};

const sessionTargetCols = {
  sessionId: attendanceSession.sessionId,
  offeringId: attendanceSession.offeringId,
  slotId: attendanceSession.slotId,
  sectionId: attendanceSession.sectionId,
  sessionDate: attendanceSession.sessionDate,
};

async function loadSessionTarget(sessionId: number): Promise<AttendanceTarget | null> {
  const rows = await db
    .select(sessionTargetCols)
    .from(attendanceSession)
    .where(and(eq(attendanceSession.sessionId, sessionId), eq(attendanceSession.isActive, 1)))
    .limit(1);
  return rows[0] ?? null;
}

/**
 * The class a submission really writes to, read from the database: an existing
 * register, the register createAttendanceSession would reuse for a slot and
 * date, or a new one. Never trusts the offering the client sent when a session
 * or slot says otherwise.
 */
async function resolveAttendanceTarget(input: {
  sessionId?: number | null;
  slotId?: number | null;
  offeringId: number;
  sectionId?: number | null;
  sessionDate: string;
}): Promise<{ ok: true; target: AttendanceTarget } | { ok: false; error: string }> {
  if (input.sessionId != null) {
    const found = await loadSessionTarget(input.sessionId);
    if (!found) return { ok: false, error: "Attendance session not found." };
    return { ok: true, target: found };
  }

  if (input.slotId != null) {
    const slotRows = await db
      .select({ offeringId: timetableSlot.offeringId, sectionId: timetableSlot.sectionId })
      .from(timetableSlot)
      .where(eq(timetableSlot.slotId, input.slotId))
      .limit(1);
    if (!slotRows[0]) return { ok: false, error: "Timetable slot not found." };
    if (slotRows[0].offeringId !== input.offeringId) {
      return { ok: false, error: "This timetable slot belongs to a different course offering." };
    }
    const existing = await db
      .select(sessionTargetCols)
      .from(attendanceSession)
      .where(
        and(
          eq(attendanceSession.slotId, input.slotId),
          eq(attendanceSession.sessionDate, input.sessionDate),
          eq(attendanceSession.isActive, 1),
        ),
      )
      .limit(1);
    if (existing[0]) return { ok: true, target: existing[0] };
    return {
      ok: true,
      target: {
        sessionId: null,
        offeringId: input.offeringId,
        slotId: input.slotId,
        sectionId: slotRows[0].sectionId,
        sessionDate: input.sessionDate,
      },
    };
  }

  const offRows = await db
    .select({ batchId: courseOffering.batchId })
    .from(courseOffering)
    .where(eq(courseOffering.offeringId, input.offeringId))
    .limit(1);
  if (!offRows[0]) return { ok: false, error: "Course offering not found." };

  const sectionId = input.sectionId ?? null;
  if (sectionId != null) {
    const secRows = await db
      .select({ batchId: section.batchId })
      .from(section)
      .where(eq(section.sectionId, sectionId))
      .limit(1);
    if (secRows[0]?.batchId !== offRows[0].batchId) {
      return { ok: false, error: "That section is not part of this course's batch." };
    }
  }

  return {
    ok: true,
    target: {
      sessionId: null,
      offeringId: input.offeringId,
      slotId: null,
      sectionId,
      sessionDate: input.sessionDate,
    },
  };
}

function revalidateAttendancePaths() {
  revalidatePath("/dashboard");
  revalidatePath("/attendance");
  revalidatePath("/attendance/classes");
  revalidatePath("/attendance/take");
  revalidatePath("/attendance/taken");
  revalidatePath("/academics/lesson-plans", "layout");
  revalidatePath("/attendance/shortage");
  revalidatePath("/attendance/register");
  revalidatePath("/attendance/records");
  revalidatePath("/attendance/students/[enrollmentId]", "page");
  revalidatePath("/attendance/students/[enrollmentId]/subject", "page");
  revalidatePath("/attendance/my");
  revalidatePath("/hours", "layout");
}

const saveAttendanceSchema = z.object({
  sessionId: z.number().int().positive().nullable(),
  slotId: z.number().int().positive().nullable(),
  offeringId: z.number().int().positive(),
  sectionId: z.number().int().positive().nullable(),
  sessionDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  /** Time and type count only for an extra class; a timetable class has its own. */
  startTime: z.string().trim().max(12).nullable(),
  endTime: z.string().trim().max(12).nullable(),
  sessionTypeCode: z.string().trim().min(1).max(30),
  /** Why it is changed after the time for corrections. */
  reason: z.string().trim().max(500).nullable(),
  /** What the saved marks were when the page was opened. */
  version: z.string().max(60).nullable(),
  /** What was taught, when the teacher wrote or changed it; null leaves it as it is. */
  taught: z
    .object({
      planIds: z.array(z.number().int().positive()).max(60),
      unitId: z.number().int().positive().nullable(),
      topic: z.string().max(1000),
    })
    .nullable(),
  /** C18: scans of a paper sheet this register was filled from. */
  sheetScanIds: z.array(z.number().int().positive()).max(40),
  records: z
    .array(
      z.object({
        enrollmentId: z.number().int().positive(),
        statusCode: z.string().trim().min(1).max(30),
        remark: z.string().trim().max(255).nullable(),
      }),
    )
    .min(1, "There are no students in this class."),
});

/** A refusal in our own words; anything else that goes wrong is not shown as it is. */
class Refused extends Error {
  constructor(
    message: string,
    /** The page must be opened again before it can be saved. */
    readonly stale = false,
  ) {
    super(message);
  }
}

export async function saveAttendanceAction(
  payload: z.infer<typeof saveAttendanceSchema>,
): Promise<{ ok: true; href: string } | { ok: false; error: string; stale?: boolean }> {
  const session = await requirePermission("attendance.session.take");
  const parsed = saveAttendanceSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the marks and try again." };
  const data = parsed.data;

  const resolved = await resolveAttendanceTarget(data);
  if (!resolved.ok) return resolved;
  const target = resolved.target;
  const [isOwn, canEditLocked] = await Promise.all([
    canTakeAttendanceFor(session, target),
    canEditLockedAttendance(session, target.offeringId),
  ]);
  const isExtra = target.slotId === null;
  const own: Pick<RegisterTarget, "startTime" | "endTime"> = isExtra
    ? { startTime: data.startTime || null, endTime: data.endTime || null }
    : { startTime: null, endTime: null };
  // A batch coordinator may correct what is saved, also mark again what was removed; taking
  // attendance stays with the teacher.
  if (!isOwn) {
    const mayCorrect =
      canEditLocked &&
      data.sheetScanIds.length === 0 &&
      (target.sessionId !== null || (await removedClassSavedAt({ ...target, ...own })) !== null);
    if (!mayCorrect) return { ok: false, error: NOT_YOUR_CLASS };
  }

  const students = await getRegisterStudents(target);
  const outside = findEnrollmentsOutsideRoster(
    data.records.map((r) => r.enrollmentId),
    new Set(students.map((x) => x.enrollmentId)),
  );
  if (outside.length > 0) {
    return { ok: false, stale: true, error: "The students of this class have changed. Open it again." };
  }

  const sheetScanIds = [...new Set(data.sheetScanIds)];

  const [ownStaff, statuses, [offering]] = await Promise.all([
    getStaffByUserId(session.userId),
    getMaster("attendance_status", { includeInactive: true }),
    db
      .select({ batchId: courseOffering.batchId, title: course.title })
      .from(courseOffering)
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .where(eq(courseOffering.offeringId, target.offeringId))
      .limit(1),
  ]);

  let count: MarkCount;
  try {
    count = await withTransaction(async (tx) => {
      // One save at a time per subject, so the same class can't be saved twice.
      await tx
        .select({ id: courseOffering.offeringId })
        .from(courseOffering)
        .where(eq(courseOffering.offeringId, target.offeringId))
        .for("update");
      await refuseIfChanged(tx);
      if (sheetScanIds.length > 0) await lockScansFor(sheetScanIds, { ...target, batchId: offering.batchId }, session, tx);
      const problem = await registerProblem({ ...target, ...own }, tx);
      if (problem) throw new Refused(problem);
      const records = await settledRecords(tx);
      const sessionId = await saveRegister(tx, records);
      if (sheetScanIds.length > 0) {
        await tx.update(attendanceSession).set({ attendanceMode: "sheet" }).where(eq(attendanceSession.sessionId, sessionId));
        await markScansApplied(sheetScanIds, sessionId, session.userId, tx);
      }
      // Whoever only corrects the marks doesn't say what was taught.
      if (data.taught && isOwn) {
        const written = await writeTopic({ sessionId, input: data.taught, actorUserId: session.userId }, tx);
        if (!written.ok) throw new Refused(written.error);
      }
      return countMarks(records);
    });
  } catch (err) {
    if (err instanceof Refused) return { ok: false, error: err.message, stale: err.stale };
    if (err instanceof SaveRefused || err instanceof SheetError) return { ok: false, error: err.message };
    console.error("attendance not saved", err);
    return { ok: false, error: "The attendance could not be saved. Try again." };
  }

  revalidateAttendancePaths();
  const q = new URLSearchParams({
    date: target.sessionDate,
    ...(offering ? { batchId: String(offering.batchId) } : {}),
    notice: `${offering?.title ?? "Attendance"} saved: ${countText(count)}.`,
  });
  return { ok: true, href: `${CLASSES_PATH}?${q}` };

  /** Marks somebody else saved since the page was opened are never overwritten unseen. */
  async function refuseIfChanged(tx: Tx) {
    if (data.sessionId === null) {
      const [saved] = await tx
        .select({ id: attendanceRecord.recordId })
        .from(attendanceRecord)
        .innerJoin(attendanceSession, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
        .where(
          and(
            eq(attendanceSession.isActive, 1),
            eq(attendanceSession.sessionDate, target.sessionDate),
            target.slotId === null ? sql`false` : eq(attendanceSession.slotId, target.slotId),
          ),
        )
        .limit(1);
      if (saved) throw new Refused("Somebody else has just saved this class. Open it again to see it.", true);
    } else if (data.version !== (await registerVersion(data.sessionId, tx))) {
      throw new Refused("Somebody else changed this class while you had it open. Open it again to see it.", true);
    }
  }

  /** The marks as they may be saved: leave only where it was approved, hospital duty only for who is posted. */
  async function settledRecords(tx: Tx) {
    const ids = data.records.map((r) => r.enrollmentId);
    const [leaves, duty, before] = await Promise.all([
      leavesOn(ids, target.sessionDate, tx),
      listHospitalDuty(ids, target.sessionDate, target.sessionDate, tx),
      target.sessionId === null
        ? []
        : tx
            .select({ enrollmentId: attendanceRecord.enrollmentId, status: attendanceRecord.status })
            .from(attendanceRecord)
            .where(eq(attendanceRecord.sessionId, target.sessionId)),
    ]);
    const known = new Map(statuses.map((x) => [x.code.toLowerCase(), x]));
    const markFor = (code: string) => markOf(code, known.get(code.toLowerCase())?.extra);
    const was = new Map(before.map((x) => [x.enrollmentId, markFor(x.status)]));
    const atHospital = new Set(duty.map((x) => x.enrollmentId));
    return data.records.map((r) => {
      const code = known.get(r.statusCode.toLowerCase())?.code;
      if (!code) throw new Refused("One of the marks is not known any more. Open the class again.", true);
      const statusCode = settleMark({
        code,
        mark: markFor(code),
        leave: leaves.get(r.enrollmentId)?.mark ?? null,
        onHospitalDuty: atHospital.has(r.enrollmentId),
        was: was.get(r.enrollmentId) ?? null,
      });
      if (statusCode === null) {
        const name = students.find((x) => x.enrollmentId === r.enrollmentId)?.name ?? "A student";
        const what = markFor(code) === "leave" ? "has no approved leave" : "is not on hospital duty";
        throw new Refused(`${name} ${what} on this day.`, true);
      }
      return { enrollmentId: r.enrollmentId, statusCode, remark: r.remark || null, mark: markFor(statusCode) };
    });
  }

  function countMarks(records: Awaited<ReturnType<typeof settledRecords>>): MarkCount {
    const n = (mark: Mark) => records.filter((r) => r.mark === mark).length;
    return {
      there: n("present") + n("on_duty"),
      onDuty: n("on_duty"),
      late: records.filter((r) => r.statusCode === "late").length,
      absent: n("absent"),
      onLeave: n("leave"),
      atHospital: n("hospital_duty"),
    };
  }

  async function saveRegister(tx: Tx, records: Awaited<ReturnType<typeof settledRecords>>) {
    const { sessionId, created } = target.sessionId
      ? { sessionId: target.sessionId, created: false }
      : await createAttendanceSession(
          {
            slotId: target.slotId,
            offeringId: target.offeringId,
            sectionId: target.sectionId,
            sessionDate: target.sessionDate,
            ...own,
            takenByStaffId: ownStaff?.staffId ?? null,
            sessionTypeCode: isExtra ? data.sessionTypeCode : null,
            attendanceMode: sheetScanIds.length > 0 ? "sheet" : "manual",
            actorUserId: session.userId,
            canEditLocked,
          },
          tx,
        );
    await saveAttendanceRecords(
      {
        sessionId,
        records,
        actorUserId: session.userId,
        canEditLocked,
        correcting: !isOwn,
        unlockReason: data.reason,
        ...(isExtra ? { ...own, sessionTypeCode: data.sessionTypeCode } : {}),
        bypassInitialPastDateLock: created,
      },
      tx,
    );
    return sessionId;
  }
}

/** Takes back the attendance of one class (kept, switched off); the class counts as not taken again. */
export async function removeAttendanceAction(
  _prev: { error: string } | null,
  formData: FormData,
): Promise<{ error: string } | null> {
  const session = await requirePermission("attendance.session.take");
  const sessionId = Number(formData.get("sessionId"));
  const reason = String(formData.get("reason") ?? "").trim();
  if (reason.length < 3) return { error: "Write the reason." };
  if (reason.length > 500) return { error: "The reason is too long." };

  const target = Number.isInteger(sessionId) && sessionId > 0 ? await loadSessionTarget(sessionId) : null;
  if (!target) return { error: "This attendance was already removed." };
  if (!(await canTakeAttendanceFor(session, target))) return { error: NOT_YOUR_CLASS };

  const [correctHours, canEditLocked] = await Promise.all([
    getSetting<number>("attendance.lock_after_hours", 24),
    canEditLockedAttendance(session, target.offeringId),
  ]);
  const problem = await withTransaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(attendanceSession)
      .where(and(eq(attendanceSession.sessionId, sessionId), eq(attendanceSession.isActive, 1)))
      .for("update");
    if (!existing) return "This attendance was already removed.";
    const locked = isCorrectionOver({
      isLocked: existing.isLocked,
      savedAt: await sessionSavedAt(sessionId, tx),
      correctHours,
    });
    if (locked && !canEditLocked) return `${CORRECTION_OVER} ${ASK_TO_CHANGE}`;

    await tx
      .update(attendanceSession)
      .set({ isActive: 0, unlockReason: reason })
      .where(eq(attendanceSession.sessionId, sessionId));
    await recordAudit(
      {
        userId: session.userId,
        action: "attendance.session.deactivate",
        entityName: "attendance_session",
        entityId: sessionId,
        oldValue: { isActive: 1, offeringId: existing.offeringId, sessionDate: existing.sessionDate },
        newValue: { isActive: 0, reason },
      },
      tx,
    );
    await recomputeAttendanceSummaryForOffering(existing.offeringId, undefined, tx);
    await recomputeStudentHoursFromSessions({ offeringId: existing.offeringId, actorUserId: session.userId }, tx);
    return null;
  });
  if (problem) return { error: problem };

  revalidateAttendancePaths();
  const notice = `Attendance removed. The class of ${longDate(target.sessionDate)} counts as not taken again.`;
  redirect(`${dayPath(target.sessionDate)}&notice=${encodeURIComponent(notice)}`);
}

/** Changes one student's mark in one class, from their record. */
export async function changeMarkAction(_prev: { error: string } | null, formData: FormData): Promise<{ error: string } | null> {
  const session = await requirePermission("attendance.session.take");
  const text = (name: string) => String(formData.get(name) ?? "");
  const recordId = Number(text("recordId"));
  if (!Number.isInteger(recordId) || recordId <= 0) return { error: "Open the page again." };
  const result = await changeOneMark({ actor: session, recordId, was: text("was"), to: text("to"), reason: text("reason") });
  if (!result.ok) return { error: result.error };

  revalidateAttendancePaths();
  const x = result.changed;
  // Back to the same list of classes, or the same month of the register.
  const from = new URLSearchParams(text("query"));
  const inRegister = from.get("back") === "register";
  const q = new URLSearchParams();
  for (const key of inRegister ? ["batchId", "month", "offeringId"] : ["offeringId", "month", "subject", "show"]) {
    const value = from.get(key);
    if (value) q.set(key, value);
  }
  const time = x.startTime ? `, ${formatTimeShort(x.startTime)}` : "";
  q.set("notice", `${x.title}, ${formatIndiaDate(x.date)}${time}: changed to ${x.label}.`);
  if (inRegister) redirect(`${REGISTER_PATH}?${q}`);
  redirect(`${studentPath(x.enrollmentId)}${q.has("offeringId") ? "/subject" : ""}?${q}`);
}

const sendWarningsSchema = z.object({
  enrollmentIds: z.array(z.number().int().positive()).min(1).max(5000),
  toParents: z.boolean(),
  again: z.boolean(),
});

const people = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Warns the chosen students whose attendance is low, by email and in their bell. */
export async function sendLowWarningsAction(
  payload: z.infer<typeof sendWarningsSchema>,
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const session = await requireAnyPermission([...ATTENDANCE_REPORT]);
  const parsed = sendWarningsSchema.safeParse(payload);
  if (!parsed.success) return { ok: false, error: "Choose at least one student." };
  let sent: Awaited<ReturnType<typeof sendLowWarnings>>;
  try {
    sent = await sendLowWarnings({ actor: session, ...parsed.data });
  } catch (e) {
    console.error("low attendance warnings not sent", e);
    return { ok: false, error: "The warning could not be sent. Try again." };
  }
  if (!sent.ok) return sent;
  revalidateAttendancePaths();
  const r = sent.result;
  const to = [r.students > 0 ? people(r.students, "student") : "", r.parents > 0 ? people(r.parents, "parent") : ""].filter(Boolean);
  const message = [
    to.length > 0 ? `Warning sent to ${to.join(" and ")}.` : "No warning was sent.",
    r.emailsWaiting > 0 ? `${people(r.emailsWaiting, "email")} could not go out yet and wait in the Outbox.` : "",
    r.lately > 0 ? `${people(r.lately, "student")} left out, warned a few days ago.` : "",
    r.unreachable > 0 ? `${people(r.unreachable, "student")} without an email address or login.` : "",
    r.notLow > 0 ? `${people(r.notLow, "student")} no longer low.` : "",
  ];
  return { ok: true, message: message.filter(Boolean).join(" ") };
}
