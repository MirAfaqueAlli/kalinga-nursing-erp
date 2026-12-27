import { and, asc, eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { masterType, masterValue } from "@/db/schema";
import { DEFAULT_REQUIRED_DOCS, docCodesNeededForAdmission } from "@/lib/admission-rules";
import { getSetting } from "@/lib/settings";

export type MasterValueDTO = {
  valueId: number;
  masterTypeId: number;
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
  extra: Record<string, unknown> | null;
};

export const GENDER_OPTIONS = ["Female", "Male", "Other"] as const;

export function parseExtra(raw: unknown): Record<string, unknown> | null {
  if (!raw) return null;
  if (typeof raw === "string") {
    try {
      const parsed = JSON.parse(raw);
      return parsed && typeof parsed === "object" ? (parsed as Record<string, unknown>) : null;
    } catch {
      return null;
    }
  }
  return typeof raw === "object" ? (raw as Record<string, unknown>) : null;
}

export async function getMaster(
  typeCode: string,
  options?: { includeInactive?: boolean },
): Promise<MasterValueDTO[]> {
  const typeRows = await db
    .select({ masterTypeId: masterType.masterTypeId })
    .from(masterType)
    .where(eq(masterType.code, typeCode))
    .limit(1);

  if (typeRows.length === 0) return [];
  const masterTypeId = typeRows[0].masterTypeId;

  const whereClause = options?.includeInactive
    ? eq(masterValue.masterTypeId, masterTypeId)
    : and(eq(masterValue.masterTypeId, masterTypeId), eq(masterValue.isActive, 1));

  const rows = await db
    .select()
    .from(masterValue)
    .where(whereClause)
    .orderBy(asc(masterValue.sortOrder), asc(masterValue.label));

  return rows.map((r) => ({
    valueId: r.valueId,
    masterTypeId: r.masterTypeId,
    code: r.code,
    label: r.label,
    sortOrder: r.sortOrder,
    isActive: r.isActive === 1,
    extra: parseExtra(r.extra),
  }));
}

export async function getMasterValue(
  typeCode: string,
  code: string,
  options?: { includeInactive?: boolean },
): Promise<MasterValueDTO | null> {
  const typeRows = await db
    .select({ masterTypeId: masterType.masterTypeId })
    .from(masterType)
    .where(eq(masterType.code, typeCode))
    .limit(1);

  if (typeRows.length === 0) return null;

  const baseCond = and(
    eq(masterValue.masterTypeId, typeRows[0].masterTypeId),
    eq(masterValue.code, code),
  );
  const whereClause = options?.includeInactive
    ? baseCond
    : and(baseCond, eq(masterValue.isActive, 1));

  const rows = await db.select().from(masterValue).where(whereClause).limit(1);
  if (rows.length === 0) return null;
  const r = rows[0];
  return {
    valueId: r.valueId,
    masterTypeId: r.masterTypeId,
    code: r.code,
    label: r.label,
    sortOrder: r.sortOrder,
    isActive: r.isActive === 1,
    extra: parseExtra(r.extra),
  };
}

export async function listMasterTypesWithCounts() {
  return db
    .select({
      masterTypeId: masterType.masterTypeId,
      code: masterType.code,
      name: masterType.name,
      description: masterType.description,
      isSystem: masterType.isSystem,
      valueCount: sql<number>`count(${masterValue.valueId})`,
      activeCount: sql<number>`coalesce(sum(case when ${masterValue.isActive} = 1 then 1 else 0 end), 0)`,
    })
    .from(masterType)
    .leftJoin(masterValue, eq(masterType.masterTypeId, masterValue.masterTypeId))
    .groupBy(masterType.masterTypeId)
    .orderBy(asc(masterType.name));
}

export async function listAllMasterValuesGrouped(): Promise<
  Record<number, MasterValueDTO[]>
> {
  const rows = await db
    .select()
    .from(masterValue)
    .orderBy(asc(masterValue.sortOrder), asc(masterValue.label));

  const grouped: Record<number, MasterValueDTO[]> = {};
  for (const r of rows) {
    const list = grouped[r.masterTypeId] ?? [];
    list.push({
      valueId: r.valueId,
      masterTypeId: r.masterTypeId,
      code: r.code,
      label: r.label,
      sortOrder: r.sortOrder,
      isActive: r.isActive === 1,
      extra: parseExtra(r.extra),
    });
    grouped[r.masterTypeId] = list;
  }
  return grouped;
}

/** Active blood group labels for dropdowns (the blood_group master). */
export async function getBloodGroupOptions(): Promise<string[]> {
  return (await getMaster("blood_group")).map((v) => v.label);
}

/**
 * Checks a submitted blood group against the blood_group master. Empty means
 * not given. Returns the label to store and its master value id.
 */
export async function resolveBloodGroup(
  raw: unknown,
): Promise<{ ok: true; bloodGroup: string | null; bloodGroupId: number | null } | { ok: false; error: string }> {
  const value = typeof raw === "string" ? raw.trim() : "";
  if (!value) return { ok: true, bloodGroup: null, bloodGroupId: null };
  const match = (await getMaster("blood_group")).find((v) => v.label === value);
  if (!match) return { ok: false, error: "Choose a blood group from the list." };
  return { ok: true, bloodGroup: match.label, bloodGroupId: match.valueId };
}

/** Document type codes that admission needs, so the Masters page won't hide them. */
export async function documentTypesNeededForAdmission(): Promise<Set<string>> {
  const [config, docs] = await Promise.all([
    getSetting<unknown>("admissions.required_documents_by_programme", DEFAULT_REQUIRED_DOCS),
    getMaster("document_type"),
  ]);
  return docCodesNeededForAdmission(
    config,
    docs.map((d) => d.code),
  );
}
