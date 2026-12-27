import { headers } from "next/headers";

import type { Tx } from "@/db";
import { auditLog } from "@/db/schema";

export type AuditInput = {
  userId?: number | null;
  action: string;
  entityName: string;
  entityId?: string | number | null;
  oldValue?: unknown;
  newValue?: unknown;
  ip?: string | null;
};

async function resolveClientIp(): Promise<string | null> {
  try {
    const hdrs = await headers();
    const xff = hdrs.get("x-forwarded-for");
    if (xff) {
      const first = xff.split(",")[0]?.trim();
      if (first) return first.slice(0, 45);
    }
    const realIp = hdrs.get("x-real-ip")?.trim();
    if (realIp) return realIp.slice(0, 45);
    return null;
  } catch {
    return null;
  }
}

export function toAuditValues(input: AuditInput) {
  return {
    userId: input.userId ?? null,
    action: input.action,
    entityName: input.entityName,
    entityId: input.entityId == null ? null : String(input.entityId),
    oldValue: input.oldValue as never,
    newValue: input.newValue as never,
    ip: input.ip ?? null,
  };
}

export async function recordAudit(
  input: AuditInput,
  tx?: Tx,
): Promise<void> {
  const ip = input.ip === undefined ? await resolveClientIp() : input.ip;
  const values = toAuditValues({ ...input, ip });
  if (tx) {
    await tx.insert(auditLog).values(values);
  } else {
    const { db } = await import("@/db");
    await db.insert(auditLog).values(values);
  }
}

export async function audit(
  params: {
    action: string;
    entity: string;
    id?: string | number | null;
    old?: unknown;
    new?: unknown;
    userId?: number | null;
    ip?: string | null;
  },
  tx?: Tx,
): Promise<void> {
  await recordAudit(
    {
      userId: params.userId ?? null,
      action: params.action,
      entityName: params.entity,
      entityId: params.id ?? null,
      oldValue: params.old,
      newValue: params.new,
      ip: params.ip,
    },
    tx,
  );
}
