/**
 * Pure helpers for C16a clinical setup (hospitals, MoU validity, areas,
 * procedures). No DB access — unit tested in `__tests__/clinical-rules.test.ts`.
 */

const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

export type MouStatus = "no_mou" | "not_started" | "active" | "expiring" | "expired";

export type MouStatusResult = {
  status: MouStatus;
  /** Days left until `mouValidTill` (negative once expired); null when no end date. */
  daysLeft: number | null;
  label: string;
};

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

export function isIsoDate(value: string | null | undefined): value is string {
  if (!value || !ISO_DATE_RE.test(value)) return false;
  const [y, m, d] = value.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return (
    dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d
  );
}

/**
 * MySQL DATE columns can come back as `YYYY-MM-DD` or a full timestamp string
 * depending on driver settings; normalise to the date part.
 */
export function toIsoDatePart(value: string | null | undefined): string | null {
  if (!value) return null;
  const part = String(value).slice(0, 10);
  return isIsoDate(part) ? part : null;
}

/**
 * Validates MoU dates: both optional, but when both are given the end date must
 * be on or after the start date. Returns an error message or null.
 */
export function validateMouDates(
  startIso: string | null | undefined,
  endIso: string | null | undefined,
): string | null {
  if (startIso && !isIsoDate(startIso)) return "MoU start date is not a valid date.";
  if (endIso && !isIsoDate(endIso)) return "MoU valid-till date is not a valid date.";
  if (startIso && endIso && dayNumber(endIso) < dayNumber(startIso)) {
    return "MoU valid-till date must be on or after the MoU start date.";
  }
  return null;
}

/**
 * Classifies a hospital MoU on `todayIso`:
 * - `no_mou`      no end date recorded
 * - `not_started` start date in the future
 * - `expired`     end date before today
 * - `expiring`    ends within `warningDays` (inclusive)
 * - `active`      otherwise
 */
export function computeMouStatus(
  startIso: string | null | undefined,
  endIso: string | null | undefined,
  todayIso: string,
  warningDays = 60,
): MouStatusResult {
  const start = toIsoDatePart(startIso);
  const end = toIsoDatePart(endIso);
  if (!end) return { status: "no_mou", daysLeft: null, label: "No MoU recorded" };

  const today = dayNumber(todayIso);
  const daysLeft = dayNumber(end) - today;

  if (start && dayNumber(start) > today) {
    return { status: "not_started", daysLeft, label: "MoU not yet started" };
  }
  if (daysLeft < 0) {
    return {
      status: "expired",
      daysLeft,
      label: `Expired ${Math.abs(daysLeft)} day${Math.abs(daysLeft) === 1 ? "" : "s"} ago`,
    };
  }
  if (daysLeft <= Math.max(0, warningDays)) {
    return {
      status: "expiring",
      daysLeft,
      label: daysLeft === 0 ? "Expires today" : `Expires in ${daysLeft} day${daysLeft === 1 ? "" : "s"}`,
    };
  }
  return { status: "active", daysLeft, label: "Active" };
}

/** A hospital can host postings only while it is active and its MoU is in force. */
export function isMouUsableForPostings(status: MouStatus): boolean {
  return status === "active" || status === "expiring";
}

/** Total student capacity across active clinical areas. */
export function sumActiveCapacity(
  areas: ReadonlyArray<{ studentCapacity: number; isActive: number }>,
): number {
  return areas.reduce((sum, a) => (a.isActive === 1 ? sum + a.studentCapacity : sum), 0);
}

/** Case-insensitive, whitespace-normalised key used to detect duplicate names. */
export function normaliseNameKey(name: string): string {
  return name.trim().replace(/\s+/g, " ").toLowerCase();
}
