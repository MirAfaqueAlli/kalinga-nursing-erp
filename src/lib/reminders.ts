/** Fee reminders: by themselves once every morning, and by hand from the Dues page. */
import { and, asc, desc, eq, inArray, like, lt, max, or, sql } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  enrollment,
  institution,
  messageOutbox,
  messageTemplate,
  reminderLog,
  reminderRule,
  reminderRun,
  student,
  userAccount,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { isMissingTable } from "@/lib/db-errors";
import { loadDueItems, loadDues, loadPeople, NEEDS_74, type DuesPerson } from "@/lib/dues";
import type { DuesStudent } from "@/lib/dues-rules";
import { paiseToRupees, toPaise } from "@/lib/fee-calc";
import { todayCollegeIso } from "@/lib/fees";
import { rupees } from "@/lib/fees-overview-rules";
import { dispatchOutboxIds, queueMessage } from "@/lib/messaging/outbox";
import { isSmsProviderConfigured } from "@/lib/messaging/providers";
import { renderTemplate } from "@/lib/messaging/template";
import {
  FEE_REMINDER_LATE,
  FEE_REMINDER_SMS_TEMPLATE,
  FEE_REMINDER_SOON,
  isOverdueNow,
  itemsToName,
  reminderSince,
  reminderTargets,
  reminderVariables,
  ruleDue,
  ruleWords,
  type DueItem,
  type ReminderChannel,
  type ReminderRecipientType,
  type ReminderTarget,
} from "@/lib/reminder-rules";
import { getSetting } from "@/lib/settings";
import { sendUpdateOnce } from "@/lib/user-updates";

export type ReminderRuleRow = {
  ruleId: number;
  daysOffset: number;
  channels: ReminderChannel[];
  recipientTypes: ReminderRecipientType[];
  isActive: boolean;
};

export async function listReminderRules(): Promise<ReminderRuleRow[]> {
  const rows = await db.select().from(reminderRule).orderBy(asc(reminderRule.daysOffset), asc(reminderRule.ruleId));
  return rows.map((r) => ({
    ruleId: r.ruleId,
    daysOffset: r.daysOffset,
    channels: Array.isArray(r.channels) ? r.channels : ["email"],
    recipientTypes: Array.isArray(r.recipientTypes) ? r.recipientTypes : ["student"],
    isActive: r.isActive === 1,
  }));
}

/** Adds a reminder, or changes one. There is one for each day. */
export async function saveReminderRule(x: {
  ruleId: number | null;
  daysOffset: number;
  recipientTypes: ReminderRecipientType[];
  sms: boolean | null;
  actorUserId: number;
}): Promise<void> {
  await withTransaction(async (tx) => {
    const rules = await tx.select().from(reminderRule).for("update");
    const old = x.ruleId ? rules.find((r) => r.ruleId === x.ruleId) : null;
    if (x.ruleId && !old) throw new Error("This reminder was not found. Open the page again.");
    const same = rules.find((r) => r.daysOffset === x.daysOffset && r.ruleId !== x.ruleId);
    const words = ruleWords(x.daysOffset);
    if (same) throw new Error(`There is already a reminder ${words[0].toLowerCase()}${words.slice(1)}.${same.isActive ? "" : " Switch it on instead."}`);
    const sms = x.sms ?? old?.channels.includes("sms") ?? false;
    const values = {
      name: words,
      daysOffset: x.daysOffset,
      channels: (sms ? ["email", "sms"] : ["email"]) as ReminderChannel[],
      recipientTypes: x.recipientTypes,
      templateCode: x.daysOffset > 0 ? FEE_REMINDER_LATE : FEE_REMINDER_SOON,
    };
    const ruleId = old
      ? (await tx.update(reminderRule).set(values).where(eq(reminderRule.ruleId, old.ruleId)), old.ruleId)
      : Number((await tx.insert(reminderRule).values({ ...values, isActive: 1, createdBy: x.actorUserId }))[0].insertId);
    await recordAudit(
      {
        userId: x.actorUserId,
        action: old ? "fees.reminder_rule.update" : "fees.reminder_rule.create",
        entityName: "reminder_rule",
        entityId: ruleId,
        oldValue: old ? { name: old.name, daysOffset: old.daysOffset, channels: old.channels, recipientTypes: old.recipientTypes } : undefined,
        newValue: values,
      },
      tx,
    );
  });
}

export async function switchReminderRule(x: { ruleId: number; on: boolean; actorUserId: number }): Promise<void> {
  await withTransaction(async (tx) => {
    const [done] = await tx.update(reminderRule).set({ isActive: x.on ? 1 : 0 }).where(eq(reminderRule.ruleId, x.ruleId));
    if (done.affectedRows === 0) throw new Error("This reminder was not found. Open the page again.");
    await recordAudit(
      {
        userId: x.actorUserId,
        action: x.on ? "fees.reminder_rule.reactivate" : "fees.reminder_rule.deactivate",
        entityName: "reminder_rule",
        entityId: x.ruleId,
        newValue: { isActive: x.on },
      },
      tx,
    );
  });
}

// ---- Writing the messages ----------------------------------------------------------

type Texts = {
  institutionName: string;
  appBaseUrl: string;
  templates: Map<string, { subject: string | null; body: string }>;
};

async function loadTexts(): Promise<Texts> {
  const [[college], appBaseUrl, templates] = await Promise.all([
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
    getSetting<string>("auth.app_base_url", "http://localhost:3000"),
    db
      .select({ code: messageTemplate.code, subject: messageTemplate.subject, body: messageTemplate.body })
      .from(messageTemplate)
      .where(and(eq(messageTemplate.isActive, 1), inArray(messageTemplate.code, [FEE_REMINDER_SOON, FEE_REMINDER_LATE, FEE_REMINDER_SMS_TEMPLATE]))),
  ]);
  return { institutionName: college?.name ?? "Nursing College", appBaseUrl, templates: new Map(templates.map((t) => [t.code, t])) };
}

type Message = ReminderTarget & { templateCode: string; subject: string | null; body: string };

/** The messages to one student and the family. Empty when nobody has an address, or the text is switched off. */
function messagesFor(
  p: { row: DuesStudent; person: DuesPerson; items: readonly DueItem[]; types: readonly ReminderRecipientType[]; channels: readonly ReminderChannel[]; today: string },
  texts: Texts,
): Message[] {
  return reminderTargets({ student: p.person, guardians: p.person.guardians, channels: p.channels, types: p.types }).flatMap((t) => {
    const templateCode = t.channel === "sms" ? FEE_REMINDER_SMS_TEMPLATE : isOverdueNow(p.items, p.today) ? FEE_REMINDER_LATE : FEE_REMINDER_SOON;
    const text = texts.templates.get(templateCode);
    if (!text) return [];
    const vars = reminderVariables({
      institutionName: texts.institutionName,
      recipientName: t.name,
      student: {
        name: p.person.name,
        admissionNo: p.person.admissionNo,
        rollNo: p.row.numberText === p.row.admissionNo ? null : p.row.numberText,
        programmeName: p.row.programmeName,
        yearNo: p.row.yearNo,
      },
      items: p.items,
      totalDuePaise: toPaise(p.row.totalDue),
      today: p.today,
      appBaseUrl: texts.appBaseUrl,
    });
    return [{ ...t, templateCode, subject: text.subject ? renderTemplate(text.subject, vars) : null, body: renderTemplate(text.body, vars) }];
  });
}

async function queueAll(
  messages: readonly Message[],
  about: { studentId: number; item: DueItem; ruleId: number | null; actorUserId: number | null },
  tx: Tx,
): Promise<number[]> {
  const ids: number[] = [];
  for (const m of messages) {
    const outboxId = await queueMessage(
      {
        channel: m.channel,
        toAddress: m.address,
        templateCode: m.templateCode,
        subject: m.subject,
        body: m.body,
        relatedEntity: about.ruleId ? "fee_reminder" : "fee_reminder_manual",
        relatedId: about.studentId,
      },
      tx,
    );
    await tx.insert(reminderLog).values({
      installmentId: about.item.installmentId,
      enrollmentId: about.item.enrollmentId,
      ruleId: about.ruleId,
      triggerType: about.ruleId ? "auto" : "manual",
      channel: m.channel,
      recipientRole: m.role,
      recipientName: m.name,
      recipient: m.address,
      outboxId,
      status: "queued",
      createdBy: about.actorUserId,
    });
    ids.push(outboxId);
  }
  return ids;
}

/** The same news in the student's own bell. */
async function tellStudents(list: ReadonlyArray<{ userId: number | null; items: readonly DueItem[] }>, today: string) {
  for (const x of list) {
    if (!x.userId) continue;
    const late = isOverdueNow(x.items, today);
    const sum = rupees(paiseToRupees(x.items.reduce((n, i) => n + i.amountPaise, 0)));
    await sendUpdateOnce([x.userId], {
      kind: "fee_reminder",
      title: late ? "Your fees are overdue" : "Your fees are to be paid soon",
      body: `${sum} to pay at the college office`,
      link: "/fees/my",
    });
  }
}

const channelsNow = (channels: readonly ReminderChannel[]) => channels.filter((c) => c === "email" || isSmsProviderConfigured());

// ---- By themselves -----------------------------------------------------------------

export type ReminderRunResult =
  | { ran: true; students: number; messages: number }
  /** Done already today, or migration 74 is still to be run. */
  | { ran: false; why: "done" | "needs74" };

const isDuplicate = (e: unknown): boolean => {
  for (let x = e; x instanceof Error; x = x.cause) if ("code" in x && x.code === "ER_DUP_ENTRY") return true;
  return false;
};

/**
 * Sends the automatic reminders of today and of the days missed since the last time. The
 * row of the day is written together with the messages, so a day is never sent twice, also
 * when two servers try at the same moment.
 */
export async function runDailyReminders(p: { today?: string; actorUserId?: number | null } = {}): Promise<ReminderRunResult> {
  const today = p.today ?? todayCollegeIso();
  let done;
  try {
    const [already] = await db.select({ d: reminderRun.runDate }).from(reminderRun).where(eq(reminderRun.runDate, today)).limit(1);
    if (already) return { ran: false, why: "done" };
    const [rules, dues, texts] = await Promise.all([listReminderRules(), loadDues(today), loadTexts()]);
    // Somebody who left still owes, but is written to by hand only.
    const rows = dues.filter((x) => x.current);
    const ids = rows.map((x) => x.studentId);
    const [people, items] = await Promise.all([loadPeople(ids), loadDueItems(ids)]);
    const on = rules.filter((r) => r.isActive);

    done = await withTransaction(async (tx) => {
      await tx.insert(reminderRun).values({ runDate: today });
      const [last] = await tx.select({ d: max(reminderRun.runDate) }).from(reminderRun).where(lt(reminderRun.runDate, today));
      const since = reminderSince(last?.d ?? null, today);
      const outbox: number[] = [];
      const told: Array<{ userId: number | null; items: DueItem[] }> = [];
      let students = 0;
      for (const row of rows) {
        const all = items.get(row.studentId) ?? [];
        const fired = all.flatMap((item) => {
          const rule = item.installmentId !== null && item.dueDate ? ruleDue(on, item.dueDate, since, today) : null;
          return rule ? [{ item, rule }] : [];
        });
        if (fired.length === 0) continue;
        const person = people.get(row.studentId)!;
        const named = itemsToName(all, today, new Set(fired.map((x) => x.item.installmentId!)));
        const types = [...new Set(fired.flatMap((x) => x.rule.recipientTypes))];
        const channels = channelsNow([...new Set(fired.flatMap((x) => x.rule.channels))]);
        const messages = messagesFor({ row, person, items: named, types, channels, today }, texts);
        outbox.push(...(await queueAll(messages, { studentId: row.studentId, item: fired[0].item, ruleId: fired[0].rule.ruleId, actorUserId: p.actorUserId ?? null }, tx)));
        if (types.includes("student")) told.push({ userId: person.userId, items: named });
        if (messages.length > 0) students += 1;
      }
      await tx.update(reminderRun).set({ students, messages: outbox.length }).where(eq(reminderRun.runDate, today));
      await recordAudit(
        {
          userId: p.actorUserId ?? null,
          action: "fees.reminder.auto_run",
          entityName: "reminder_run",
          entityId: today,
          newValue: { since, students, messages: outbox.length },
        },
        tx,
      );
      return { students, outbox, told };
    });
  } catch (e) {
    if (isDuplicate(e)) return { ran: false, why: "done" };
    if (isMissingTable(e)) return { ran: false, why: "needs74" };
    throw e;
  }
  await tellStudents(done.told, today);
  await dispatchOutboxIds(done.outbox);
  return { ran: true, students: done.students, messages: done.outbox.length };
}

/** Reminders that were written but not sent because the server stopped in between. */
export async function sendLeftOverReminders(): Promise<void> {
  const rows = await db
    .select({ id: messageOutbox.id })
    .from(messageOutbox)
    .where(
      and(
        eq(messageOutbox.status, "queued"),
        eq(messageOutbox.channel, "email"),
        eq(messageOutbox.attempts, 0),
        inArray(messageOutbox.relatedEntity, ["fee_reminder", "fee_reminder_manual"]),
        sql`${messageOutbox.createdAt} BETWEEN NOW() - INTERVAL 2 DAY AND NOW() - INTERVAL 10 MINUTE`,
      ),
    )
    .limit(500);
  if (rows.length > 0) await dispatchOutboxIds(rows.map((r) => r.id));
}

export async function lastReminderRun(): Promise<{ day: string; students: number; messages: number } | null | "needs74"> {
  try {
    const [row] = await db.select().from(reminderRun).orderBy(desc(reminderRun.runDate)).limit(1);
    return row ? { day: row.runDate, students: row.students, messages: row.messages } : null;
  } catch (e) {
    if (isMissingTable(e)) return "needs74";
    throw e;
  }
}

// ---- By hand -----------------------------------------------------------------------

export type ReminderChoice = { studentIds: number[]; types: ReminderRecipientType[]; again: boolean };

export type ReminderPreview = {
  /** Who gets it now. */
  students: number;
  emails: number;
  sms: number;
  /** Reminded in the last 3 days. */
  lately: Array<{ name: string; on: string }>;
  noAddress: string[];
  sample: { to: string; subject: string | null; body: string } | null;
};

async function prepare(x: ReminderChoice, today: string) {
  if ((await lastReminderRun()) === "needs74") throw new Error(NEEDS_74);
  if (x.types.length === 0) throw new Error("Choose who gets the reminder.");
  const asked = new Set(x.studentIds);
  const [dues, texts] = await Promise.all([loadDues(today), loadTexts()]);
  if (!texts.templates.has(FEE_REMINDER_LATE) || !texts.templates.has(FEE_REMINDER_SOON)) {
    throw new Error("The reminder emails are switched off in Message Templates.");
  }
  const rows = dues.filter((d) => asked.has(d.studentId));
  if (rows.length === 0) throw new Error("Nothing to pay any more. Open the page again.");
  const ids = rows.map((r) => r.studentId);
  const [people, items] = await Promise.all([loadPeople(ids), loadDueItems(ids)]);
  const list = rows.map((row) => {
    const person = people.get(row.studentId)!;
    const named = itemsToName(items.get(row.studentId) ?? [], today);
    return {
      row,
      person,
      items: named,
      messages: named.length > 0 ? messagesFor({ row, person, items: named, types: x.types, channels: channelsNow(["email", "sms"]), today }, texts) : [],
    };
  });
  return {
    lately: list.filter((p) => p.row.remindedLately),
    noAddress: list.filter((p) => p.messages.length === 0),
    ready: list.filter((p) => p.messages.length > 0 && (x.again || !p.row.remindedLately)),
  };
}

export async function previewReminders(x: ReminderChoice): Promise<ReminderPreview> {
  const { lately, noAddress, ready } = await prepare(x, todayCollegeIso());
  const messages = ready.flatMap((p) => p.messages);
  const sample = messages.find((m) => m.channel === "email") ?? messages[0];
  return {
    students: ready.length,
    emails: messages.filter((m) => m.channel === "email").length,
    sms: messages.filter((m) => m.channel === "sms").length,
    lately: lately.map((p) => ({ name: p.row.name, on: p.row.remindedOn! })),
    noAddress: noAddress.map((p) => p.row.name),
    sample: sample ? { to: `${sample.name}, ${sample.address}`, subject: sample.subject, body: sample.body } : null,
  };
}

/** A few emails are waited for, so the page can say how they went; many go out by themselves. */
const WAIT_FOR = 10;

export async function sendReminders(x: ReminderChoice & { actorUserId: number }): Promise<{ students: number; failed: number; later: boolean }> {
  const today = todayCollegeIso();
  const { ready } = await prepare(x, today);
  const { outbox, sent } = await withTransaction(async (tx) => {
    const ids = ready.map((p) => p.row.studentId);
    // Two people pressing Send at the same moment: the second one finds them reminded.
    if (ids.length > 0) await tx.select({ id: student.studentId }).from(student).where(inArray(student.studentId, ids)).orderBy(asc(student.studentId)).for("update");
    const [rows] = (await tx.execute(sql`
      SELECT DISTINCT e.student_id AS id FROM reminder_log l
      JOIN enrollment e ON e.enrollment_id = l.enrollment_id
      LEFT JOIN message_outbox o ON o.id = l.outbox_id
      WHERE COALESCE(o.status, l.status) IN ('sent', 'queued')
        AND ${x.again ? sql`l.sent_at > NOW() - INTERVAL 2 MINUTE` : sql`DATEDIFF(NOW(), l.sent_at) < 3`}
      FOR SHARE`)) as unknown as [Array<{ id: number }>];
    const lately = new Set(rows.map((r) => r.id));
    const list = ready.filter((p) => !lately.has(p.row.studentId));
    if (list.length === 0) throw new Error(ready.length === 0 ? "Nobody here can get a reminder now." : "They just got a reminder.");
    const queued: number[] = [];
    for (const p of list) {
      queued.push(...(await queueAll(p.messages, { studentId: p.row.studentId, item: p.items[0], ruleId: null, actorUserId: x.actorUserId }, tx)));
    }
    await recordAudit(
      {
        userId: x.actorUserId,
        action: "fees.reminder.manual_send",
        entityName: "reminder_log",
        entityId: String(queued[0]),
        newValue: { students: list.map((p) => p.row.studentId), messages: queued.length, to: x.types, again: x.again },
      },
      tx,
    );
    return { outbox: queued, sent: list };
  });
  if (x.types.includes("student")) await tellStudents(sent.map((p) => ({ userId: p.person.userId, items: p.items })), today);
  const later = outbox.length > WAIT_FOR;
  const res = await dispatchOutboxIds(outbox, { background: later });
  return { students: sent.length, failed: res.failed, later };
}

// ---- What was sent -----------------------------------------------------------------

export type SentReminder = {
  logId: number;
  studentId: number;
  studentName: string;
  numberText: string;
  to: string;
  address: string;
  channel: ReminderChannel;
  /** "3 days after the last date", or the person who sent it. */
  by: string;
  /** On the clock of the database, "2026-12-25 09:00". */
  at: string;
  status: "queued" | "sent" | "failed" | "cancelled";
};

export const SENT_WORDS: Record<SentReminder["status"], string> = { sent: "Sent", queued: "Waiting", failed: "Not sent", cancelled: "Stopped" };

export async function listSentReminders(p: { studentId?: number; q?: string; how?: "auto" | "manual" | null; limit: number; offset?: number }): Promise<{ rows: SentReminder[]; total: number }> {
  const q = p.q?.trim() ? `%${p.q.trim()}%` : null;
  const where = and(
    p.studentId ? eq(enrollment.studentId, p.studentId) : undefined,
    p.how ? eq(reminderLog.triggerType, p.how) : undefined,
    q ? or(like(student.name, q), like(student.admissionNo, q), like(enrollment.rollNo, q)) : undefined,
  );
  const [rows, [all]] = await Promise.all([
    db
      .select({
        logId: reminderLog.logId,
        studentId: student.studentId,
        studentName: student.name,
        admissionNo: student.admissionNo,
        rollNo: enrollment.rollNo,
        to: reminderLog.recipientName,
        address: reminderLog.recipient,
        channel: reminderLog.channel,
        daysOffset: reminderRule.daysOffset,
        user: userAccount.username,
        at: reminderLog.sentAt,
        logStatus: reminderLog.status,
        outboxStatus: messageOutbox.status,
      })
      .from(reminderLog)
      .innerJoin(enrollment, eq(reminderLog.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .leftJoin(reminderRule, eq(reminderLog.ruleId, reminderRule.ruleId))
      .leftJoin(messageOutbox, eq(reminderLog.outboxId, messageOutbox.id))
      .leftJoin(userAccount, eq(reminderLog.createdBy, userAccount.userId))
      .where(where)
      .orderBy(desc(reminderLog.logId))
      .limit(p.limit)
      .offset(p.offset ?? 0),
    db
      .select({ n: sql<string>`COUNT(*)` })
      .from(reminderLog)
      .innerJoin(enrollment, eq(reminderLog.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(where),
  ]);
  return {
    total: Number(all.n),
    rows: rows.map((r) => ({
      logId: r.logId,
      studentId: r.studentId,
      studentName: r.studentName,
      numberText: r.rollNo ?? r.admissionNo,
      to: r.to ?? "",
      address: r.address,
      channel: r.channel,
      by: r.daysOffset !== null ? ruleWords(r.daysOffset) : r.user ? `Sent by ${r.user}` : "By hand",
      at: r.at.slice(0, 16),
      status: (r.outboxStatus ?? r.logStatus) as SentReminder["status"],
    })),
  };
}

