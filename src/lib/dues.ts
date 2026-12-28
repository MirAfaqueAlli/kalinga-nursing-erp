/** The Dues pages: who has to pay, how to reach them, and what they promised. */
import { and, asc, count, desc, eq, inArray, lt, ne, sql } from "drizzle-orm";

import { db, withTransaction } from "@/db";
import {
  batch,
  enrollment,
  feeCharge,
  feeFollowup,
  feeInstallment,
  guardian,
  invoice,
  invoiceLine,
  messageOutbox,
  payment,
  programme,
  reminderLog,
  student,
  userAccount,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { yearLabel } from "@/lib/counter-rules";
import { isMissingTable } from "@/lib/db-errors";
import { groupDues, type DuesExtra, type DuesStudent } from "@/lib/dues-rules";
import { toPaise } from "@/lib/fee-calc";
import { todayCollegeIso } from "@/lib/fees";
import { FEES_FIGURES, loadFeeRows } from "@/lib/fees-overview";
import type { DueItem, GuardianContact } from "@/lib/reminder-rules";
import { studentNo } from "@/lib/roll-no";
import { isVoided } from "@/lib/void-payments";

export const DUES_PATH = "/fees/dues";
export const DUES_HELD_PATH = "/fees/dues/held";
export const DUES_REMINDERS_PATH = "/fees/dues/reminders";
/** Who may see who has to pay. */
export const DUES_VIEW = [...FEES_FIGURES, "fees.reminder.view", "fees.reminder.send", "fees.reminder.manage"];
/** Who may write down what a student said. */
export const DUES_NOTE = ["fees.reminder.send", "fees.payment.collect"];
export const DUES_REMINDERS = ["fees.reminder.view", "fees.reminder.send", "fees.reminder.manage"];
export const DUES_HELD = ["exams.hallticket.release_dues", "exams.hallticket.manage"];
export const NEEDS_74 = "Reminders and notes start after database change 74 is run.";

export type DuesPerson = {
  studentId: number;
  name: string;
  admissionNo: string;
  studentNo: string;
  email: string | null;
  phone: string | null;
  userId: number | null;
  guardians: GuardianContact[];
};

export async function loadPeople(studentIds: readonly number[]): Promise<Map<number, DuesPerson>> {
  const ids = [...new Set(studentIds)];
  if (ids.length === 0) return new Map();
  const [people, guardians] = await Promise.all([
    db
      .select({
        studentId: student.studentId,
        name: student.name,
        admissionNo: student.admissionNo,
        studentNo,
        email: student.email,
        phone: student.phone,
        userId: student.userId,
      })
      .from(student)
      .where(inArray(student.studentId, ids)),
    db
      .select({
        studentId: guardian.studentId,
        name: guardian.name,
        relation: guardian.relation,
        phone: guardian.phone,
        email: guardian.email,
        isPrimary: guardian.isPrimary,
      })
      .from(guardian)
      .where(and(inArray(guardian.studentId, ids), eq(guardian.isActive, 1)))
      .orderBy(desc(guardian.isPrimary), asc(guardian.guardianId)),
  ]);
  const out = new Map(people.map((x) => [x.studentId, { ...x, guardians: [] as GuardianContact[] }]));
  for (const { studentId, isPrimary, ...g } of guardians) out.get(studentId)?.guardians.push({ ...g, isPrimary: isPrimary === 1 });
  return out;
}

/** The last reminder that wasn't refused by the mail server, by student. The database clock counts the days. */
export async function lastReminders(studentIds: readonly number[]): Promise<Map<number, { on: string; daysAgo: number }>> {
  if (studentIds.length === 0) return new Map();
  const rows = await db
    .select({
      studentId: enrollment.studentId,
      on: sql<string>`DATE_FORMAT(MAX(${reminderLog.sentAt}), '%Y-%m-%d')`,
      daysAgo: sql<string>`DATEDIFF(NOW(), MAX(${reminderLog.sentAt}))`,
    })
    .from(reminderLog)
    .innerJoin(enrollment, eq(reminderLog.enrollmentId, enrollment.enrollmentId))
    .leftJoin(messageOutbox, eq(reminderLog.outboxId, messageOutbox.id))
    .where(and(inArray(enrollment.studentId, [...studentIds]), sql`COALESCE(${messageOutbox.status}, ${reminderLog.status}) IN ('sent', 'queued')`))
    .groupBy(enrollment.studentId);
  return new Map(rows.map((r) => [r.studentId, { on: r.on, daysAgo: Number(r.daysAgo) }]));
}

/** The date each student promised last. A payment made after it settles the promise. */
async function openPromises(studentIds: readonly number[]): Promise<Map<number, string>> {
  if (studentIds.length === 0) return new Map();
  try {
    const [notes, paid] = await Promise.all([
      db
        .select({ studentId: feeFollowup.studentId, promisedOn: feeFollowup.promisedOn, at: feeFollowup.createdAt })
        .from(feeFollowup)
        .where(and(inArray(feeFollowup.studentId, [...studentIds]), sql`${feeFollowup.promisedOn} IS NOT NULL`))
        .orderBy(asc(feeFollowup.followupId)),
      db
        .select({ studentId: enrollment.studentId, at: sql<string>`DATE_FORMAT(MAX(${payment.createdAt}), '%Y-%m-%d %H:%i:%s')` })
        .from(payment)
        .innerJoin(invoice, eq(payment.invoiceId, invoice.invoiceId))
        .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
        .where(and(inArray(enrollment.studentId, [...studentIds]), eq(payment.isReversal, 0), sql`NOT ${isVoided()}`))
        .groupBy(enrollment.studentId),
    ]);
    const lastPaid = new Map(paid.map((x) => [x.studentId, x.at]));
    const out = new Map<number, string>();
    for (const n of notes) {
      if ((lastPaid.get(n.studentId) ?? "") > n.at) out.delete(n.studentId);
      else out.set(n.studentId, n.promisedOn!);
    }
    return out;
  } catch (e) {
    if (isMissingTable(e)) return new Map();
    throw e;
  }
}

/** Every student with something to pay, all their years together. */
export async function loadDues(today = todayCollegeIso()): Promise<DuesStudent[]> {
  const rows = await loadFeeRows();
  const ids = [...new Set(rows.filter((r) => r.totalDue > 0).map((r) => r.studentId))];
  const [people, reminded, promises] = await Promise.all([loadPeople(ids), lastReminders(ids), openPromises(ids)]);
  const extra = new Map<number, DuesExtra>();
  for (const p of people.values()) {
    const last = reminded.get(p.studentId);
    extra.set(p.studentId, {
      remindedOn: last?.on ?? null,
      remindedLately: last !== undefined && last.daysAgo < 3,
      promisedOn: promises.get(p.studentId) ?? null,
      hasEmail: [p.email, ...p.guardians.map((g) => g.email)].some((x) => x?.trim()),
      phones: [
        { who: "Student", phone: p.phone },
        ...p.guardians.map((g) => ({ who: g.relation ? `${g.name} (${g.relation})` : g.name, phone: g.phone })),
      ].flatMap((x) => (x.phone?.trim() ? [{ who: x.who, phone: x.phone.trim() }] : [])),
    });
  }
  return groupDues(rows, today, extra);
}

/** Students with something overdue, for the bell. */
export async function countOverdueStudents(today: string): Promise<number> {
  const [row] = await db
    .select({ n: sql<string>`COUNT(DISTINCT ${enrollment.studentId})` })
    .from(feeInstallment)
    .innerJoin(invoice, eq(feeInstallment.invoiceId, invoice.invoiceId))
    .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
    .where(
      and(
        lt(feeInstallment.dueDate, today),
        ne(feeInstallment.status, "waived"),
        sql`${feeInstallment.amount} > ${feeInstallment.paidAmount}`,
        sql`${invoice.totalAmount} - ${invoice.discountAmount} + ${invoice.fineAmount} > COALESCE((SELECT SUM(p.amount) FROM payment p WHERE p.invoice_id = ${invoice.invoiceId}), 0)`,
      ),
    );
  return Number(row.n);
}

/** Each instalment and extra charge not paid in full, by student, the oldest first. */
export async function loadDueItems(studentIds: readonly number[]): Promise<Map<number, DueItem[]>> {
  const ids = [...new Set(studentIds)];
  if (ids.length === 0) return new Map();
  const [bills, slots] = await Promise.all([
    db
      .select({
        invoiceId: invoice.invoiceId,
        dueDate: invoice.dueDate,
        left: sql<string>`${invoice.totalAmount} - ${invoice.discountAmount} + ${invoice.fineAmount} - COALESCE((SELECT SUM(p.amount) FROM payment p WHERE p.invoice_id = ${invoice.invoiceId}), 0)`,
        enrollmentId: enrollment.enrollmentId,
        studentId: enrollment.studentId,
        yearNo: enrollment.yearNo,
        programmeName: programme.name,
      })
      .from(invoice)
      .innerJoin(enrollment, eq(invoice.enrollmentId, enrollment.enrollmentId))
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .where(inArray(enrollment.studentId, ids))
      .orderBy(asc(enrollment.yearNo), asc(invoice.invoiceId)),
    db
      .select({
        installmentId: feeInstallment.installmentId,
        invoiceId: feeInstallment.invoiceId,
        no: feeInstallment.installmentNo,
        dueDate: feeInstallment.dueDate,
        amount: feeInstallment.amount,
        paid: feeInstallment.paidAmount,
        status: feeInstallment.status,
        charge: invoiceLine.description,
        isCharge: feeCharge.lineId,
      })
      .from(feeInstallment)
      .innerJoin(enrollment, eq(feeInstallment.enrollmentId, enrollment.enrollmentId))
      .leftJoin(feeCharge, eq(feeCharge.installmentId, feeInstallment.installmentId))
      .leftJoin(invoiceLine, eq(feeCharge.lineId, invoiceLine.lineId))
      .where(inArray(enrollment.studentId, ids))
      .orderBy(asc(feeInstallment.dueDate), asc(feeInstallment.installmentNo)),
  ]);
  const out = new Map<number, DueItem[]>();
  for (const b of bills) {
    const left = toPaise(b.left);
    if (left <= 0) continue;
    const year = `${b.programmeName}, ${yearLabel(b.yearNo)}`;
    const own = slots.filter((x) => x.invoiceId === b.invoiceId);
    const items: DueItem[] =
      own.length === 0
        ? [{ installmentId: null, enrollmentId: b.enrollmentId, label: `${year}, fees`, dueDate: b.dueDate, amountPaise: left }]
        : own
            .map((x) => ({
              installmentId: x.installmentId,
              enrollmentId: b.enrollmentId,
              label: x.isCharge ? (x.charge ?? "Charge") : `${year}, instalment ${x.no}`,
              dueDate: x.dueDate,
              amountPaise: x.status === "waived" ? 0 : Math.max(0, toPaise(x.amount) - toPaise(x.paid)),
            }))
            .filter((x) => x.amountPaise > 0);
    out.set(b.studentId, [...(out.get(b.studentId) ?? []), ...items]);
  }
  for (const list of out.values()) list.sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  return out;
}

// ---- What they said ----------------------------------------------------------------

export type Followup = { followupId: number; note: string; promisedOn: string | null; by: string; at: string };

/** Null before migration 74. */
export async function listFollowups(studentId: number): Promise<Followup[] | null> {
  try {
    return await db
      .select({
        followupId: feeFollowup.followupId,
        note: feeFollowup.note,
        promisedOn: feeFollowup.promisedOn,
        by: userAccount.username,
        at: feeFollowup.createdAt,
      })
      .from(feeFollowup)
      .innerJoin(userAccount, eq(feeFollowup.createdBy, userAccount.userId))
      .where(eq(feeFollowup.studentId, studentId))
      .orderBy(desc(feeFollowup.followupId))
      .limit(50);
  } catch (e) {
    if (isMissingTable(e)) return null;
    throw e;
  }
}

export async function addFollowup(x: { studentId: number; note: string; promisedOn: string | null; actorUserId: number }) {
  const [found] = await db.select({ n: count() }).from(student).where(eq(student.studentId, x.studentId));
  if (found.n === 0) throw new Error("This student was not found.");
  try {
    await withTransaction(async (tx) => {
      const [ins] = await tx
        .insert(feeFollowup)
        .values({ studentId: x.studentId, note: x.note, promisedOn: x.promisedOn, createdBy: x.actorUserId });
      await recordAudit(
        {
          userId: x.actorUserId,
          action: "fees.followup.add",
          entityName: "fee_followup",
          entityId: Number(ins.insertId),
          newValue: { studentId: x.studentId, note: x.note, promisedOn: x.promisedOn },
        },
        tx,
      );
    });
  } catch (e) {
    if (isMissingTable(e)) throw new Error(NEEDS_74);
    throw e;
  }
}
