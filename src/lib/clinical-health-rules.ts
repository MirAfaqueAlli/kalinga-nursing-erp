/**
 * Pure rules for C16c health and vaccination clearance: whether a student's
 * checkups and vaccinations (`student_health`) meet what the college requires
 * before a clinical posting. No DB access — unit tested in
 * `__tests__/clinical-health-rules.test.ts`.
 *
 * What is required is set on the `checkup_type` master. A value takes part in
 * clearance when its extra JSON has `"clearance_required": true`; it may also
 * set `"doses_required"` (default 1) and `"valid_months"` (empty = does not
 * expire). Example: `{"clearance_required": true, "doses_required": 3}`.
 */

import { isIsoDate, toIsoDatePart } from "@/lib/clinical-rules";
import { addDaysIso } from "@/lib/clinical-training-rules";

// ---- Record outcomes -----------------------------------------------------------

export const HEALTH_OUTCOMES = ["satisfactory", "unsatisfactory", "pending"] as const;
export type HealthOutcome = (typeof HEALTH_OUTCOMES)[number];

export const HEALTH_OUTCOME_LABELS: Record<HealthOutcome, string> = {
  satisfactory: "Satisfactory (fit / dose given)",
  unsatisfactory: "Not satisfactory (unfit / not protected)",
  pending: "Result awaited",
};

export const HEALTH_OUTCOME_SHORT: Record<HealthOutcome, string> = {
  satisfactory: "Satisfactory",
  unsatisfactory: "Not satisfactory",
  pending: "Result awaited",
};

export function isHealthOutcome(value: string): value is HealthOutcome {
  return (HEALTH_OUTCOMES as readonly string[]).includes(value);
}

// ---- Clearance mode --------------------------------------------------------------

/** `block`: uncleared students cannot be posted without an override; `warn`: posted with a warning; `off`: not checked. */
export const CLEARANCE_MODES = ["block", "warn", "off"] as const;
export type ClearanceMode = (typeof CLEARANCE_MODES)[number];

export function toClearanceMode(value: unknown): ClearanceMode {
  const v = String(value ?? "").trim().toLowerCase();
  return (CLEARANCE_MODES as readonly string[]).includes(v) ? (v as ClearanceMode) : "block";
}

// ---- Requirements ----------------------------------------------------------------

export type HealthRequirement = {
  valueId: number;
  code: string;
  label: string;
  dosesRequired: number;
  /** Months a record stays valid from its date; null = does not expire. */
  validMonths: number | null;
};

function positiveInt(value: unknown, max: number): number | null {
  const n = typeof value === "string" && value.trim() !== "" ? Number(value) : value;
  return typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= max ? n : null;
}

/** The clearance requirement a `checkup_type` master value sets, or null when it is not required. */
export function requirementFromMaster(value: {
  valueId: number;
  code: string;
  label: string;
  extra: Record<string, unknown> | null;
}): HealthRequirement | null {
  const extra = value.extra ?? {};
  const flag = extra.clearance_required;
  if (!(flag === true || flag === 1 || flag === "true")) return null;
  return {
    valueId: value.valueId,
    code: value.code,
    label: value.label,
    dosesRequired: positiveInt(extra.doses_required, 20) ?? 1,
    validMonths: positiveInt(extra.valid_months, 600),
  };
}

// ---- Dates -------------------------------------------------------------------------

function indiaDate(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

/** The last day a record dated `fromIso` is valid when it lasts `months` months (15/01/2026 + 12 → 14/01/2027). */
export function validUntilFrom(fromIso: string, months: number): string {
  const [y, m, d] = fromIso.split("-").map(Number);
  const total = m - 1 + months;
  const year = y + Math.floor(total / 12);
  const month = (total % 12) + 1;
  const lastDay = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const day = Math.min(d, lastDay);
  const iso = `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
  return addDaysIso(iso, -1);
}

// ---- Evaluation ---------------------------------------------------------------------

export type HealthRecordLite = {
  checkupTypeId: number | null;
  checkupDate: string | null;
  outcome: string;
  validUntil: string | null;
};

export type RequirementState =
  | "cleared"
  | "expiring"
  | "missing"
  | "incomplete"
  | "expired"
  | "pending"
  | "unsatisfactory";

export type RequirementStatus = {
  valueId: number;
  code: string;
  label: string;
  state: RequirementState;
  dosesDone: number;
  dosesRequired: number;
  /** Last day the requirement is met; null when it does not expire or is not met. */
  validUntil: string | null;
  /** Short text for a table cell, e.g. "2 of 3 doses" or "Valid till 14/01/2027". */
  text: string;
};

export type ClearanceResult = {
  cleared: boolean;
  items: RequirementStatus[];
  /** Why the student is not cleared, one line per requirement. */
  issues: string[];
  /** Cleared, but something runs out before `untilIso`. */
  warnings: string[];
};

const MET: readonly RequirementState[] = ["cleared", "expiring"];

export function isRequirementMet(state: RequirementState): boolean {
  return MET.includes(state);
}

/**
 * Checks a student's active health records against the requirements, as of
 * `asOfIso` (the day the student would start). With `untilIso` (the posting's
 * last day) a record that runs out on the way is flagged "expiring" — still
 * cleared, but warned. Records dated after `asOfIso` are ignored; records on
 * the same date keep the caller's order (oldest entry first).
 */
export function evaluateClearance(
  requirements: readonly HealthRequirement[],
  records: readonly HealthRecordLite[],
  asOfIso: string,
  untilIso?: string | null,
): ClearanceResult {
  const items: RequirementStatus[] = [];
  const issues: string[] = [];
  const warnings: string[] = [];

  for (const req of requirements) {
    const mine = records
      .filter((r) => r.checkupTypeId === req.valueId)
      .map((r) => ({ ...r, date: toIsoDatePart(r.checkupDate) }))
      .filter((r): r is typeof r & { date: string } => isIsoDate(r.date) && r.date <= asOfIso)
      .sort((a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0));
    const satisfactory = mine.filter((r) => r.outcome === "satisfactory");
    const latest = mine[mine.length - 1];
    const latestOk = satisfactory[satisfactory.length - 1];
    const dosesDone = satisfactory.length;

    let state: RequirementState;
    let text: string;
    let validUntil: string | null = null;
    const doseText = req.dosesRequired > 1 ? `${dosesDone} of ${req.dosesRequired} doses` : null;

    if (mine.length === 0) {
      state = "missing";
      text = "Not recorded";
    } else if (latest.outcome === "unsatisfactory") {
      // The latest record decides: an unfit report, or a titre showing no protection, undoes earlier ones until a newer satisfactory record.
      state = "unsatisfactory";
      text = `Not satisfactory on ${indiaDate(latest.date)}`;
    } else if (latest.outcome === "pending" && dosesDone < req.dosesRequired) {
      state = "pending";
      text = doseText ? `${doseText}; result awaited` : "Result awaited";
    } else if (dosesDone < req.dosesRequired) {
      state = dosesDone === 0 ? "missing" : "incomplete";
      text = doseText ?? "Not recorded";
    } else {
      const explicit = toIsoDatePart(latestOk.validUntil);
      validUntil = isIsoDate(explicit)
        ? explicit
        : req.validMonths
          ? validUntilFrom(latestOk.date, req.validMonths)
          : null;
      if (validUntil && validUntil < asOfIso) {
        state = "expired";
        text = `Expired ${indiaDate(validUntil)}`;
      } else if (validUntil && untilIso && validUntil < untilIso) {
        state = "expiring";
        text = `Expires ${indiaDate(validUntil)}`;
      } else {
        state = "cleared";
        text = validUntil ? `Valid till ${indiaDate(validUntil)}` : doseText ?? "Done";
      }
    }

    items.push({
      valueId: req.valueId,
      code: req.code,
      label: req.label,
      state,
      dosesDone,
      dosesRequired: req.dosesRequired,
      validUntil,
      text,
    });

    if (state === "expiring") {
      warnings.push(`${req.label} expires on ${indiaDate(validUntil!)}, before the posting ends`);
    } else if (!isRequirementMet(state)) {
      issues.push(
        state === "missing"
          ? `${req.label}: not recorded`
          : state === "incomplete"
            ? `${req.label}: ${doseText}`
            : `${req.label}: ${text.charAt(0).toLowerCase()}${text.slice(1)}`,
      );
    }
  }

  return { cleared: issues.length === 0, items, issues, warnings };
}

/** The day clearance is checked for a posting: its first day, or today when it has already begun. */
export function clearanceAsOf(postingStartIso: string, todayIso: string): string {
  return postingStartIso > todayIso ? postingStartIso : todayIso;
}

// ---- Recording ------------------------------------------------------------------------

/** Validation for a health record entered for clearance; null when it is fine. */
export function healthRecordError(params: {
  checkupDate: string | null;
  outcome: string;
  validUntil: string | null;
  todayIso: string;
  dateRequired: boolean;
}): string | null {
  const { checkupDate, outcome, validUntil, todayIso } = params;
  if (!isHealthOutcome(outcome)) return "Choose an outcome.";
  if (!checkupDate && params.dateRequired) return "Enter the date of the dose or checkup.";
  if (checkupDate && !isIsoDate(checkupDate)) return "Enter a valid date.";
  if (checkupDate && checkupDate > todayIso) return "The date cannot be in the future.";
  if (validUntil && !isIsoDate(validUntil)) return "Enter a valid 'valid until' date.";
  if (validUntil && checkupDate && validUntil < checkupDate) {
    return "'Valid until' cannot be before the date of the record.";
  }
  return null;
}

/** "Asha is not health-cleared — Hepatitis B vaccination: 1 of 3 doses; Medical fitness certificate: not recorded." */
export function clearanceProblem(name: string, issues: readonly string[]): string {
  return `${name} is not health-cleared — ${issues.join("; ")}.`;
}
