/** The details of the docbook that are typed by hand, without the database. */
import { parseDateCell } from "@/lib/import/import-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

/** The parts of a course for which a board can give a rank. GNM's last year has two: the board's and the school's own exam. */
export type RecordPart = { yearNo: number; part: 1 | 2; label: string };

export const isGnm = (programmeName: string): boolean => /\bgnm\b|general nursing/i.test(programmeName);

const ordinal = (n: number) => `${n}${n === 1 ? "st" : n === 2 ? "nd" : n === 3 ? "rd" : "th"}`;

export function recordParts(programme: { name: string; years: number }): RecordPart[] {
  return Array.from({ length: programme.years }, (_, i) => i + 1).flatMap((yearNo): RecordPart[] => {
    const year = `${ordinal(yearNo)} year`;
    return isGnm(programme.name) && yearNo === programme.years
      ? [
          { yearNo, part: 1, label: `${year}, Part-I` },
          { yearNo, part: 2, label: `${year}, Part-II` },
        ]
      : [{ yearNo, part: 1, label: year }];
  });
}

/** Reads a typed or pasted date; the text itself comes back when it isn't one. */
export function readTypedDate(text: string): string {
  const d = parseDateCell(text);
  return d === null ? "" : d === "invalid" ? text.trim() : d;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** Why the registration or completion date can't be right, or null. */
export function recordDateError(value: string, p: { admittedOn: string | null; today: string }): string | null {
  if (value === "") return null;
  if (!ISO.test(value) || parseDateCell(value) !== value) return "Not a date (dd/mm/yyyy)";
  if (value > p.today) return "Still to come";
  return p.admittedOn && value < p.admittedOn ? `Before the admission, ${formatIndiaDate(p.admittedOn)}` : null;
}

export function registrationNoError(text: string): string | null {
  return text.trim().length > 100 ? "Longer than 100 characters" : null;
}

/** Days from the first to the last, both counted. */
export function daysFromTo(from: string, to: string): number {
  return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000) + 1;
}

/** "24/02/2027 to 28/02/2027 (5 days)" */
export function studyLeaveText(x: { from: string; to: string }): string {
  const n = daysFromTo(x.from, x.to);
  return `${x.from === x.to ? formatIndiaDate(x.from) : `${formatIndiaDate(x.from)} to ${formatIndiaDate(x.to)}`} (${n} ${n === 1 ? "day" : "days"})`;
}
