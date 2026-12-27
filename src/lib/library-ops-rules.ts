/**
 * Pure rules for the periodic library work: damage charges, membership renewal,
 * stock verification and reading lists. No database access; unit-tested.
 */
import { addDays, isValidAccessionNo, lostBookChargePaise } from "@/lib/library-rules";

// ---- Damage charges ----------------------------------------------------------

export const DAMAGE_CHARGE_KINDS = ["none", "amount", "replacement"] as const;
export type DamageChargeKind = (typeof DAMAGE_CHARGE_KINDS)[number];

export function isDamageChargeKind(v: string): v is DamageChargeKind {
  return (DAMAGE_CHARGE_KINDS as readonly string[]).includes(v);
}

/**
 * What to charge for a copy returned damaged: nothing, a repair amount the librarian
 * enters, or the replacement price (the copy's price, else the lost-book charge).
 */
export function damageChargePaise(
  kind: DamageChargeKind,
  amountRupees: number | null,
  copyPrice: string | number | null | undefined,
  lostDefaultRupees: number,
): { paise: number; error: string | null } {
  if (kind === "none") return { paise: 0, error: null };
  if (kind === "replacement") return { paise: lostBookChargePaise(copyPrice, lostDefaultRupees), error: null };
  if (amountRupees === null || !Number.isFinite(amountRupees) || amountRupees <= 0) {
    return { paise: 0, error: "Enter the repair charge in rupees." };
  }
  const paise = Math.round(amountRupees * 100);
  const cap = lostBookChargePaise(copyPrice, lostDefaultRupees);
  if (paise > cap) return { paise: 0, error: `A repair charge cannot be more than the replacement price (₹${(cap / 100).toFixed(2)}).` };
  return { paise, error: null };
}

// ---- Membership --------------------------------------------------------------

export type MembershipState = "no_expiry" | "active" | "expiring" | "expired";

export function membershipState(validTill: string | null, todayIso: string, warnDays: number): MembershipState {
  if (!validTill) return "no_expiry";
  if (validTill < todayIso) return "expired";
  if (validTill <= addDays(todayIso, warnDays)) return "expiring";
  return "active";
}

export const MEMBERSHIP_STATE_LABELS: Record<MembershipState, string> = {
  no_expiry: "No expiry",
  active: "Valid",
  expiring: "Expiring soon",
  expired: "Expired",
};

/** valid_till for a new member under the `library.membership_validity` setting. */
export function defaultValidTill(setting: unknown, currentAyEnd: string | null, todayIso: string): string | null {
  if (setting === "none") return null;
  // "academic_year_end" (default): only if the current year has an end date still ahead.
  return currentAyEnd && currentAyEnd >= todayIso ? currentAyEnd : null;
}

/** Why a member is left out of a bulk renewal, or null when they are renewed. */
export function bulkRenewSkipReason(
  m: { status: string; validTill: string | null; eligible: boolean },
  newValidTill: string,
): string | null {
  if (m.status !== "active") return "blocked";
  if (!m.eligible) return "left";
  if (m.validTill === null) return "no_expiry";
  if (m.validTill >= newValidTill) return "already_valid";
  return null;
}

// ---- Stock verification ------------------------------------------------------

/** Accession numbers from scanner input or a pasted list: one per line, comma or space separated. */
export function parseAccessionList(text: string): { numbers: string[]; invalid: string[] } {
  const seen = new Set<string>();
  const numbers: string[] = [];
  const invalid: string[] = [];
  for (const raw of text.split(/[\s,;]+/)) {
    const v = raw.trim();
    if (!v) continue;
    if (!isValidAccessionNo(v)) {
      invalid.push(v);
      continue;
    }
    const key = v.toUpperCase();
    if (seen.has(key)) continue;
    seen.add(key);
    numbers.push(v);
  }
  return { numbers, invalid };
}

export type VerificationScope = { categoryId: number | null; rack: string | null };

export function inVerificationScope(copy: { categoryId: number; rackLocation: string | null }, scope: VerificationScope): boolean {
  if (scope.categoryId && copy.categoryId !== scope.categoryId) return false;
  if (scope.rack) {
    const rack = (copy.rackLocation ?? "").trim().toUpperCase();
    if (!rack.startsWith(scope.rack.trim().toUpperCase())) return false;
  }
  return true;
}

/** Copy statuses that mean the book should be physically on a shelf (or the hold shelf). */
export const SHELF_STATUSES = ["available", "on_hold", "damaged"] as const;
export function isShelfStatus(status: string): boolean {
  return (SHELF_STATUSES as readonly string[]).includes(status);
}

export type VerificationCopy = {
  copyId: number;
  accessionNo: string;
  status: string;
  categoryId: number;
  rackLocation: string | null;
};

export type VerificationResult = {
  /** Should be on the shelf and was scanned. */
  found: number[];
  /** Should be on the shelf but was not scanned. */
  missing: number[];
  /** On loan and not scanned: accounted for. */
  onLoan: number[];
  /** Scanned although the system says it is on loan. */
  scannedOnLoan: number[];
  /** Scanned although marked lost or withdrawn. */
  scannedWrittenOff: number[];
  /** Scanned, on the shelf, but outside this verification's category / rack. */
  outOfScope: number[];
  /** Accession numbers with no copy. */
  unknown: string[];
};

export function classifyVerification(
  copies: VerificationCopy[],
  scans: Array<{ accessionNo: string; copyId: number | null }>,
  scope: VerificationScope,
): VerificationResult {
  const scanned = new Set(scans.filter((s) => s.copyId !== null).map((s) => s.copyId as number));
  const r: VerificationResult = { found: [], missing: [], onLoan: [], scannedOnLoan: [], scannedWrittenOff: [], outOfScope: [], unknown: [] };
  for (const s of scans) if (s.copyId === null) r.unknown.push(s.accessionNo);
  for (const c of copies) {
    const isScanned = scanned.has(c.copyId);
    const inScope = inVerificationScope(c, scope);
    if (c.status === "issued") {
      if (isScanned) r.scannedOnLoan.push(c.copyId);
      else if (inScope) r.onLoan.push(c.copyId);
    } else if (c.status === "lost" || c.status === "withdrawn") {
      if (isScanned) r.scannedWrittenOff.push(c.copyId);
    } else if (isShelfStatus(c.status)) {
      if (isScanned) (inScope ? r.found : r.outOfScope).push(c.copyId);
      else if (inScope) r.missing.push(c.copyId);
    }
  }
  return r;
}

/**
 * Copies to mark lost when closing with "mark missing copies lost": missing copies that are
 * on the open shelf or set aside damaged. Held copies are left alone (cancel the hold first).
 */
export function copiesToMarkLost(missing: number[], copies: VerificationCopy[]): number[] {
  const byId = new Map(copies.map((c) => [c.copyId, c]));
  return missing.filter((id) => {
    const s = byId.get(id)?.status;
    return s === "available" || s === "damaged";
  });
}

// ---- Reading lists -----------------------------------------------------------

export const READING_KINDS = ["required", "recommended"] as const;
export type ReadingKind = (typeof READING_KINDS)[number];
export function isReadingKind(v: string): v is ReadingKind {
  return (READING_KINDS as readonly string[]).includes(v);
}
export const READING_KIND_LABELS: Record<ReadingKind, string> = { required: "Required", recommended: "Recommended" };
