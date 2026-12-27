import { and, asc, count, eq, inArray, lt, sql } from "drizzle-orm";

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

async function deliverClaimedRows(rows: OutboxRow[]): Promise<OutboxProcessSummary> {
  if (rows.length === 0) {
    return { picked: 0, sent: 0, failed: 0 };
  }

  const emailProvider = getEmailProvider({ pooled: rows.length > 1 });
  const smsProvider = getSmsProvider();

  let picked = 0;
  let sent = 0;
  let failed = 0;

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

      // Atomic claim on (id, status='queued', attempts) prevents concurrent double-send
      const [claim] = await db
        .update(messageOutbox)
        .set({ attempts: msg.attempts + 1 })
        .where(
          and(
            eq(messageOutbox.id, msg.id),
            eq(messageOutbox.status, "queued"),
            eq(messageOutbox.attempts, msg.attempts),
          ),
        );

      if (claim.affectedRows === 0) {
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
    }
  } finally {
    await emailProvider.close?.();
  }

  return { picked, sent, failed };
}

/**
 * Automatically delivers specific freshly-committed outbox rows without requiring
 * manual Super Admin approval or queue processing. Never throws so business actions
 * remain committed even if SMTP temporarily fails (failed rows stay logged in Outbox for retry).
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
