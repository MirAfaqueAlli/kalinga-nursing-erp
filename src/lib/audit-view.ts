import { and, asc, count, desc, eq, gte, inArray, isNull, like, lte, or, sql, type SQL } from "drizzle-orm";

import { db } from "@/db";
import { auditLog, userAccount } from "@/db/schema";
import { auditAreaById, istDateToDbTime } from "@/lib/audit-view-rules";

export type AuditFilters = {
  q: string;
  /** A user id, "system" for entries with no person, or "" for everyone. */
  person: string;
  area: string;
  from: string;
  to: string;
};

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Reads the filters from the page's query string. */
export function readAuditFilters(p: Record<string, string | undefined>): AuditFilters {
  const person = (p.person ?? "").trim();
  return {
    q: (p.q ?? "").trim().slice(0, 100),
    person: person === "system" || /^\d+$/.test(person) ? person : "",
    area: auditAreaById(p.area) ? (p.area as string) : "",
    from: ISO_DATE.test(p.from ?? "") ? (p.from as string) : "",
    to: ISO_DATE.test(p.to ?? "") ? (p.to as string) : "",
  };
}

/** The filters as a query string, for links and the CSV download. */
export function auditFilterQuery(f: AuditFilters): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(f)) if (v) out[k] = v;
  return out;
}

function escapeLike(s: string): string {
  return s.replace(/[\\%_]/g, (c) => `\\${c}`);
}

function auditWhere(f: AuditFilters, dbOffset: number): SQL | undefined {
  const conds: SQL[] = [];
  if (f.q) {
    const pat = `%${escapeLike(f.q)}%`;
    conds.push(
      or(
        like(auditLog.action, pat),
        like(auditLog.entityName, pat),
        like(auditLog.entityId, pat),
        like(auditLog.ip, pat),
        like(userAccount.username, pat),
        sql`CAST(${auditLog.oldValue} AS CHAR) LIKE ${pat}`,
        sql`CAST(${auditLog.newValue} AS CHAR) LIKE ${pat}`,
      )!,
    );
  }
  if (f.person === "system") conds.push(isNull(auditLog.userId));
  else if (f.person) conds.push(eq(auditLog.userId, Number(f.person)));
  const area = auditAreaById(f.area);
  if (area) {
    const parts: SQL[] = area.actionPrefixes.map((p) => like(auditLog.action, `${escapeLike(p)}%`));
    if (area.entities.length) parts.push(inArray(auditLog.entityName, [...area.entities]));
    conds.push(or(...parts)!);
  }
  const from = f.from ? istDateToDbTime(f.from, "start", dbOffset) : null;
  const to = f.to ? istDateToDbTime(f.to, "end", dbOffset) : null;
  if (from) conds.push(gte(auditLog.occurredAt, from));
  if (to) conds.push(lte(auditLog.occurredAt, to));
  return conds.length ? and(...conds) : undefined;
}

export type AuditEntry = {
  logId: number;
  userId: number | null;
  username: string | null;
  action: string;
  entityName: string;
  entityId: string | null;
  oldValue: unknown;
  newValue: unknown;
  ip: string | null;
  occurredAt: string;
};

/** Entries matching the filters, newest first, with the total count. */
export async function loadAuditEntries(
  f: AuditFilters,
  dbOffset: number,
  page: { limit: number; offset: number },
): Promise<{ rows: AuditEntry[]; total: number }> {
  const where = auditWhere(f, dbOffset);
  const [rows, totals] = await Promise.all([
    db
      .select({
        logId: auditLog.logId,
        userId: auditLog.userId,
        username: userAccount.username,
        action: auditLog.action,
        entityName: auditLog.entityName,
        entityId: auditLog.entityId,
        oldValue: auditLog.oldValue,
        newValue: auditLog.newValue,
        ip: auditLog.ip,
        occurredAt: auditLog.occurredAt,
      })
      .from(auditLog)
      .leftJoin(userAccount, eq(auditLog.userId, userAccount.userId))
      .where(where)
      .orderBy(desc(auditLog.occurredAt), desc(auditLog.logId))
      .limit(page.limit)
      .offset(page.offset),
    db
      .select({ value: count() })
      .from(auditLog)
      .leftJoin(userAccount, eq(auditLog.userId, userAccount.userId))
      .where(where),
  ]);
  return { rows, total: Number(totals[0]?.value ?? 0) };
}

/** Everyone who appears in the log, for the Person filter. */
export async function listAuditPeople(): Promise<Array<{ userId: number; username: string }>> {
  const rows = await db
    .selectDistinct({ userId: userAccount.userId, username: userAccount.username })
    .from(auditLog)
    .innerJoin(userAccount, eq(auditLog.userId, userAccount.userId))
    .orderBy(asc(userAccount.username));
  return rows;
}
