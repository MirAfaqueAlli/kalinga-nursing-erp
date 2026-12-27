import { and, asc, count, eq, gt, inArray, isNull, lt, sql } from "drizzle-orm";

import type { Tx } from "@/db";
import { db } from "@/db";
import { messageOutbox, messageTemplate } from "@/db/schema";
import { recordAudit } from "@/lib/audit";

import {
  getEmailProvider,
  getSmsProvider,
  isSmsProviderConfigured,
} from "./providers";
import { hasSecrets, redactSecrets } from "./outbox-rules";
import { failureKind, isDueAgain, MOST_TRIES, triesAgain, TRY_FOR_DAYS } from "./retry-rules";
import { renderTemplate, type TemplateVariables } from "./template";

export type QueueMessageInput = {
  channel: "email" | "sms";
  toAddress: string;
  templateCode?: string | null;
  variables?: TemplateVariables;
  subject?: string | null;
  body?: string;
  relatedEntity?: string | null;
  relatedId?: string | number | null;
};

export async function queueMessage(
  input: QueueMessageInput,
  tx?: Tx,
): Promise<number> {
  const runner = tx ?? db;

  let subject = input.subject ?? null;
  let body = input.body ?? "";

  if (input.templateCode) {
    const templates = await runner
      .select()
      .from(messageTemplate)
      .where(
        and(
          eq(messageTemplate.code, input.templateCode),
          eq(messageTemplate.isActive, 1),
        ),
      )
      .limit(1);

    if (templates.length === 0) {
      throw new Error(`Active message template '${input.templateCode}' not found.`);
    }

    const tpl = templates[0];
    const vars = input.variables ?? {};
    subject = subject ?? (tpl.subject ? renderTemplate(tpl.subject, vars) : null);
    body = input.body ?? renderTemplate(tpl.body, vars);
  } else if (input.variables) {
    subject = subject ? renderTemplate(subject, input.variables) : null;
    body = renderTemplate(body, input.variables);
  }

  if (!body.trim()) {
    throw new Error("Message body cannot be empty.");
  }

  const result = await runner.insert(messageOutbox).values({
    channel: input.channel,
    toAddress: input.toAddress.trim(),
    templateCode: input.templateCode ?? null,
    subject,
    body,
    status: "queued",
    attempts: 0,
    relatedEntity: input.relatedEntity ?? null,
    relatedId: input.relatedId == null ? null : String(input.relatedId),
  });

  return Number(result[0].insertId);
}

/** True when the template exists and is switched on. */
export async function isTemplateActive(code: string, tx?: Tx): Promise<boolean> {
  const runner = tx ?? db;
  const rows = await runner
    .select({ templateId: messageTemplate.templateId })
    .from(messageTemplate)
    .where(and(eq(messageTemplate.code, code), eq(messageTemplate.isActive, 1)))
    .limit(1);
  return rows.length > 0;
}

/**
 * Queues a templated message only if its template is switched on; returns null
 * otherwise. Turning a template off then stops that email without failing the
 * action that sends it.
 */
export async function queueMessageIfActive(
  input: QueueMessageInput & { templateCode: string },
  tx?: Tx,
): Promise<number | null> {
  if (!(await isTemplateActive(input.templateCode, tx))) return null;
  return queueMessage(input, tx);
}

export type OutboxProcessSummary = {
  picked: number;
  sent: number;
  failed: number;
};

type OutboxRow = typeof messageOutbox.$inferSelect;

/** Being sent by this ERP at this moment, so that trying again doesn't send them twice. */
const sending = ((globalThis as { __erpSending?: Set<number> }).__erpSending ??= new Set<number>());

/**
 * Sends rows as they were read: waiting ones, or failed ones to try again.
 * `stopWhenServerFails`: leave the rest for later instead of using up their tries.
 */
async function deliverClaimedRows(
  rows: OutboxRow[],
  options?: { stopWhenServerFails?: boolean },
): Promise<OutboxProcessSummary> {
  if (rows.length === 0) {
    return { picked: 0, sent: 0, failed: 0 };
  }

  const emailProvider = getEmailProvider({ pooled: rows.length > 1 });
  const smsProvider = getSmsProvider();

  let picked = 0;
  let sent = 0;
  let failed = 0;
  let mine: number | null = null;

  try {
    const smsConfigured = isSmsProviderConfigured();
    for (const msg of rows) {
      if (msg.channel === "sms" && !smsConfigured) {
        await db
          .update(messageOutbox)
          .set({
            status: "queued",
            error: "SMS provider not configured; remaining queued until connected.",
          })
          .where(and(eq(messageOutbox.id, msg.id), eq(messageOutbox.status, "queued")));
        continue;
      }

      if (sending.has(msg.id)) continue;
      mine = msg.id;
      sending.add(msg.id);

      // Atomic claim on (id, status, attempts) prevents concurrent double-send
      const [claim] = await db
        .update(messageOutbox)
        .set({ status: "queued", attempts: msg.attempts + 1 })
        .where(
          and(
            eq(messageOutbox.id, msg.id),
            eq(messageOutbox.status, msg.status),
            eq(messageOutbox.attempts, msg.attempts),
          ),
        );

      if (claim.affectedRows === 0) {
        sending.delete(msg.id);
        continue;
      }

      picked += 1;

      let res: { ok: true; messageId?: string } | { ok: false; error: string };
      try {
        res =
          msg.channel === "email"
            ? await emailProvider.send({
                to: msg.toAddress,
                subject: msg.subject ?? "(No subject)",
                text: msg.body,
              })
            : await smsProvider.send({
                to: msg.toAddress,
                body: msg.body,
              });
      } catch (error) {
        res = {
          ok: false,
          error: error instanceof Error ? error.message : "Unexpected transport error",
        };
      }

      if (res.ok) {
        await db
          .update(messageOutbox)
          .set({
            status: "sent",
            error: null,
            // The database clock, like created_at, so the two always agree.
            sentAt: sql`CURRENT_TIMESTAMP`,
            // A sent message no longer needs its one-time password or link: keep only a masked copy.
            ...(hasSecrets(msg.body) ? { body: redactSecrets(msg.body) } : {}),
          })
          .where(eq(messageOutbox.id, msg.id));
        sent += 1;
      } else {
        await db
          .update(messageOutbox)
          .set({
            status: "failed",
            error: res.error.slice(0, 1000),
          })
          .where(eq(messageOutbox.id, msg.id));
        failed += 1;
      }
      sending.delete(msg.id);
      if (!res.ok && options?.stopWhenServerFails && failureKind(res.error) === "server") break;
    }
  } finally {
    if (mine !== null) sending.delete(mine);
    await emailProvider.close?.();
  }

  return { picked, sent, failed };
}

/**
 * Automatically delivers specific freshly-committed outbox rows without requiring
 * manual Super Admin approval or queue processing. Never throws so business actions
 * remain committed even if SMTP temporarily fails (`sendAgain` tries failed rows again).
 */
export async function dispatchOutboxIds(
  ids: ReadonlyArray<number | null | undefined>,
  options?: { background?: boolean },
): Promise<OutboxProcessSummary> {
  const cleanIds = [
    ...new Set(ids.filter((id): id is number => typeof id === "number" && id > 0)),
  ];
  if (cleanIds.length === 0) {
    return { picked: 0, sent: 0, failed: 0 };
  }

  const run = async (): Promise<OutboxProcessSummary> => {
    try {
      const rows = await db
        .select()
        .from(messageOutbox)
        .where(
          and(
            inArray(messageOutbox.id, cleanIds),
            eq(messageOutbox.status, "queued"),
          ),
        )
        .orderBy(asc(messageOutbox.id));

      return await deliverClaimedRows(rows);
    } catch (error) {
      console.error("[outbox:auto-dispatch] failed:", error);
      return { picked: 0, sent: 0, failed: 0 };
    }
  };

  if (options?.background) {
    void run();
    return { picked: cleanIds.length, sent: 0, failed: 0 };
  }

  return run();
}

export async function processOutbox(options?: {
  limit?: number;
  maxAttempts?: number;
}): Promise<OutboxProcessSummary> {
  const limit = options?.limit ?? 25;
  const maxAttempts = options?.maxAttempts ?? 5;

  const queued = await db
    .select()
    .from(messageOutbox)
    .where(
      and(
        eq(messageOutbox.status, "queued"),
        lt(messageOutbox.attempts, maxAttempts),
      ),
    )
    .orderBy(asc(messageOutbox.createdAt), asc(messageOutbox.id))
    .limit(limit);

  return deliverClaimedRows(queued);
}

/** Minutes since a message was written, on the clock of the database. */
export const ageInMinutes = sql<number>`TIMESTAMPDIFF(MINUTE, ${messageOutbox.createdAt}, NOW())`.mapWith(Number);
const youngEnough = sql`${messageOutbox.createdAt} > NOW() - INTERVAL ${sql.raw(String(TRY_FOR_DAYS))} DAY`;

/**
 * Tries emails again that failed, and sends those that never went out because the ERP
 * was stopped in between. Which ones and when: `retry-rules.ts`. Text messages stay waiting.
 */
export async function sendAgain(): Promise<OutboxProcessSummary> {
  // Shown as failed from now on, so that somebody sees them.
  await db
    .update(messageOutbox)
    .set({ status: "failed", error: `Waited for more than ${TRY_FOR_DAYS} days.` })
    .where(and(eq(messageOutbox.status, "queued"), eq(messageOutbox.channel, "email"), sql`NOT (${youngEnough})`));

  const rows = await db
    .select({ row: messageOutbox, age: ageInMinutes })
    .from(messageOutbox)
    .where(
      and(
        inArray(messageOutbox.status, ["queued", "failed"]),
        eq(messageOutbox.channel, "email"),
        lt(messageOutbox.attempts, MOST_TRIES),
        youngEnough,
      ),
    )
    .orderBy(asc(messageOutbox.attempts), asc(messageOutbox.id))
    .limit(2000);

  const due: OutboxRow[] = [];
  for (const { row, age } of rows) {
    if (!isDueAgain({ ...row, age })) continue;
    // Of two emails with a password only the newest one still works.
    if (hasSecrets(row.body) && (await hasNewer(row))) continue;
    due.push(row);
  }
  return deliverClaimedRows(due, { stopWhenServerFails: true });
}

async function hasNewer(m: OutboxRow): Promise<boolean> {
  const [newer] = await db
    .select({ id: messageOutbox.id })
    .from(messageOutbox)
    .where(
      and(
        gt(messageOutbox.id, m.id),
        m.relatedEntity === null ? isNull(messageOutbox.relatedEntity) : eq(messageOutbox.relatedEntity, m.relatedEntity),
        m.relatedId === null ? isNull(messageOutbox.relatedId) : eq(messageOutbox.relatedId, m.relatedId),
        m.templateCode === null ? isNull(messageOutbox.templateCode) : eq(messageOutbox.templateCode, m.templateCode),
      ),
    )
    .limit(1);
  return newer !== undefined;
}

/** Failed messages the ERP doesn't try again by itself. */
export async function countGivenUp(): Promise<number> {
  const [[all], recent] = await Promise.all([
    db.select({ n: count() }).from(messageOutbox).where(eq(messageOutbox.status, "failed")),
    db
      .select({
        status: messageOutbox.status,
        attempts: messageOutbox.attempts,
        templateCode: messageOutbox.templateCode,
        error: messageOutbox.error,
        age: ageInMinutes,
      })
      .from(messageOutbox)
      .where(and(eq(messageOutbox.status, "failed"), eq(messageOutbox.channel, "email"), youngEnough)),
  ]);
  return Number(all.n) - recent.filter(triesAgain).length;
}

export async function retryOutboxMessage(
  id: number,
  actorUserId?: number | null,
): Promise<void> {
  await db
    .update(messageOutbox)
    .set({
      status: "queued",
      error: null,
      attempts: 0,
    })
    .where(eq(messageOutbox.id, id));

  await recordAudit({
    userId: actorUserId ?? null,
    action: "outbox.retry",
    entityName: "message_outbox",
    entityId: id,
  });
}

export async function cancelOutboxMessage(
  id: number,
  actorUserId?: number | null,
): Promise<void> {
  await db
    .update(messageOutbox)
    .set({ status: "cancelled" })
    .where(eq(messageOutbox.id, id));

  await recordAudit({
    userId: actorUserId ?? null,
    action: "outbox.cancel",
    entityName: "message_outbox",
    entityId: id,
  });
}

/**
 * Puts every failed message back in the queue and tries them once more.
 * Returns how many were retried and how they went.
 */
export async function retryAllFailed(actorUserId: number): Promise<OutboxProcessSummary & { retried: number }> {
  const rows = await db
    .select({ id: messageOutbox.id })
    .from(messageOutbox)
    .where(eq(messageOutbox.status, "failed"))
    .orderBy(asc(messageOutbox.id))
    .limit(200);
  const ids = rows.map((r) => r.id);
  if (ids.length === 0) return { retried: 0, picked: 0, sent: 0, failed: 0 };

  await db
    .update(messageOutbox)
    .set({ status: "queued", error: null, attempts: 0 })
    .where(and(inArray(messageOutbox.id, ids), eq(messageOutbox.status, "failed")));
  await recordAudit({
    userId: actorUserId,
    action: "outbox.retry_all",
    entityName: "message_outbox",
    entityId: null,
    newValue: { ids },
  });
  const summary = await dispatchOutboxIds(ids);
  return { retried: ids.length, ...summary };
}

/** Number of messages in each status. */
export async function outboxStatusCounts(): Promise<Record<string, number>> {
  const rows = await db
    .select({ status: messageOutbox.status, n: count() })
    .from(messageOutbox)
    .groupBy(messageOutbox.status);
  return Object.fromEntries(rows.map((r) => [r.status, Number(r.n)]));
}

export { dbClockOffsetMinutes } from "@/lib/db-clock";
