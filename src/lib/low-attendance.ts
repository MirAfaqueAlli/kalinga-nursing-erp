/**
 * Low attendance: whose attendance someone may see, whom they may warn, and sending the
 * warnings by email and in the student's bell. Rules: `low-attendance-rules.ts`.
 */
import { and, asc, eq, inArray, max, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import { auditLog, courseOffering, enrollment, institution, timetableSlot } from "@/db/schema";
import { getShortageList, type ShortageStudentItemDTO } from "@/lib/attendance";
import { recordAudit } from "@/lib/audit";
import type { SessionUser } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { listCoordinatedBatchIds, listDepartmentBatchIds } from "@/lib/batch-coordination";
import { ATTENDANCE_WARNING_DEPARTMENT, listHeadedDeptIds } from "@/lib/department-scope";
import { todayKolkataIso } from "@/lib/leave-rules";
import {
  CLOSE_MARGIN_SETTING,
  DEFAULT_CLOSE_MARGIN,
  DEFAULT_WARN_AGAIN_DAYS,
  pctText,
  studentStanding,
  subjectText,
  WARN_AGAIN_SETTING,
  warnedLately,
  warningAddresses,
} from "@/lib/low-attendance-rules";
import { dispatchOutboxIds, isTemplateActive, queueMessage } from "@/lib/messaging/outbox";
import { getSetting } from "@/lib/settings";
import { ATTENDANCE_TAKE_ANY, getTeachingScope } from "@/lib/teaching-access";
import { sendUpdate } from "@/lib/user-updates";

const WARNING_TEMPLATE = "attendance_shortage_warning";
/** One audit row per student warned; "Warned on" is read from it. */
const WARNED = { action: "attendance.warning.send", entityName: "enrollment" } as const;

// ---- Whose attendance ----------------------------------------------------------------

export type ReportViewer = Pick<SessionUser, "userId" | "isSuper" | "permissions">;

export type ReportScope = {
  /** The batches whose attendance they may look up; null: every batch. */
  batchIds: number[] | null;
  sees: (batchId: number) => boolean;
  mayWarn: (batchId: number) => boolean;
};

/**
 * Low attendance, the monthly register and one student's days. Who marks attendance only for
 * their own classes (a teacher) sees the batches they teach or coordinate, and those of a
 * department they head; everybody else with the report sees every batch.
 *
 * Warnings: every batch for those who see every batch and hold the permission; a teacher only
 * for a batch they coordinate or whose department they head.
 */
export async function getReportScope(session: ReportViewer): Promise<ReportScope> {
  const everyBatch = hasPermission(session, ATTENDANCE_TAKE_ANY) || !hasPermission(session, "attendance.session.take");
  if (everyBatch) {
    const warns = hasPermission(session, "attendance.warning.send");
    return { batchIds: null, sees: () => true, mayWarn: () => warns };
  }
  const scope = await getTeachingScope(session, ATTENDANCE_TAKE_ANY);
  const { staffId } = scope;
  const offeringIds = scope.all ? [] : [...scope.offeringIds];
  const [subjects, slots, coordinated, headed] = await Promise.all([
    offeringIds.length > 0
      ? db.selectDistinct({ batchId: courseOffering.batchId }).from(courseOffering).where(inArray(courseOffering.offeringId, offeringIds))
      : [],
    staffId !== null
      ? db
          .selectDistinct({ batchId: courseOffering.batchId })
          .from(timetableSlot)
          .innerJoin(courseOffering, eq(timetableSlot.offeringId, courseOffering.offeringId))
          .where(and(eq(timetableSlot.staffId, staffId), eq(timetableSlot.isActive, 1)))
      : [],
    staffId !== null ? listCoordinatedBatchIds(staffId) : [],
    hasPermission(session, ATTENDANCE_WARNING_DEPARTMENT) ? listHeadedDeptIds(session.userId).then(listDepartmentBatchIds) : [],
  ]);
  const warns = new Set([...coordinated, ...headed]);
  const seen = new Set([...subjects, ...slots].map((x) => x.batchId).concat([...warns]));
  return { batchIds: [...seen], sees: (id) => seen.has(id), mayWarn: (id) => warns.has(id) };
}

export async function getLowAttendanceSettings(): Promise<{ closeMargin: number; warnAgainDays: number }> {
  const [margin, days] = await Promise.all([
    getSetting<number>(CLOSE_MARGIN_SETTING, DEFAULT_CLOSE_MARGIN),
    getSetting<number>(WARN_AGAIN_SETTING, DEFAULT_WARN_AGAIN_DAYS),
  ]);
  const read = (v: unknown, or: number) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : or);
  return { closeMargin: read(margin, DEFAULT_CLOSE_MARGIN), warnAgainDays: read(days, DEFAULT_WARN_AGAIN_DAYS) };
}

// ---- Warnings ------------------------------------------------------------------------

/** The day (in India) each student was last warned. */
export async function lastWarnedOn(enrollmentIds: readonly number[], q: typeof db | Tx = db): Promise<Map<number, string>> {
  if (enrollmentIds.length === 0) return new Map();
  const rows = await q
    .select({ id: auditLog.entityId, at: sql<number>`unix_timestamp(${max(auditLog.occurredAt)})` })
    .from(auditLog)
    .where(
      and(
        eq(auditLog.entityName, WARNED.entityName),
        inArray(auditLog.entityId, enrollmentIds.map(String)),
        eq(auditLog.action, WARNED.action),
      ),
    )
    .groupBy(auditLog.entityId);
  return new Map(rows.map((x) => [Number(x.id), todayKolkataIso(new Date(Number(x.at) * 1000))]));
}

export const warningEmailsOn = () => isTemplateActive(WARNING_TEMPLATE);

export type WarningResult = {
  students: number;
  parents: number;
  /** Warned a few days ago and left out. */
  lately: number;
  /** No email address and no login. */
  unreachable: number;
  /** No longer below the minimum. */
  notLow: number;
  emailsWaiting: number;
};

/**
 * Warns the chosen students who are still low. Everything is checked again here: the page may
 * be old, and somebody else may have warned them meanwhile.
 */
export async function sendLowWarnings(params: {
  actor: ReportViewer;
  enrollmentIds: readonly number[];
  toParents: boolean;
  /** Also those warned a few days ago. */
  again: boolean;
}): Promise<{ ok: true; result: WarningResult } | { ok: false; error: string }> {
  const ids = [...new Set(params.enrollmentIds)];
  const [scope, { config, students }, settings, emailOn, [inst], baseUrl] = await Promise.all([
    getReportScope(params.actor),
    getShortageList({ enrollmentIds: ids, includeAll: true }),
    getLowAttendanceSettings(),
    warningEmailsOn(),
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
    getSetting<string>("auth.app_base_url", "http://localhost:3000"),
  ]);
  if (students.length === 0) return { ok: false, error: "These students were not found. Open the page again." };
  if (students.some((x) => !scope.mayWarn(x.batchId))) {
    return { ok: false, error: "You can warn only students of batches you coordinate." };
  }

  const min = { theory: config.minTheoryPct, practical: config.minPracticalPct };
  const college = inst?.name ?? "Nursing College";
  const link = `${baseUrl.replace(/\/$/, "")}/attendance/my`;
  const today = todayKolkataIso();
  const result: WarningResult = { students: 0, parents: 0, lately: 0, unreachable: 0, notLow: ids.length - students.length, emailsWaiting: 0 };
  const outboxIds: number[] = [];

  await withTransaction(async (tx) => {
    // Two people sending at once: the second waits here and then finds them warned.
    await tx
      .select({ id: enrollment.enrollmentId })
      .from(enrollment)
      .where(inArray(enrollment.enrollmentId, students.map((x) => x.enrollmentId)))
      .orderBy(asc(enrollment.enrollmentId))
      .for("update");
    const warned = await lastWarnedOn(students.map((x) => x.enrollmentId), tx);

    for (const x of students) {
      const { level, subjects } = studentStanding(x.subjects, min, settings.closeMargin);
      if (level !== "low") {
        result.notLow += 1;
        continue;
      }
      if (!params.again && warnedLately(warned.get(x.enrollmentId) ?? null, today, settings.warnAgainDays)) {
        result.lately += 1;
        continue;
      }
      const to = emailOn
        ? warningAddresses({ studentEmail: x.studentEmail, parentEmail: x.guardianEmail }, params.toParents)
        : { student: null, parent: null };
      if (!to.student && !to.parent && x.userId === null) {
        result.unreachable += 1;
        continue;
      }

      const low = subjects.map(subjectText).join(", ");
      const mail = (toAddress: string, name: string) =>
        queueMessage(
          {
            channel: "email",
            toAddress,
            templateCode: WARNING_TEMPLATE,
            variables: warningVariables({ x, name, college, low, min, link }),
            relatedEntity: "attendance_shortage",
            relatedId: x.enrollmentId,
          },
          tx,
        ).then((id) => outboxIds.push(id));
      if (to.student) await mail(to.student, x.studentName);
      if (to.parent) await mail(to.parent, x.guardianName ?? `Parent of ${x.studentName}`);
      await sendUpdate(
        [x.userId],
        {
          kind: "attendance.low",
          title: "Your attendance is low",
          body: `${low}. ${minimumText(min)}.`,
          link: "/attendance/my",
        },
        tx,
      );
      await recordAudit(
        {
          ...WARNED,
          userId: params.actor.userId,
          entityId: x.enrollmentId,
          newValue: { low, overall: x.overallPercentage, email: to.student !== null, parentEmail: to.parent !== null, bell: x.userId !== null },
        },
        tx,
      );
      if (to.student || x.userId !== null) result.students += 1;
      if (to.parent) result.parents += 1;
    }
  });

  if (outboxIds.length > 0) result.emailsWaiting = outboxIds.length - (await dispatchOutboxIds(outboxIds)).sent;
  return { ok: true, result };
}

const minimumText = (min: { theory: number; practical: number }) =>
  min.theory === min.practical ? `The minimum is ${min.theory}%` : `The minimum is ${min.theory}% in theory and ${min.practical}% in practical`;

function warningVariables(p: {
  x: ShortageStudentItemDTO;
  name: string;
  college: string;
  low: string;
  min: { theory: number; practical: number };
  link: string;
}) {
  const { x } = p;
  return {
    institution_name: p.college,
    recipient_name: p.name,
    student_name: x.studentName,
    admission_no: x.admissionNo,
    roll_no: x.rollNo ?? x.admissionNo,
    batch_name: x.batchName,
    attendance_summary_line: `${pctText(x.overallPercentage)} (${x.classesAttended} of ${x.classesHeld} classes)`,
    theory_pct: pctText(x.theoryPercentage),
    min_theory_pct: `${p.min.theory}%`,
    practical_pct: pctText(x.practicalPercentage),
    min_practical_pct: `${p.min.practical}%`,
    short_subjects: p.low,
    action_url: p.link,
  };
}
