/**
 * Pure rules for a staff member's service: leaving, council registration
 * dates, experience and the papers on their record (migration 59).
 */
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";

type Choice = { value: string; label: string };

export const LEAVING_REASONS: readonly Choice[] = [
  { value: "resigned", label: "Resigned" },
  { value: "retired", label: "Retired" },
  { value: "contract_ended", label: "Contract ended" },
  { value: "transferred", label: "Transferred" },
  { value: "ended_by_college", label: "Ended by the college" },
  { value: "died", label: "Passed away" },
  { value: "other", label: "Other" },
];

export const STAFF_DOC_TYPES: readonly Choice[] = [
  { value: "appointment_letter", label: "Appointment letter" },
  { value: "joining_report", label: "Joining report" },
  { value: "id_proof", label: "ID proof" },
  { value: "experience_certificate", label: "Experience certificate" },
  { value: "council_certificate", label: "Council registration certificate" },
  { value: "relieving_letter", label: "Relieving letter" },
  { value: "other", label: "Other" },
];

const labelIn = (list: readonly Choice[], v: string | null | undefined) =>
  list.find((x) => x.value === v)?.label ?? (v ? v.replace(/_/g, " ").replace(/^./, (c) => c.toUpperCase()) : "");
export const leavingReasonLabel = (v: string | null | undefined) => labelIn(LEAVING_REASONS, v);
export const staffDocLabel = (v: string | null | undefined) => labelIn(STAFF_DOC_TYPES, v);

export function addDaysIso(iso: string, days: number): string {
  const d = new Date(`${iso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

/** Whole years from one date to another; 0 when it hasn't started. */
export function fullYearsBetween(from: string, to: string): number {
  if (to <= from) return 0;
  const years = Number(to.slice(0, 4)) - Number(from.slice(0, 4));
  return Math.max(0, to.slice(5) < from.slice(5) ? years - 1 : years);
}

/** Experience today (or on the day they left): years before joining plus whole years here. */
export function totalExperience(p: {
  before: number | null | undefined;
  joinDate: string | null;
  leftOn?: string | null;
  today: string;
}): number {
  const until = p.leftOn && p.leftOn < p.today ? p.leftOn : p.today;
  return (p.before ?? 0) + (p.joinDate ? fullYearsBetween(p.joinDate, until) : 0);
}

export type Leaving = { leftOn: string | null; leftReason: string | null; leftNote: string | null };

/**
 * Reads the leaving fields. `required`: they are being made inactive now, so
 * the date and reason must be there; an older record without them can still be saved.
 */
export function readLeaving(
  raw: { leftOn: string; leftReason: string; leftNote: string },
  ctx: { joinDate: string | null; today: string; required: boolean },
): { ok: true; value: Leaving } | { ok: false; error: string } {
  const leftOn = raw.leftOn.trim() || null;
  const leftReason = raw.leftReason.trim() || null;
  const leftNote = raw.leftNote.trim() || null;
  const no = (error: string) => ({ ok: false as const, error });
  if (!leftOn && !leftReason && !leftNote && !ctx.required) {
    return { ok: true, value: { leftOn: null, leftReason: null, leftNote: null } };
  }
  if (!leftOn) return no("Enter their last working day.");
  if (!isValidIsoDate(leftOn)) return no("Enter a real last working day.");
  if (leftOn > ctx.today) return no("The last working day is still to come. Make them inactive on that day: it switches off their login.");
  if (ctx.joinDate && leftOn < ctx.joinDate) return no(`They joined on ${formatIndiaDate(ctx.joinDate)}, after that last working day.`);
  if (!ctx.joinDate && leftOn < "1950") return no("Check the year of the last working day.");
  if (!LEAVING_REASONS.some((x) => x.value === leftReason)) return no("Choose why they left.");
  if (leftReason === "other" && !leftNote) return no("Write why they left in the note.");
  if (leftNote && leftNote.length > 255) return no("The note must be 255 characters or fewer.");
  return { ok: true, value: { leftOn, leftReason, leftNote } };
}

/** How long before the last valid day the reminder starts. */
export const COUNCIL_REMINDER_DAYS = 60;

/** null: no date, or a long way off. */
export function councilDue(validTill: string | null | undefined, today: string): "soon" | "over" | null {
  if (!validTill) return null;
  if (validTill < today) return "over";
  return validTill <= addDaysIso(today, COUNCIL_REMINDER_DAYS) ? "soon" : null;
}

/** What is wrong with a council "valid till" date, or null. */
export function councilDateError(validTill: string | null, regNo: string | null): string | null {
  if (!validTill) return null;
  if (!isValidIsoDate(validTill)) return "Enter a real date for the council registration.";
  if (validTill < "2000" || validTill > "2100") return "Check the year of the council registration.";
  if (!regNo) return "Enter the council reg. no. along with its date.";
  return null;
}

/** The usual papers a record still lacks. Experience only when they had some before joining. */
export function missingStaffDocs(have: readonly string[], experienceBefore: number): string[] {
  const usual = ["appointment_letter", "id_proof", ...(experienceBefore > 0 ? ["experience_certificate"] : [])];
  return usual.filter((x) => !have.includes(x)).map(staffDocLabel);
}

export function readStaffDocument(raw: {
  docType: string;
  title: string;
}): { ok: true; value: { docType: string; title: string | null } } | { ok: false; error: string } {
  if (!STAFF_DOC_TYPES.some((x) => x.value === raw.docType)) return { ok: false, error: "Choose the kind of document." };
  const title = raw.title.trim().replace(/\s+/g, " ") || null;
  if (raw.docType === "other" && !title) return { ok: false, error: "Write what the document is." };
  if (title && title.length > 150) return { ok: false, error: "The note must be 150 characters or fewer." };
  return { ok: true, value: { docType: raw.docType, title } };
}
