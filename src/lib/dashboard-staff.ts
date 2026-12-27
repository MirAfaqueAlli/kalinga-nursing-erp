/**
 * Loaders for the staff (admin) dashboard's to-do counts, today's snapshot,
 * alerts and the students-by-year table. Each runs only when the user may see
 * that part (see lib/dashboard-access.ts).
 */
import { and, count, countDistinct, eq, gte, inArray, isNull, lt, lte, or } from "drizzle-orm";

import { db } from "@/db";
import {
  academicYear,
  admissionApplication,
  attendanceSession,
  batch,
  certificateRequest,
  clinicalPosting,
  department,
  enrollment,
  hospital,
  messageOutbox,
  programme,
  staff,
  staffLeave,
  student,
  studentLeaveRequest,
} from "@/db/schema";
import { getSlotsForDate } from "@/lib/academics";
import { hasPermission } from "@/lib/auth/can";
import { getStaffIdForUser } from "@/lib/clinical";
import { isPendingMigration } from "@/lib/db-errors";
import { collectedBetween } from "@/lib/fees-overview";
import { getMasterValue } from "@/lib/masters";
import { checklistProgress, buildSetupChecklist } from "@/lib/setup-checklist-rules";
import { loadSetupFacts } from "@/lib/setup-checklist";

type User = { userId: number; isSuper: boolean; permissions: string[] };

/** Application statuses still waiting for a decision or for admission. */
export const OPEN_APPLICATION_STATUSES = ["applied", "shortlisted", "waitlisted", "approved"] as const;

/** Runs a loader, treating a table that doesn't exist yet as "nothing to show". */
async function safe<T>(fn: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await fn();
  } catch (e) {
    if (isPendingMigration(e)) return fallback;
    throw e;
  }
}

export { displayNameFor } from "@/lib/user-display";

export async function countOpenApplications(): Promise<number> {
  const [row] = await db
    .select({ v: count() })
    .from(admissionApplication)
    .where(inArray(admissionApplication.status, [...OPEN_APPLICATION_STATUSES]));
  return row.v;
}

/**
 * Student leave waiting for this user's decision: every pending request (and
 * those passed up after the coordinator) for the Principal level; otherwise the
 * pending requests of batches they coordinate, or of batches without a
 * coordinator in departments they head.
 */
export async function countStudentLeaveToDecide(user: User): Promise<number> {
  const principal = user.isSuper || hasPermission(user, "student.leave.approve_principal");
  if (principal) {
    const [row] = await db
      .select({ v: count() })
      .from(studentLeaveRequest)
      .where(inArray(studentLeaveRequest.status, ["pending", "coordinator_approved"]));
    return row.v;
  }
  if (!hasPermission(user, "student.leave.approve")) return 0;
  const staffId = await getStaffIdForUser(user.userId);
  const ownBatch = staffId ? eq(batch.coordinatorStaffId, staffId) : undefined;
  const headedBatch = and(isNull(batch.coordinatorStaffId), eq(department.headUserId, user.userId));
  const [row] = await db
    .select({ v: count() })
    .from(studentLeaveRequest)
    .innerJoin(enrollment, eq(studentLeaveRequest.enrollmentId, enrollment.enrollmentId))
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .leftJoin(department, eq(programme.deptId, department.deptId))
    .where(and(eq(studentLeaveRequest.status, "pending"), ownBatch ? or(ownBatch, headedBatch) : headedBatch));
  return row.v;
}

export async function countPendingCertificates(): Promise<number> {
  const [row] = await db.select({ v: count() }).from(certificateRequest).where(eq(certificateRequest.status, "pending"));
  return row.v;
}

export async function countFailedEmails(): Promise<number> {
  const [row] = await db.select({ v: count() }).from(messageOutbox).where(eq(messageOutbox.status, "failed"));
  return row.v;
}

/** Hospitals still in use whose MoU has already run out. */
export async function countMouExpired(todayIso: string): Promise<number> {
  const [row] = await db
    .select({ v: count() })
    .from(hospital)
    .where(and(eq(hospital.isActive, 1), lt(hospital.mouValidTill, todayIso)));
  return row.v;
}

// ---- Today ------------------------------------------------------------------

export type ClassesToday = { holiday: string | null; total: number; taken: number };

/** Timetabled classes today across the college, and how many have attendance taken. */
export async function loadClassesToday(ayId: number | undefined, todayIso: string): Promise<ClassesToday> {
  const [day, free] = await Promise.all([
    getSlotsForDate({ ayId }, todayIso),
    getMasterValue("slot_type", "free", { includeInactive: true }),
  ]);
  if (day.isHoliday) return { holiday: day.holidayTitle ?? "Holiday", total: 0, taken: 0 };
  const slots = day.slots.filter((s) => !s.isSuppressedByHoliday && !s.isNotHeld && (!free || s.slotTypeLabel !== free.label));
  if (slots.length === 0) return { holiday: null, total: 0, taken: 0 };
  const [row] = await db
    .select({ v: countDistinct(attendanceSession.slotId) })
    .from(attendanceSession)
    .where(
      and(
        eq(attendanceSession.sessionDate, todayIso),
        eq(attendanceSession.isActive, 1),
        inArray(
          attendanceSession.slotId,
          slots.map((s) => s.slotId),
        ),
      ),
    );
  return { holiday: null, total: slots.length, taken: Math.min(row.v, slots.length) };
}

export function countStudentsOnClinicalDuty(todayIso: string): Promise<number> {
  return safe(async () => {
    const [row] = await db
      .select({ v: countDistinct(clinicalPosting.enrollmentId) })
      .from(clinicalPosting)
      .where(
        and(
          eq(clinicalPosting.status, "active"),
          lte(clinicalPosting.startDate, todayIso),
          gte(clinicalPosting.endDate, todayIso),
        ),
      );
    return row.v;
  }, 0);
}

export async function listStaffOnLeaveToday(todayIso: string): Promise<string[]> {
  const rows = await db
    .select({ name: staff.name, halfDay: staffLeave.halfDay })
    .from(staffLeave)
    .innerJoin(staff, eq(staffLeave.staffId, staff.staffId))
    .where(and(eq(staffLeave.status, "approved"), lte(staffLeave.fromDate, todayIso), gte(staffLeave.toDate, todayIso)))
    .orderBy(staff.name);
  return rows.map((r) => (r.halfDay ? `${r.name} (half day)` : r.name));
}

/** The same figure as on the Fees overview. */
export async function feesCollectedToday(todayIso: string): Promise<{ amount: number; receipts: number }> {
  return collectedBetween(todayIso, todayIso);
}

// ---- College at a glance ----------------------------------------------------

export type ProgrammeYearRow = { programmeName: string; years: Array<{ yearNo: number; students: number }>; total: number };

/** Active students this year by programme and year of study. */
export async function loadStudentsByProgrammeYear(ayId: number | undefined): Promise<ProgrammeYearRow[]> {
  if (!ayId) return [];
  const rows = await db
    .select({ programmeName: programme.name, yearNo: enrollment.yearNo, students: countDistinct(enrollment.studentId) })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .where(and(eq(enrollment.ayId, ayId), eq(enrollment.status, "active")))
    .groupBy(programme.name, enrollment.yearNo)
    .orderBy(programme.name, enrollment.yearNo);
  const byProg = new Map<string, ProgrammeYearRow>();
  for (const r of rows) {
    const p = byProg.get(r.programmeName) ?? { programmeName: r.programmeName, years: [], total: 0 };
    p.years.push({ yearNo: r.yearNo, students: r.students });
    p.total += r.students;
    byProg.set(r.programmeName, p);
  }
  return [...byProg.values()];
}

export async function loadStaffCounts(): Promise<{ active: number; teaching: number }> {
  const [[all], [teaching]] = await Promise.all([
    db.select({ v: count() }).from(staff).where(eq(staff.status, "active")),
    db
      .select({ v: count() })
      .from(staff)
      .where(and(eq(staff.status, "active"), inArray(staff.staffType, ["teaching", "clinical_instructor", "clinical instructor"]))),
  ]);
  return { active: all.v, teaching: teaching.v };
}

// ---- Alerts -----------------------------------------------------------------

export type DashboardAlert = { tone: "amber" | "red"; text: string; href: string; action: string };

/** Things that are wrong right now; empty when all is well. */
export async function loadDashboardAlerts(
  user: User,
  todayIso: string,
  show: { setup: boolean; mou: boolean },
): Promise<DashboardAlert[]> {
  const alerts: DashboardAlert[] = [];
  const [current] = await db
    .select({ label: academicYear.label, endDate: academicYear.endDate })
    .from(academicYear)
    .where(eq(academicYear.isCurrent, 1))
    .limit(1);
  const canYears = user.isSuper || hasPermission(user, "core.academic-year.view");
  if (!current) {
    alerts.push({
      tone: "red",
      text: "No academic year is marked as current, so classes, fees and attendance have no year to use.",
      href: "/core/academic-years",
      action: "Set the current year",
    });
  } else if (current.endDate && current.endDate < todayIso && canYears) {
    alerts.push({
      tone: "amber",
      text: `The current academic year ${current.label} has ended. Promote students and make the next year current.`,
      href: "/core/academic-years",
      action: "Academic years",
    });
  }
  if (show.mou) {
    const expired = await safe(() => countMouExpired(todayIso), 0);
    if (expired > 0) {
      alerts.push({
        tone: "red",
        text: `${expired} hospital MoU${expired === 1 ? " has" : "s have"} expired. Students shouldn't be posted there until renewed.`,
        href: "/clinical/hospitals",
        action: "Hospitals",
      });
    }
  }
  if (show.setup) {
    const items = buildSetupChecklist(await loadSetupFacts());
    const { done, total } = checklistProgress(items);
    if (done < total) {
      alerts.push({
        tone: "amber",
        text: `College setup is ${done} of ${total} done.`,
        href: "/core",
        action: "Finish setup",
      });
    }
  }
  return alerts;
}
