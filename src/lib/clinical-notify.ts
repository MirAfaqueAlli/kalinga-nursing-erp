/**
 * Emails about clinical rotations (C16e–C16h): students posted or withdrawn,
 * dates or other details changed, rotation cancelled, supervisor assigned or
 * changed. They go through the message outbox and are queued inside the caller's transaction, so an email exists only when the
 * change it describes was saved. The caller dispatches the returned ids after
 * the commit.
 */

import { and, asc, eq, inArray } from "drizzle-orm";

import type { Tx } from "@/db";
import {
  batch,
  clinicalArea,
  clinicalRotation,
  hospital,
  institution,
  messageTemplate,
  staff,
  student,
  userAccount,
} from "@/db/schema";
import { indiaDate, type EmailNotice } from "@/lib/clinical-training-rules";
import { queueMessage } from "@/lib/messaging/outbox";
import type { TemplateVariables } from "@/lib/messaging/template";
import { getSetting } from "@/lib/settings";

/** Each event has its own pair of templates; deactivating one stops that email only. */
export const CLINICAL_EMAILS = {
  posted: { student: "clinical_posted_student", supervisor: "clinical_posted_supervisor" },
  withdrawn: { student: "clinical_withdrawn_student", supervisor: "clinical_withdrawn_supervisor" },
  dates_changed: { student: "clinical_dates_changed_student", supervisor: "clinical_dates_changed_supervisor" },
  details_changed: { student: "clinical_details_changed_student", supervisor: "clinical_details_changed_supervisor" },
  cancelled: { student: "clinical_cancelled_student", supervisor: "clinical_cancelled_supervisor" },
} as const;

/** Sent to the staff who start and stop supervising a rotation. */
export const SUPERVISOR_EMAILS = {
  assigned: "clinical_assigned_supervisor",
  unassigned: "clinical_unassigned_supervisor",
} as const;

export type QueuedEmails = {
  /** Queued messages; dispatch them after the commit. */
  outboxIds: number[];
  /** Who is emailed, for the person who made the change; null when there was nothing to tell anyone. */
  notice: EmailNotice | null;
};

export async function clinicalEmailsOn(): Promise<boolean> {
  return getSetting<boolean>("clinical.notify_by_email", true);
}

/** "Asha, Binu and 3 more" */
function nameList(names: string[]): string {
  return names.length > 10 ? `${names.slice(0, 10).join(", ")} and ${names.length - 10} more` : names.join(", ");
}

type Person = { name: string; email: string | null; loginEmail: string | null };

/** The address on the person's own record, else their login's. */
function addressOf(p: Person): string | null {
  return p.email?.trim() || p.loginEmail?.trim() || null;
}

async function activeTemplates(tx: Tx, codes: string[]): Promise<Set<string>> {
  const rows = await tx
    .select({ code: messageTemplate.code })
    .from(messageTemplate)
    .where(and(inArray(messageTemplate.code, codes), eq(messageTemplate.isActive, 1)));
  return new Set(rows.map((t) => t.code));
}

async function loadPeople(tx: Tx, studentIds: number[]) {
  if (studentIds.length === 0) return [];
  return tx
    .select({ studentId: student.studentId, name: student.name, email: student.email, loginEmail: userAccount.email })
    .from(student)
    .leftJoin(userAccount, eq(userAccount.userId, student.userId))
    .where(inArray(student.studentId, studentIds))
    .orderBy(asc(student.name));
}

async function loadStaff(tx: Tx, staffId: number | null) {
  if (staffId === null) return null;
  const [row] = await tx
    .select({
      name: staff.name,
      email: staff.email,
      loginEmail: userAccount.email,
      userId: staff.userId,
      status: staff.status,
    })
    .from(staff)
    .leftJoin(userAccount, eq(userAccount.userId, staff.userId))
    .where(eq(staff.staffId, staffId));
  return row ?? null;
}

/** The rotation's supervisor and the values every clinical email can use. */
async function loadRotation(tx: Tx, rotationId: number, shiftLabel: string | null, people: Person[]) {
  const [info] = await tx
    .select({
      areaName: clinicalArea.name,
      hospitalName: hospital.name,
      batchName: batch.name,
      startDate: clinicalRotation.startDate,
      endDate: clinicalRotation.endDate,
      hoursRequired: clinicalRotation.hoursRequired,
      supervisorStaffId: clinicalRotation.supervisorStaffId,
    })
    .from(clinicalRotation)
    .innerJoin(clinicalArea, eq(clinicalArea.areaId, clinicalRotation.areaId))
    .innerJoin(hospital, eq(hospital.hospitalId, clinicalArea.hospitalId))
    .innerJoin(batch, eq(batch.batchId, clinicalRotation.batchId))
    .where(eq(clinicalRotation.rotationId, rotationId));
  const [inst] = await tx.select({ name: institution.name }).from(institution).limit(1);
  const supervisor = await loadStaff(tx, info.supervisorStaffId);
  const variables: TemplateVariables = {
    institution_name: inst?.name ?? "College",
    area_name: info.areaName,
    hospital_name: info.hospitalName,
    batch_name: info.batchName,
    start_date: indiaDate(info.startDate),
    end_date: indiaDate(info.endDate),
    hours_required: info.hoursRequired,
    shift: shiftLabel ?? "Not set",
    supervisor_name: supervisor?.name ?? "Not assigned yet",
    student_count: people.length,
    student_names: nameList(people.map((p) => p.name)) || "None yet",
  };
  return { supervisor, variables, related: { relatedEntity: "clinical_rotation", relatedId: rotationId } };
}

/** Queues one email to a supervisor, unless they are inactive, made the change themselves or have no address. */
async function queueForStaff(
  tx: Tx,
  params: {
    to: Awaited<ReturnType<typeof loadStaff>>;
    templateCode: string;
    active: Set<string>;
    variables: TemplateVariables;
    related: { relatedEntity: string; relatedId: number };
    userId: number;
    outboxIds: number[];
  },
): Promise<EmailNotice["supervisor"]> {
  const { to } = params;
  if (!to || to.status !== "active" || !params.active.has(params.templateCode)) return "none";
  if (to.userId === params.userId) return "self";
  const toAddress = addressOf(to);
  if (!toAddress) return "no_email";
  params.outboxIds.push(
    await queueMessage(
      {
        channel: "email",
        toAddress,
        templateCode: params.templateCode,
        variables: params.variables,
        ...params.related,
      },
      tx,
    ),
  );
  return "emailed";
}

function nobody(skipped: EmailNotice["skipped"]): { outboxIds: number[]; notice: EmailNotice } {
  return { outboxIds: [], notice: { skipped, students: 0, studentsWithoutEmail: [], supervisor: "none" } };
}

/**
 * Queues an email to each affected student and to the rotation's supervisor.
 * Nobody is emailed when the setting is off or when `lastDay` is past (a
 * correction of old records). The supervisor is not emailed about a change they
 * made themselves.
 */
export async function queueRotationEmails(
  tx: Tx,
  params: {
    event: keyof typeof CLINICAL_EMAILS;
    rotationId: number;
    /** Students affected, with any values that differ from the rotation's. */
    students: ReadonlyArray<{ studentId: number; variables?: TemplateVariables }>;
    /** Leave the supervisor out, when `queueSupervisorEmails` tells them about the same change. */
    studentsOnly?: boolean;
    /** The last day affected. */
    lastDay: string;
    shiftLabel: string | null;
    /** Values for the event's templates, such as the reason. */
    variables?: TemplateVariables;
    userId: number;
    todayIso: string;
  },
): Promise<{ outboxIds: number[]; notice: EmailNotice }> {
  if (!(await clinicalEmailsOn())) return nobody("off");
  if (params.lastDay < params.todayIso) return nobody("past");

  const codes = CLINICAL_EMAILS[params.event];
  const active = await activeTemplates(tx, params.studentsOnly ? [codes.student] : [codes.student, codes.supervisor]);
  if (active.size === 0) return nobody("off");

  const people = await loadPeople(tx, params.students.map((s) => s.studentId));
  const rotation = await loadRotation(tx, params.rotationId, params.shiftLabel, people);
  const { related } = rotation;
  const variables = { ...rotation.variables, ...params.variables };
  const outboxIds: number[] = [];
  const studentsWithoutEmail: string[] = [];

  if (active.has(codes.student)) {
    const own = new Map(params.students.map((s) => [s.studentId, s.variables]));
    for (const p of people) {
      const toAddress = addressOf(p);
      if (!toAddress) {
        studentsWithoutEmail.push(p.name);
        continue;
      }
      outboxIds.push(
        await queueMessage(
          {
            channel: "email",
            toAddress,
            templateCode: codes.student,
            variables: { ...variables, ...own.get(p.studentId), student_name: p.name },
            ...related,
          },
          tx,
        ),
      );
    }
  }
  const students = outboxIds.length;
  const supervisor = await queueForStaff(tx, {
    to: rotation.supervisor,
    templateCode: codes.supervisor,
    active,
    variables,
    related,
    userId: params.userId,
    outboxIds,
  });
  return { outboxIds, notice: { skipped: null, students, studentsWithoutEmail, supervisor } };
}

/**
 * Queues an email to the rotation's current supervisor that they now supervise
 * it, and to the one they replace, if any. Call it after the new supervisor is
 * saved. Skipped on the same terms as `queueRotationEmails`.
 */
export async function queueSupervisorEmails(
  tx: Tx,
  params: {
    rotationId: number;
    previousStaffId: number | null;
    /** Students posted to the rotation now. */
    studentIds: number[];
    lastDay: string;
    shiftLabel: string | null;
    userId: number;
    todayIso: string;
  },
): Promise<{ outboxIds: number[]; notice: EmailNotice }> {
  if (!(await clinicalEmailsOn())) return nobody("off");
  if (params.lastDay < params.todayIso) return nobody("past");
  const active = await activeTemplates(tx, Object.values(SUPERVISOR_EMAILS));
  if (active.size === 0) return nobody("off");

  const people = await loadPeople(tx, params.studentIds);
  const { supervisor: current, variables, related } = await loadRotation(tx, params.rotationId, params.shiftLabel, people);
  const previous = await loadStaff(tx, params.previousStaffId);
  const outboxIds: number[] = [];
  const common = { active, related, userId: params.userId, outboxIds };
  const supervisor = await queueForStaff(tx, {
    ...common,
    to: current,
    templateCode: SUPERVISOR_EMAILS.assigned,
    variables,
  });
  const previousSupervisor = await queueForStaff(tx, {
    ...common,
    to: previous,
    templateCode: SUPERVISOR_EMAILS.unassigned,
    variables: { ...variables, previous_supervisor_name: previous?.name ?? "" },
  });
  return { outboxIds, notice: { skipped: null, students: 0, studentsWithoutEmail: [], supervisor, previousSupervisor } };
}
