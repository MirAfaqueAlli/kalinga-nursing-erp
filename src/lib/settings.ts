import { asc, eq } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import { systemSetting } from "@/db/schema";
import { recordAudit } from "@/lib/audit";

function normalizeJsonValue(raw: unknown): unknown {
  if (typeof raw === "string") {
    try {
      return JSON.parse(raw);
    } catch {
      return raw;
    }
  }
  return raw;
}

export async function getSetting<T>(key: string, defaultValue: T): Promise<T> {
  try {
    const rows = await db
      .select({ value: systemSetting.value })
      .from(systemSetting)
      .where(eq(systemSetting.key, key))
      .limit(1);

    if (rows.length === 0) return defaultValue;
    const val = normalizeJsonValue(rows[0].value);
    return (val === undefined || val === null ? defaultValue : val) as T;
  } catch {
    return defaultValue;
  }
}

export async function listSettings(moduleFilter?: string) {
  const rows = moduleFilter
    ? await db
        .select()
        .from(systemSetting)
        .where(eq(systemSetting.module, moduleFilter))
        .orderBy(asc(systemSetting.module), asc(systemSetting.key))
    : await db
        .select()
        .from(systemSetting)
        .orderBy(asc(systemSetting.module), asc(systemSetting.key));

  return rows.map((r) => ({
    ...r,
    value: normalizeJsonValue(r.value),
  }));
}

export type SettingChange = {
  key: string;
  value: unknown;
  description?: string | null;
  module?: string;
  actorUserId?: number | null;
};

export async function setSetting(params: SettingChange): Promise<void> {
  await withTransaction((tx) => setSettingIn(tx, params));
}

/** The same as part of a larger save. */
export async function setSettingIn(tx: Tx, params: SettingChange): Promise<void> {
  const existing = await tx
    .select()
    .from(systemSetting)
    .where(eq(systemSetting.key, params.key))
    .limit(1);

  if (existing.length > 0) {
    await tx
      .update(systemSetting)
      .set({
        value: params.value as never,
        ...(params.description !== undefined ? { description: params.description } : {}),
        ...(params.module !== undefined ? { module: params.module } : {}),
      })
      .where(eq(systemSetting.settingId, existing[0].settingId));

    await recordAudit(
      {
        userId: params.actorUserId ?? null,
        action: "setting.update",
        entityName: "system_setting",
        entityId: params.key,
        oldValue: { value: normalizeJsonValue(existing[0].value) },
        newValue: { value: params.value },
      },
      tx,
    );
  } else {
    await tx.insert(systemSetting).values({
      key: params.key,
      value: params.value as never,
      description: params.description ?? null,
      module: params.module ?? (params.key.split(".")[0] || "core"),
    });

    await recordAudit(
      {
        userId: params.actorUserId ?? null,
        action: "setting.create",
        entityName: "system_setting",
        entityId: params.key,
        newValue: { value: params.value, module: params.module ?? "core" },
      },
      tx,
    );
  }
}
