/**
 * Pure rules for staff self-service qualifications (verified by the office)
 * and change requests for office-owned profile fields.
 */

export const QUALIFICATION_STATUSES = ["pending", "verified", "rejected"] as const;
export type QualificationStatus = (typeof QUALIFICATION_STATUSES)[number];

export const PROFILE_REQUEST_STATUSES = ["pending", "approved", "rejected", "withdrawn"] as const;
export type ProfileRequestStatus = (typeof PROFILE_REQUEST_STATUSES)[number];

/** Profile fields a staff member may propose a change to. */
export const PROFILE_REQUEST_FIELDS = {
  council_faculty_reg_no: { label: "State Nursing Council registration no." },
} as const;
export type ProfileRequestField = keyof typeof PROFILE_REQUEST_FIELDS;

export const MIN_QUALIFICATION_YEAR = 1950;

type Result<T> = { ok: true; value: T } | { ok: false; error: string };

export function validateQualificationInput(
  input: { degree: string; university: string; yearPassed: string },
  currentYear: number,
): Result<{ degree: string; university: string | null; yearPassed: number | null }> {
  const degree = input.degree.trim().replace(/\s+/g, " ");
  if (degree.length < 2) return { ok: false, error: "Enter the degree or course name." };
  if (degree.length > 200) return { ok: false, error: "Degree must be 200 characters or fewer." };

  const university = input.university.trim().replace(/\s+/g, " ");
  if (university.length > 255) {
    return { ok: false, error: "University must be 255 characters or fewer." };
  }

  const yearRaw = input.yearPassed.trim();
  let yearPassed: number | null = null;
  if (yearRaw) {
    const n = Number(yearRaw);
    if (!Number.isInteger(n) || n < MIN_QUALIFICATION_YEAR || n > currentYear) {
      return {
        ok: false,
        error: `Year passed must be between ${MIN_QUALIFICATION_YEAR} and ${currentYear}.`,
      };
    }
    yearPassed = n;
  }

  return { ok: true, value: { degree, university: university || null, yearPassed } };
}

/** A staff member may withdraw their own entry until the office has verified it. */
export function canOwnerRemoveQualification(status: string): boolean {
  return status !== "verified";
}

/** Only pending entries and requests are decided, and nobody decides their own. */
export function checkDecision(
  input: { status: string; ownerUserId: number | null; deciderUserId: number },
): string | null {
  if (input.status !== "pending") return "This has already been decided.";
  if (input.ownerUserId != null && input.ownerUserId === input.deciderUserId) {
    return "You cannot verify your own record. Ask another member of the office.";
  }
  return null;
}

export function validateRejectionReason(reason: string): Result<string> {
  const r = reason.trim();
  if (r.length < 5) return { ok: false, error: "Give a reason of at least 5 characters." };
  if (r.length > 500) return { ok: false, error: "Reason must be 500 characters or fewer." };
  return { ok: true, value: r };
}

const REG_NO_PATTERN = /^[A-Za-z0-9][A-Za-z0-9 ./\-]*$/;

/** Council registration numbers: letters, digits, space, dot, slash, hyphen. */
export function validateCouncilRegNo(
  raw: string,
  current: string | null,
): Result<string> {
  const value = raw.trim().replace(/\s+/g, " ");
  if (value.length < 3 || value.length > 100) {
    return { ok: false, error: "Registration number must be 3 to 100 characters." };
  }
  if (!REG_NO_PATTERN.test(value)) {
    return {
      ok: false,
      error: "Use only letters, digits, spaces, dots, slashes and hyphens.",
    };
  }
  if (current && current.trim().toLowerCase() === value.toLowerCase()) {
    return { ok: false, error: "That is already your registration number." };
  }
  return { ok: true, value };
}

/** Two council numbers are the same whatever their case and spacing. */
export function sameRegNo(a: string | null | undefined, b: string | null | undefined): boolean {
  const key = (v: string | null | undefined) => (v ?? "").replace(/\s+/g, "").toLowerCase();
  return key(a) !== "" && key(a) === key(b);
}

// ---- The office's list ---------------------------------------------------------

/** Qualifications and council number changes share one list, so their statuses share one name. */
export type VerificationStatus = "waiting" | "verified" | "rejected";
export type VerificationKind = "qualification" | "council";

export function verificationStatus(status: string): VerificationStatus | null {
  if (status === "pending") return "waiting";
  if (status === "verified" || status === "approved") return "verified";
  if (status === "rejected") return "rejected";
  // Withdrawn by the staff member: nothing for the office.
  return null;
}

export type VerificationFilters = { q: string; kind: VerificationKind | "" };

export function matchesVerification(
  x: { kind: VerificationKind; staffName: string; employeeCode: string; what: string; detail: string | null },
  f: VerificationFilters,
): boolean {
  if (f.kind && x.kind !== f.kind) return false;
  const needle = f.q.trim().toLowerCase();
  return !needle || [x.staffName, x.employeeCode, x.what, x.detail ?? ""].some((v) => v.toLowerCase().includes(needle));
}

/** Where a decision returns to: the list as it was (tab, search, page), and nowhere else. */
export function verificationsReturnTo(raw: unknown): string {
  const path = "/staff/verifications";
  return typeof raw === "string" && (raw === path || raw.startsWith(`${path}?`)) ? raw : path;
}
