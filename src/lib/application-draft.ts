/**
 * The structured parts of an admission application kept in
 * `admission_application.draft_data` (JSON) until admission copies them into
 * the student's docbook. Pure helpers, unit-tested.
 */

export type DraftAddress = {
  addressTypeId?: string;
  line1?: string;
  village?: string;
  postOffice?: string;
  district?: string;
  state?: string;
  pin?: string;
};

export type DraftGuardian = {
  name?: string;
  relationId?: string;
  phone?: string;
  email?: string;
  address?: string;
  isPrimary?: boolean;
};

export type DraftEducation = {
  levelId?: string;
  boardName?: string;
  schoolName?: string;
  yearOfPassing?: string;
  marksObtained?: string;
  marksTotal?: string;
  percentage?: string;
};

/** Pre-admission medical / vaccination entry; copied to STUDENT_HEALTH on admission. */
export type DraftHealth = {
  checkupTypeId?: string;
  checkupDate?: string;
  result?: string;
  remarks?: string;
  fileUrl?: string;
  recordedBy?: number;
  recordedAt?: string;
};

export type ApplicationDraft = {
  addresses?: DraftAddress[];
  guardians?: DraftGuardian[];
  previousEducation?: DraftEducation[];
  health?: DraftHealth[];
};

export type DraftKind = "addresses" | "guardians" | "previousEducation" | "health";

export const DRAFT_KINDS: readonly DraftKind[] = [
  "addresses",
  "guardians",
  "previousEducation",
  "health",
];

export function parseDraft(raw: unknown): ApplicationDraft {
  let value: unknown = raw;
  if (typeof raw === "string") {
    try {
      value = JSON.parse(raw);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const v = value as Record<string, unknown>;
  const list = <T>(x: unknown): T[] | undefined =>
    Array.isArray(x) ? (x.filter((i) => i && typeof i === "object") as T[]) : undefined;
  return {
    addresses: list<DraftAddress>(v.addresses),
    guardians: list<DraftGuardian>(v.guardians),
    previousEducation: list<DraftEducation>(v.previousEducation),
    health: list<DraftHealth>(v.health),
  };
}

const trimOrUndef = (s: unknown, max = 255): string | undefined => {
  const t = typeof s === "string" ? s.trim().slice(0, max) : "";
  return t ? t : undefined;
};

/**
 * Validate one new item. Returns the cleaned item, or an error message.
 */
export function cleanDraftItem(
  kind: DraftKind,
  input: Record<string, unknown>,
): { item: DraftAddress | DraftGuardian | DraftEducation | DraftHealth } | { error: string } {
  switch (kind) {
    case "addresses": {
      const item: DraftAddress = {
        addressTypeId: trimOrUndef(input.addressTypeId, 20),
        line1: trimOrUndef(input.line1),
        village: trimOrUndef(input.village),
        postOffice: trimOrUndef(input.postOffice),
        district: trimOrUndef(input.district),
        state: trimOrUndef(input.state),
        pin: trimOrUndef(input.pin, 10),
      };
      if (!item.line1 && !item.village && !item.district && !item.pin) {
        return { error: "Enter at least an address line, village, district or PIN." };
      }
      if (item.pin && !/^\d{6}$/.test(item.pin)) return { error: "PIN code must be 6 digits." };
      return { item };
    }
    case "guardians": {
      const item: DraftGuardian = {
        name: trimOrUndef(input.name),
        relationId: trimOrUndef(input.relationId, 20),
        phone: trimOrUndef(input.phone, 20),
        email: trimOrUndef(input.email),
        address: trimOrUndef(input.address, 500),
        isPrimary: input.isPrimary === true || input.isPrimary === "1" || input.isPrimary === "on",
      };
      if (!item.name) return { error: "Guardian name is required." };
      if (item.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(item.email)) {
        return { error: "Guardian email is not valid." };
      }
      return { item };
    }
    case "previousEducation": {
      const item: DraftEducation = {
        levelId: trimOrUndef(input.levelId, 20),
        boardName: trimOrUndef(input.boardName),
        schoolName: trimOrUndef(input.schoolName),
        yearOfPassing: trimOrUndef(input.yearOfPassing, 4),
        marksObtained: trimOrUndef(input.marksObtained, 10),
        marksTotal: trimOrUndef(input.marksTotal, 10),
        percentage: trimOrUndef(input.percentage, 6),
      };
      if (!item.schoolName) return { error: "School / college name is required." };
      if (item.yearOfPassing && !/^(19|20)\d{2}$/.test(item.yearOfPassing)) {
        return { error: "Year of passing must be a 4-digit year." };
      }
      const obt = item.marksObtained ? Number(item.marksObtained) : null;
      const tot = item.marksTotal ? Number(item.marksTotal) : null;
      if ((obt !== null && !Number.isFinite(obt)) || (tot !== null && !Number.isFinite(tot))) {
        return { error: "Marks must be numbers." };
      }
      if (obt !== null && tot !== null && (tot <= 0 || obt > tot)) {
        return { error: "Marks obtained cannot exceed total marks." };
      }
      if (item.percentage) {
        const pct = Number(item.percentage);
        if (!Number.isFinite(pct) || pct < 0 || pct > 100) {
          return { error: "Percentage must be between 0 and 100." };
        }
      }
      return { item };
    }
    case "health": {
      const item: DraftHealth = {
        checkupTypeId: trimOrUndef(input.checkupTypeId, 20),
        checkupDate: trimOrUndef(input.checkupDate, 10),
        result: trimOrUndef(input.result),
        remarks: trimOrUndef(input.remarks, 1000),
        fileUrl: trimOrUndef(input.fileUrl, 500),
      };
      if (!item.checkupTypeId) return { error: "Choose the checkup type." };
      if (item.checkupDate && !/^\d{4}-\d{2}-\d{2}$/.test(item.checkupDate)) {
        return { error: "Checkup date is not valid." };
      }
      if (!item.result && !item.remarks) return { error: "Enter the result or remarks." };
      return { item };
    }
  }
}

/** Append an item. A new primary guardian clears the flag on the others. */
export function addDraftItem(
  draft: ApplicationDraft,
  kind: DraftKind,
  item: DraftAddress | DraftGuardian | DraftEducation | DraftHealth,
): ApplicationDraft {
  const next: ApplicationDraft = { ...draft };
  if (kind === "guardians") {
    const g = item as DraftGuardian;
    const existing = (draft.guardians ?? []).map((x) =>
      g.isPrimary ? { ...x, isPrimary: false } : x,
    );
    const makePrimary = g.isPrimary || existing.length === 0;
    next.guardians = [...existing, { ...g, isPrimary: makePrimary }];
    return next;
  }
  const current = (draft[kind] ?? []) as unknown[];
  (next as Record<string, unknown>)[kind] = [...current, item];
  return next;
}

/** Remove the item at `index`. Removing the primary guardian promotes the first remaining one. */
export function removeDraftItem(
  draft: ApplicationDraft,
  kind: DraftKind,
  index: number,
): ApplicationDraft | null {
  const current = (draft[kind] ?? []) as unknown[];
  if (!Number.isInteger(index) || index < 0 || index >= current.length) return null;
  const remaining = current.filter((_, i) => i !== index);
  const next: ApplicationDraft = { ...draft };
  if (kind === "guardians") {
    const gs = remaining as DraftGuardian[];
    const hasPrimary = gs.some((g) => g.isPrimary);
    next.guardians = gs.map((g, i) => ({ ...g, isPrimary: hasPrimary ? g.isPrimary : i === 0 }));
    return next;
  }
  (next as Record<string, unknown>)[kind] = remaining;
  return next;
}

/** Field-level diff for audit logs: only keys whose values differ. */
export function diffFields<T extends Record<string, unknown>>(
  before: T,
  after: Partial<T>,
): { oldValue: Partial<T>; newValue: Partial<T> } {
  const oldValue: Partial<T> = {};
  const newValue: Partial<T> = {};
  for (const key of Object.keys(after) as (keyof T)[]) {
    const a = before[key] ?? null;
    const b = after[key] ?? null;
    if (String(a) !== String(b)) {
      oldValue[key] = a as T[keyof T];
      newValue[key] = b as T[keyof T];
    }
  }
  return { oldValue, newValue };
}
