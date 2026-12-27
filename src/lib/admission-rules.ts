/**
 * Pure admission-flow rules (no database access). Used by the admissions
 * server actions and pages, and unit-tested in __tests__/admission-rules.test.ts.
 */

export type ApplicationStatus =
  | "applied"
  | "shortlisted"
  | "waitlisted"
  | "approved"
  | "rejected"
  | "admitted";

/** Statuses an officer may set by hand. "admitted" comes only from admitStudent. */
export const MANUAL_STATUSES = ["applied", "shortlisted", "waitlisted", "approved", "rejected"] as const;

/**
 * Applications the office can admit (documents must still be ready).
 * Rejected and already-admitted applications cannot be admitted.
 */
export const ADMITTABLE_STATUSES: readonly string[] = ["applied", "shortlisted", "waitlisted", "approved"];

export function canAdmitFromStatus(status: string): boolean {
  return ADMITTABLE_STATUSES.includes(status);
}

/**
 * Validate a manual status change. Returns an error message, or null when the
 * change is allowed. Admitted is final.
 */
export function validateStatusChange(from: string, to: string): string | null {
  if (!(MANUAL_STATUSES as readonly string[]).includes(to)) {
    return "Invalid application status.";
  }
  if (from === "admitted") {
    return "This application has already been admitted; its status can no longer change.";
  }
  return null;
}

// ---- Required documents -------------------------------------------------------

/**
 * One requirement: a document type code, or a list of alternative codes where
 * any one satisfies it (e.g. ["aadhaar", "id_proof"]).
 */
export type DocRequirement = string | string[];

/** Setting shape: `{ "default": [...], "<programmeId>": [...] }`. */
export type RequiredDocsConfig = Record<string, DocRequirement[]>;

export const DEFAULT_REQUIRED_DOCS: RequiredDocsConfig = {
  default: ["marksheet_10", "marksheet_12", ["aadhaar", "id_proof"]],
};

/** Requirements for a programme: its own entry if present, else "default". */
export function resolveRequiredDocs(
  config: unknown,
  programmeId: number,
): DocRequirement[] {
  if (!config || typeof config !== "object" || Array.isArray(config)) return [];
  const map = config as Record<string, unknown>;
  const pick = map[String(programmeId)] ?? map.default;
  if (!Array.isArray(pick)) return [];
  return pick.filter(
    (r): r is DocRequirement =>
      typeof r === "string" ||
      (Array.isArray(r) && r.length > 0 && r.every((c) => typeof c === "string")),
  );
}

/**
 * Document type codes that can't be hidden because admission needs them: any
 * code required on its own, in any programme's list, and the last active
 * option left in a "one of these" group.
 */
export function docCodesNeededForAdmission(
  config: unknown,
  activeCodes: Iterable<string>,
): Set<string> {
  const active = new Set(activeCodes);
  const needed = new Set<string>();
  if (!config || typeof config !== "object" || Array.isArray(config)) return needed;
  for (const list of Object.values(config as Record<string, unknown>)) {
    if (!Array.isArray(list)) continue;
    for (const r of list) {
      if (typeof r === "string") needed.add(r);
      else if (Array.isArray(r)) {
        const left = r.filter((c): c is string => typeof c === "string" && active.has(c));
        if (left.length === 1) needed.add(left[0]);
      }
    }
  }
  return needed;
}

export type ApplicationDocState = {
  /** document_type master code, if known */
  code: string | null;
  verified: boolean;
};

export type DocReadiness = {
  /** Requirements with no document at all. */
  missing: string[][];
  /** Requirements that have a document, but none verified yet. */
  unverifiedRequired: string[][];
  /** Count of active documents (any type) not yet verified. */
  pendingCount: number;
  ready: boolean;
};

/**
 * Admission needs every required document present and verified, and no
 * uploaded document left unverified (the officer verifies each one).
 */
export function checkDocumentReadiness(
  requirements: DocRequirement[],
  docs: ApplicationDocState[],
): DocReadiness {
  const missing: string[][] = [];
  const unverifiedRequired: string[][] = [];
  for (const req of requirements) {
    const codes = Array.isArray(req) ? req : [req];
    const matching = docs.filter((d) => d.code && codes.includes(d.code));
    if (matching.length === 0) missing.push(codes);
    else if (!matching.some((d) => d.verified)) unverifiedRequired.push(codes);
  }
  const pendingCount = docs.filter((d) => !d.verified).length;
  return {
    missing,
    unverifiedRequired,
    pendingCount,
    ready: missing.length === 0 && unverifiedRequired.length === 0 && pendingCount === 0,
  };
}

// ---- Duplicate applicants --------------------------------------------------------

export function normaliseName(name: string | null | undefined): string {
  return (name ?? "").toLowerCase().replace(/[^a-z\s]/g, " ").replace(/\s+/g, " ").trim();
}

/** Last 10 digits of a phone number, or "" if fewer than 10 digits. */
export function phoneKey(phone: string | null | undefined): string {
  const digits = (phone ?? "").replace(/\D/g, "");
  return digits.length >= 10 ? digits.slice(-10) : "";
}

export type ApplicantIdentity = {
  name: string | null | undefined;
  dob: string | null | undefined;
  phone: string | null | undefined;
};

/**
 * Same person: same name and (same date of birth or same phone). A shared
 * phone alone is not enough, since siblings often share a parent's number.
 */
export function isSameApplicant(a: ApplicantIdentity, b: ApplicantIdentity): boolean {
  const nameA = normaliseName(a.name);
  if (!nameA || nameA !== normaliseName(b.name)) return false;
  const dobMatch = Boolean(a.dob) && a.dob === b.dob;
  const phoneA = phoneKey(a.phone);
  const phoneMatch = Boolean(phoneA) && phoneA === phoneKey(b.phone);
  return dobMatch || phoneMatch;
}
