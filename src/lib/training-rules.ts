/**
 * Pure rules for add-on training programmes (BLS, ACLS, NCLEX, IELTS, OET …)
 * and student registrations (no database access).
 *
 * Programme:     draft ─publish─▶ open ⇄ closed ─complete─▶ completed
 *                  any state but completed ─cancel─▶ cancelled
 * Registration:  registered (seat) | waitlisted ─seat frees─▶ registered
 *                registered / waitlisted ─student, before start─▶ cancelled
 *                registered / waitlisted ─staff─▶ withdrawn
 *                registered ─outcome, from the start date─▶ completed | not_completed
 *
 * Unit-tested in __tests__/training-rules.test.ts.
 */

export const PROGRAM_STATUSES = ["draft", "open", "closed", "completed", "cancelled"] as const;
export type ProgramStatus = (typeof PROGRAM_STATUSES)[number];

export const PROGRAM_STATUS_LABELS: Record<ProgramStatus, string> = {
  draft: "Draft",
  open: "Registration open",
  closed: "Registration closed",
  completed: "Completed",
  cancelled: "Cancelled",
};

export function isProgramStatus(v: string): v is ProgramStatus {
  return (PROGRAM_STATUSES as readonly string[]).includes(v);
}

export const REGISTRATION_STATUSES = ["registered", "waitlisted", "cancelled", "withdrawn", "completed", "not_completed"] as const;
export type RegistrationStatus = (typeof REGISTRATION_STATUSES)[number];

export const REGISTRATION_STATUS_LABELS: Record<RegistrationStatus, string> = {
  registered: "Registered",
  waitlisted: "Waitlisted",
  cancelled: "Cancelled",
  withdrawn: "Withdrawn",
  completed: "Completed",
  not_completed: "Not completed",
};

export function registrationStatusLabel(status: string): string {
  return (REGISTRATION_STATUS_LABELS as Record<string, string>)[status] ?? status;
}

/** Statuses that hold a seat. */
export const SEAT_STATUSES = ["registered", "completed", "not_completed"] as const;

export function holdsSeat(status: string): boolean {
  return (SEAT_STATUSES as readonly string[]).includes(status);
}

// ---- Programme details --------------------------------------------------------

const ISO = /^\d{4}-\d{2}-\d{2}$/;

export type ProgramDetails = {
  title: string;
  startDate: string;
  endDate: string;
  totalHours: number;
  seats: number;
  fee: number;
  registrationCloses: string | null;
  minYearNo: number | null;
};

export function programDetailsError(d: ProgramDetails, todayIso: string, isNew: boolean): string | null {
  const title = d.title.trim();
  if (title.length < 3) return "Give the programme a title (at least 3 characters).";
  if (title.length > 200) return "Keep the title to 200 characters.";
  if (!ISO.test(d.startDate) || !ISO.test(d.endDate)) return "Enter the start and end dates.";
  if (d.endDate < d.startDate) return "The programme ends before it starts.";
  if (isNew && d.startDate < todayIso) return "The start date cannot be in the past.";
  if (d.registrationCloses !== null) {
    if (!ISO.test(d.registrationCloses)) return "Enter a valid last date to register.";
    if (d.registrationCloses > d.startDate) return "Registration must close on or before the start date.";
  }
  if (!Number.isFinite(d.totalHours) || d.totalHours < 0 || d.totalHours > 2000) return "Enter the total hours (0 to 2000).";
  if (!Number.isInteger(d.seats) || d.seats < 0 || d.seats > 5000) return "Seats must be a whole number (0 for no limit).";
  if (!Number.isFinite(d.fee) || d.fee < 0 || d.fee > 1_000_000) return "Enter the fee in rupees (0 if free).";
  if (Math.abs(d.fee * 100 - Math.round(d.fee * 100)) > 1e-6) {
    return "The fee can have at most two decimal places.";
  }
  if (d.minYearNo !== null && (!Number.isInteger(d.minYearNo) || d.minYearNo < 1 || d.minYearNo > 6)) {
    return "The minimum year must be from 1 to 6.";
  }
  return null;
}

export function registrationClosesOn(p: { registrationCloses: string | null; startDate: string }): string {
  return p.registrationCloses ?? p.startDate;
}

export function publishError(p: { status: string; startDate: string; registrationCloses: string | null }, todayIso: string): string | null {
  if (p.status !== "draft") return "Only a draft can be published.";
  if (registrationClosesOn(p) < todayIso) return "Registration would already be closed. Move the dates first.";
  return null;
}

/** Seats cannot drop below the seats already taken. */
export function seatsError(newSeats: number, taken: number): string | null {
  if (newSeats > 0 && newSeats < taken) return `${taken} seats are already taken; seats cannot be fewer than that.`;
  return null;
}

// ---- Eligibility and registration ----------------------------------------------

export function eligibilityError(
  p: { programmeId: number | null; minYearNo: number | null; programmeName?: string | null },
  student: { programmeId: number; yearNo: number },
): string | null {
  if (p.programmeId !== null && p.programmeId !== student.programmeId) {
    return `This programme is only for ${p.programmeName ?? "another course"} students.`;
  }
  if (p.minYearNo !== null && student.yearNo < p.minYearNo) {
    return `This programme is for students in year ${p.minYearNo} or later.`;
  }
  return null;
}

export type RegisterOutcome = "registered" | "waitlisted";

export function registerDecision(input: {
  program: { status: string; startDate: string; registrationCloses: string | null; seats: number };
  seatsTaken: number;
  existingStatus: string | null;
  todayIso: string;
}): { ok: true; outcome: RegisterOutcome } | { ok: false; reason: string } {
  const s = input.existingStatus;
  if (s === "registered") return { ok: false, reason: "You are already registered for this programme." };
  if (s === "waitlisted") return { ok: false, reason: "You are already on the waiting list." };
  if (s === "completed" || s === "not_completed") return { ok: false, reason: "You have already taken part in this programme." };
  if (s === "withdrawn") return { ok: false, reason: "The office removed you from this programme; contact them to rejoin." };
  if (input.program.status !== "open") return { ok: false, reason: "Registration for this programme is not open." };
  if (input.todayIso > registrationClosesOn(input.program)) return { ok: false, reason: "Registration for this programme has closed." };
  const full = input.program.seats > 0 && input.seatsTaken >= input.program.seats;
  return { ok: true, outcome: full ? "waitlisted" : "registered" };
}

/** Students can cancel a seat or a waiting-list place until the day before the start. */
export function canStudentCancel(status: string, startDate: string, todayIso: string): boolean {
  return (status === "registered" || status === "waitlisted") && todayIso < startDate;
}

export type Outcome = "completed" | "not_completed";

export function outcomeError(input: {
  programStatus: string;
  startDate: string;
  registrationStatus: string;
  outcome: string;
  todayIso: string;
}): string | null {
  if (input.outcome !== "completed" && input.outcome !== "not_completed") return "Choose completed or not completed.";
  if (input.programStatus === "cancelled" || input.programStatus === "draft") return "This programme is not running.";
  if (input.todayIso < input.startDate) return "Outcomes can be recorded once the programme has started.";
  if (input.registrationStatus !== "registered") return "Only a registered student's outcome can be recorded.";
  return null;
}

export function completeProgramError(p: { status: string; endDate: string }, pendingOutcomes: number, todayIso: string): string | null {
  if (p.status !== "open" && p.status !== "closed") return "Only a running programme can be marked completed.";
  if (todayIso < p.endDate) return "The programme has not ended yet.";
  if (pendingOutcomes > 0) {
    return `Record the outcome for ${pendingOutcomes} registered student${pendingOutcomes === 1 ? "" : "s"} first.`;
  }
  return null;
}

export function reasonError(reason: string, what: string): string | null {
  const r = reason.trim();
  if (r.length < 5) return `Give a reason for ${what} (at least 5 characters).`;
  if (r.length > 500) return "Keep the reason to 500 characters.";
  return null;
}

/**
 * Whether a cancelled or withdrawn seat gets its fee back: always when the
 * programme itself is cancelled; otherwise only before it starts and when the
 * setting allows it.
 */
export function shouldReverseFee(input: {
  feeCharged: boolean;
  programCancelled: boolean;
  startDate: string;
  todayIso: string;
  reverseOnCancelSetting: boolean;
}): boolean {
  if (!input.feeCharged) return false;
  if (input.programCancelled) return true;
  return input.reverseOnCancelSetting && input.todayIso < input.startDate;
}
