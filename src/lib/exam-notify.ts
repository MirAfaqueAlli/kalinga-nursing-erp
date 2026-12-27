/**
 * Emails to students about their exams: results published, a result withheld
 * or released, a hall ticket issued or held back. They go through the message
 * outbox and are queued inside the caller's transaction, so an email exists
 * only when the change it describes was saved. The exams service dispatches
 * the returned ids after the commit.
 */

import { and, asc, eq, inArray } from "drizzle-orm";

import type { Tx } from "@/db";
import { enrollment, institution, messageTemplate, student, userAccount } from "@/db/schema";
import { examDatesText, type ExamEmailNotice } from "@/lib/exam-rules";
import { queueMessage } from "@/lib/messaging/outbox";
import type { TemplateVariables } from "@/lib/messaging/template";
import { getSetting } from "@/lib/settings";

/** One template per event; deactivating one stops that email only. */
export const EXAM_EMAILS = {
  resultPublished: "exam_result_published_student",
  resultWithheld: "exam_result_withheld_student",
  resultReleased: "exam_result_released_student",
  ticketIssued: "exam_hallticket_issued_student",
  ticketHeld: "exam_hallticket_held_student",
} as const;

export const EXAM_EMAIL_SETTING = "exams.notify_by_email";

export type QueuedExamEmails = { outboxIds: number[]; notice: ExamEmailNotice };

/**
 * Queues one email per student. `students` carries each student's own values
 * (outcome, reason, next step); `exam` the values every email shares. Students
 * without an address on their record or login are named in the notice.
 */
export async function queueExamEmails(
  tx: Tx,
  params: {
    templateCode: (typeof EXAM_EMAILS)[keyof typeof EXAM_EMAILS];
    exam: { examId: number; name: string; startDate: string | null; endDate: string | null; batchName?: string | null };
    students: ReadonlyArray<{ enrollmentId: number; variables?: TemplateVariables }>;
    relatedEntity?: string;
    relatedId?: (enrollmentId: number) => number;
  },
): Promise<QueuedExamEmails> {
  if (params.students.length === 0) return { outboxIds: [], notice: { skipped: null, emailed: 0, withoutEmail: [] } };
  const off = { outboxIds: [], notice: { skipped: "off" as const, emailed: 0, withoutEmail: [] } };
  if (!(await getSetting<boolean>(EXAM_EMAIL_SETTING, true))) return off;
  const [tpl] = await tx
    .select({ code: messageTemplate.code })
    .from(messageTemplate)
    .where(and(eq(messageTemplate.code, params.templateCode), eq(messageTemplate.isActive, 1)))
    .limit(1);
  if (!tpl) return off;

  const ids = [...new Set(params.students.map((s) => s.enrollmentId))];
  const people = await tx
    .select({
      enrollmentId: enrollment.enrollmentId,
      name: student.name,
      email: student.email,
      loginEmail: userAccount.email,
    })
    .from(enrollment)
    .innerJoin(student, eq(student.studentId, enrollment.studentId))
    .leftJoin(userAccount, eq(userAccount.userId, student.userId))
    .where(inArray(enrollment.enrollmentId, ids))
    .orderBy(asc(student.name));
  const byEnrollment = new Map(people.map((p) => [p.enrollmentId, p]));
  const [inst] = await tx.select({ name: institution.name }).from(institution).limit(1);
  const shared: TemplateVariables = {
    institution_name: inst?.name ?? "College",
    exam_name: params.exam.name,
    exam_dates: examDatesText(params.exam.startDate, params.exam.endDate),
    batch_name: params.exam.batchName ?? "",
  };

  const outboxIds: number[] = [];
  const withoutEmail: string[] = [];
  const seen = new Set<number>();
  for (const s of params.students) {
    if (seen.has(s.enrollmentId)) continue;
    seen.add(s.enrollmentId);
    const p = byEnrollment.get(s.enrollmentId);
    if (!p) continue;
    const toAddress = p.email?.trim() || p.loginEmail?.trim() || null;
    if (!toAddress) {
      withoutEmail.push(p.name);
      continue;
    }
    outboxIds.push(
      await queueMessage(
        {
          channel: "email",
          toAddress,
          templateCode: params.templateCode,
          variables: { ...shared, student_name: p.name, ...s.variables },
          relatedEntity: params.relatedEntity ?? "exam",
          relatedId: params.relatedId ? params.relatedId(s.enrollmentId) : params.exam.examId,
        },
        tx,
      ),
    );
  }
  return { outboxIds, notice: { skipped: null, emailed: outboxIds.length, withoutEmail } };
}
