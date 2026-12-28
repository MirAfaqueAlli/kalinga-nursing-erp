/**
 * Pure rules for the library: loan limits, due dates, renewals, reservations,
 * fines, copy statuses, ISBN and accession numbers.
 * No DB access — unit tested in `__tests__/library-rules.test.ts`.
 */

// ---- Technical states ----------------------------------------------------------

export const COPY_STATUSES = ["available", "issued", "on_hold", "damaged", "lost", "withdrawn"] as const;
export type CopyStatus = (typeof COPY_STATUSES)[number];

export const COPY_STATUS_LABELS: Record<CopyStatus, string> = {
  available: "On shelf",
  issued: "On loan",
  on_hold: "Held for a reservation",
  damaged: "Damaged",
  lost: "Lost",
  withdrawn: "Withdrawn",
};

/** Statuses a librarian may set by hand; issued and on-hold change only through circulation. */
export const MANUAL_COPY_STATUSES = ["available", "damaged", "lost", "withdrawn"] as const;

export function isCopyStatus(value: string): value is CopyStatus {
  return (COPY_STATUSES as readonly string[]).includes(value);
}

/** A manual status change is allowed only between shelf states, never away from a loan or a hold. */
export function manualCopyStatusError(from: string, to: string): string | null {
  if (!(MANUAL_COPY_STATUSES as readonly string[]).includes(to)) return "Choose a valid copy status.";
  if (from === "issued") return "This copy is on loan. Return it (or mark the loan lost) first.";
  if (from === "on_hold") return "This copy is held for a reservation. Cancel the reservation first.";
  if (from === to) return "The copy already has that status.";
  return null;
}

export const RESERVATION_STATUSES = ["pending", "ready", "fulfilled", "cancelled", "expired"] as const;
export type ReservationStatus = (typeof RESERVATION_STATUSES)[number];
export const RESERVATION_STATUS_LABELS: Record<ReservationStatus, string> = {
  pending: "Waiting for a copy",
  ready: "Ready to collect",
  fulfilled: "Collected",
  cancelled: "Cancelled",
  expired: "Expired",
};

export const FINE_STATUS_LABELS: Record<string, string> = {
  pending: "Not on the fees yet",
  invoiced: "On the fees",
  waived: "Taken off",
};

export const MEMBER_TYPES = ["student", "staff"] as const;
export type MemberType = (typeof MEMBER_TYPES)[number];

// ---- Dates ---------------------------------------------------------------------

function dayNumber(iso: string): number {
  const [y, m, d] = iso.split("-").map(Number);
  return Math.floor(Date.UTC(y, m - 1, d) / 86_400_000);
}

function isoFromDay(n: number): string {
  return new Date(n * 86_400_000).toISOString().slice(0, 10);
}

export function addDays(iso: string, days: number): string {
  return isoFromDay(dayNumber(iso) + days);
}

export function daysBetween(fromIso: string, toIso: string): number {
  return dayNumber(toIso) - dayNumber(fromIso);
}

function isSunday(iso: string): boolean {
  return new Date(dayNumber(iso) * 86_400_000).getUTCDay() === 0;
}

/** A due date never moves further than this. */
export const MOST_CLOSED = 60;

/** Due date `loanDays` after `fromIso`; one on a Sunday or holiday moves to the next open day. Without days there is none. */
export function computeDueDate(fromIso: string, loanDays: number, closedDays?: { has(day: string): boolean }): string;
export function computeDueDate(fromIso: string, loanDays: number | null, closedDays?: { has(day: string): boolean }): string | null;
export function computeDueDate(fromIso: string, loanDays: number | null, closedDays?: { has(day: string): boolean }): string | null {
  if (loanDays === null) return null;
  let due = addDays(fromIso, Math.max(1, Math.floor(loanDays)));
  for (let i = 0; i < MOST_CLOSED && (isSunday(due) || closedDays?.has(due)); i++) due = addDays(due, 1);
  return due;
}

// ---- Loan rules ----------------------------------------------------------------

/** `loanDays` null: a book has no due date. */
export type LoanRule = { maxBooks: number; loanDays: number | null; maxRenewals: number };

const DEFAULT_RULES: Record<MemberType, LoanRule> = {
  student: { maxBooks: 3, loanDays: null, maxRenewals: 1 },
  staff: { maxBooks: 5, loanDays: null, maxRenewals: 2 },
};

function positiveInt(v: unknown, fallback: number, min = 0): number {
  const n = Number(v);
  return Number.isFinite(n) && n >= min ? Math.floor(n) : fallback;
}

/**
 * Loan rule for a member: the `library.loan_rules` setting for their type
 * (falling back to built-in defaults), with the member's own limit when set.
 */
export function resolveLoanRule(memberType: string, setting: unknown, memberMaxBooks?: number | null): LoanRule {
  const base = DEFAULT_RULES[(memberType as MemberType) in DEFAULT_RULES ? (memberType as MemberType) : "student"];
  const raw =
    setting && typeof setting === "object" ? (setting as Record<string, unknown>)[memberType] : undefined;
  const r = raw && typeof raw === "object" ? (raw as Record<string, unknown>) : {};
  const rule: LoanRule = {
    maxBooks: positiveInt(r.maxBooks, base.maxBooks),
    loanDays: positiveInt(r.loanDays, 0) || null,
    maxRenewals: positiveInt(r.maxRenewals, base.maxRenewals),
  };
  if (memberMaxBooks && memberMaxBooks > 0) rule.maxBooks = Math.floor(memberMaxBooks);
  return rule;
}

export type MemberState = {
  status: string;
  activeLoans: number;
  overdueLoans: number;
};

/** Why a member cannot borrow another book, or null. */
export function issueBlockReason(
  member: MemberState,
  rule: LoanRule,
  options: { blockWhenOverdue: boolean },
): string | null {
  if (member.status !== "active") return "This member is blocked from borrowing.";
  if (options.blockWhenOverdue && member.overdueLoans > 0) {
    return `Return the overdue book${member.overdueLoans === 1 ? "" : "s"} first.`;
  }
  if (member.activeLoans >= rule.maxBooks) {
    return `Limit reached: ${rule.maxBooks} book${rule.maxBooks === 1 ? "" : "s"} at a time.`;
  }
  return null;
}

/** Why a loan cannot be renewed, or null. */
export function renewBlockReason(params: {
  status: string;
  dueOn: string | null;
  renewCount: number;
  maxRenewals: number;
  /** Null: books have no due date. */
  loanDays: number | null;
  /** Blocked from borrowing, or no longer at the college. */
  mayBorrow: boolean;
  todayIso: string;
  othersWaiting: boolean;
}): string | null {
  if (params.status !== "issued") return "Only a book on loan can be renewed.";
  if (!params.mayBorrow) return "This person can't borrow any more, so the book can't be renewed.";
  if (params.loanDays === null) return "No number of days is set, so there is nothing to renew.";
  if (params.dueOn && params.dueOn < params.todayIso) return "Overdue books cannot be renewed; return the book first.";
  if (params.renewCount >= params.maxRenewals) {
    return params.maxRenewals === 0
      ? "Renewals are not allowed for this member type."
      : `Already renewed ${params.renewCount} time${params.renewCount === 1 ? "" : "s"} (limit ${params.maxRenewals}).`;
  }
  if (params.othersWaiting) return "Another member is waiting for this title, so it cannot be renewed.";
  return null;
}

/** Why a member cannot reserve a title, or null. */
export function reserveBlockReason(params: {
  memberStatus: string;
  availableCopies: number;
  loanableCopies: number;
  activeReservations: number;
  maxReservations: number;
  alreadyReserved: boolean;
  alreadyBorrowed: boolean;
}): string | null {
  if (params.memberStatus !== "active") return "Your library membership is blocked.";
  if (params.loanableCopies === 0) return "This title has no copies that can be borrowed.";
  if (params.alreadyBorrowed) return "You already have this title on loan.";
  if (params.alreadyReserved) return "You have already reserved this title.";
  if (params.availableCopies > 0) return "A copy is on the shelf — collect it at the library desk.";
  if (params.activeReservations >= params.maxReservations) {
    return `You can have ${params.maxReservations} reservation${params.maxReservations === 1 ? "" : "s"} waiting at a time.`;
  }
  return null;
}

// ---- The desk ------------------------------------------------------------------

/** Why a book can't have been given, or have come back, on this day; or null. */
export function deskDateError(date: string, today: string, notBefore: { date: string; why: string } | null): string | null {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || isoFromDay(dayNumber(date)) !== date || date < "2000-01-01") return "Enter a real date.";
  if (date > today) return "The date can't be in the future.";
  return notBefore && date < notBefore.date ? notBefore.why : null;
}

// ---- Books that are out ----------------------------------------------------------

/** The same day `months` months earlier; the last day of a shorter month. */
export function monthsBefore(iso: string, months: number): string {
  const [y, m, d] = iso.split("-").map(Number);
  const first = new Date(Date.UTC(y, m - 1 - months, 1));
  const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0)).getUTCDate();
  return `${first.toISOString().slice(0, 8)}${String(Math.min(d, last)).padStart(2, "0")}`;
}

export type OutFlags = { daysLate: number; long: boolean; left: boolean };

/** What is wrong with a book that is out. One with a due date is late, never "out for long". */
export function outFlags(loan: { issuedOn: string; dueOn: string | null; hereNow: boolean }, today: string, longMonths: number): OutFlags {
  return {
    daysLate: chargeableDaysLate(loan.dueOn, today, 0),
    long: !loan.dueOn && loan.issuedOn < monthsBefore(today, longMonths),
    left: !loan.hereNow,
  };
}

/** "12 days", "3 months": how long a book is out. */
export function outFor(issuedOn: string, today: string): string {
  const days = Math.max(0, daysBetween(issuedOn, today));
  if (days === 0) return "today";
  if (days < 60) return `${days} ${days === 1 ? "day" : "days"}`;
  let months = 2;
  while (monthsBefore(today, months + 1) >= issuedOn) months++;
  return `${months} months`;
}

/** Days before the due date on which the bell starts to remind. */
export const REMIND_DAYS = 2;

/** Due today or in the next days, and not late yet. */
export function isDueSoon(dueOn: string | null, today: string): boolean {
  return !!dueOn && dueOn >= today && dueOn <= addDays(today, REMIND_DAYS);
}

// ---- Fines ---------------------------------------------------------------------

/** Days late after the grace period, counted to `asOfIso` (the return date or today). */
export function chargeableDaysLate(dueOn: string | null, asOfIso: string, graceDays: number): number {
  if (!dueOn) return 0;
  const late = daysBetween(dueOn, asOfIso);
  return late > graceDays ? late - Math.max(0, graceDays) : 0;
}

/** Overdue fine in paise (integer), optionally capped. */
export function overdueFinePaise(daysLate: number, ratePerDayRupees: number, capRupees: number): number {
  if (daysLate <= 0 || !(ratePerDayRupees > 0)) return 0;
  const raw = Math.round(daysLate * ratePerDayRupees * 100);
  return capRupees > 0 ? Math.min(raw, Math.round(capRupees * 100)) : raw;
}

export function paiseToRupees(paise: number): number {
  return Math.round(paise) / 100;
}

export function formatRupees(amount: number | string | null | undefined): string {
  const n = Number(amount ?? 0);
  return `₹${n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

/** Charge for a lost copy: its recorded price, else the configured default. */
export function lostBookChargePaise(price: string | number | null | undefined, defaultRupees: number): number {
  const p = Number(price);
  if (Number.isFinite(p) && p > 0) return Math.round(p * 100);
  return Math.max(0, Math.round(defaultRupees * 100));
}

export function isFinedMemberType(memberType: string, setting: unknown): boolean {
  const list = Array.isArray(setting) ? setting.map(String) : ["student"];
  return list.includes(memberType);
}

// ---- Holds ---------------------------------------------------------------------

/** A ready hold lapses after its expiry date. */
export function isHoldExpired(status: string, expiresOn: string | null, todayIso: string): boolean {
  return status === "ready" && !!expiresOn && expiresOn < todayIso;
}

// ---- Catalog -------------------------------------------------------------------

/** Strips spaces and hyphens; returns null for blank. */
export function normaliseIsbn(raw: string | null | undefined): string | null {
  const v = (raw ?? "").replace(/[\s-]/g, "").toUpperCase();
  return v ? v : null;
}

/** ISBN-10 or ISBN-13 with a correct check digit. */
export function isValidIsbn(isbn: string): boolean {
  if (/^\d{9}[\dX]$/.test(isbn)) {
    const sum = isbn
      .split("")
      .reduce((s, ch, i) => s + (ch === "X" ? 10 : Number(ch)) * (10 - i), 0);
    return sum % 11 === 0;
  }
  if (/^\d{13}$/.test(isbn)) {
    const sum = isbn
      .split("")
      .reduce((s, ch, i) => s + Number(ch) * (i % 2 === 0 ? 1 : 3), 0);
    return sum % 10 === 0;
  }
  return false;
}

const ACCESSION_RE = /^[A-Za-z0-9][A-Za-z0-9/._-]{0,99}$/;

export function isValidAccessionNo(value: string): boolean {
  return ACCESSION_RE.test(value);
}

/** LIKE pattern for a search term with % and _ escaped (escape char "!"). */
export function likePattern(term: string): string {
  return `%${term.replace(/[!%_]/g, (c) => `!${c}`)}%`;
}
