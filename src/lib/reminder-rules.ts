/** Who gets a fee reminder and what the message says (pure). */
import { paiseToRupees } from "./fee-calc";
import { rupees } from "./fees-overview-rules";
import { formatIndiaDate } from "./leave-rules";

export type ReminderChannel = "email" | "sms";
export type ReminderRecipientType = "student" | "guardian_primary" | "guardian_all";

/** A text message is always this short one. */
export const FEE_REMINDER_SMS_TEMPLATE = "fee_reminder_sms";
export const FEE_REMINDER_SOON = "fee_reminder_upcoming";
export const FEE_REMINDER_LATE = "fee_reminder_overdue";

/** One thing somebody still has to pay: an instalment, or an extra charge. */
export type DueItem = {
  /** Null for an old bill without instalments. */
  installmentId: number | null;
  enrollmentId: number;
  label: string;
  dueDate: string | null;
  amountPaise: number;
};

const days = (n: number) => `${n} day${n === 1 ? "" : "s"}`;

/** Days from one date to another; negative when it lies before. */
export function daysBetween(fromIso: string, toIso: string): number {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86_400_000);
}

export function addDaysTo(iso: string, n: number): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + n * 86_400_000).toISOString().slice(0, 10);
}

/** "3 days late", "today", "in 3 days" */
export function whenText(dueDate: string, today: string): string {
  const late = daysBetween(dueDate, today);
  return late > 0 ? `${days(late)} late` : late === 0 ? "today" : `in ${days(-late)}`;
}

// ---- Automatic reminders -----------------------------------------------------------

/** "3 days before the last date" */
export function ruleWords(daysOffset: number): string {
  if (daysOffset === 0) return "On the last date";
  return `${days(Math.abs(daysOffset))} ${daysOffset < 0 ? "before" : "after"} the last date`;
}

/** "Student and main guardian" */
export function whoWords(types: readonly ReminderRecipientType[]): string {
  const who = [
    types.includes("student") ? "Student" : null,
    types.includes("guardian_all") ? "All guardians" : types.includes("guardian_primary") ? "Main guardian" : null,
  ].filter((x) => x !== null);
  return who.length === 2 ? `${who[0]} and ${who[1].toLowerCase()}` : (who[0] ?? "Nobody");
}

/** After the ERP was off for long, reminders of days before these are left out. */
export const CATCH_UP_DAYS = 14;

/** The day after which reminders are still to be sent; on the first day ever only that day counts. */
export function reminderSince(lastRun: string | null, today: string): string {
  const oldest = addDaysTo(today, -CATCH_UP_DAYS);
  if (!lastRun) return addDaysTo(today, -1);
  return lastRun < oldest ? oldest : lastRun;
}

/**
 * The reminder to send today for something with this last date: the latest one that fell
 * on a day after `since`, up to today. One for several days missed, never all of them.
 */
export function ruleDue<R extends { daysOffset: number }>(rules: readonly R[], dueDate: string, since: string, today: string): R | null {
  return rules
    .filter((r) => {
      const on = addDaysTo(dueDate, r.daysOffset);
      return on > since && on <= today;
    })
    .reduce<R | null>((best, r) => (!best || r.daysOffset > best.daysOffset ? r : best), null);
}

/**
 * What a message to one student speaks about: everything overdue, and what the reminder is
 * for. By hand with nothing overdue: what has to be paid next.
 */
export function itemsToName(items: readonly DueItem[], today: string, fired?: ReadonlySet<number>): DueItem[] {
  const sorted = [...items].sort((a, b) => (a.dueDate ?? "").localeCompare(b.dueDate ?? ""));
  const isLate = (x: DueItem) => !x.dueDate || x.dueDate < today;
  if (fired) return sorted.filter((x) => isLate(x) || (x.installmentId !== null && fired.has(x.installmentId)));
  const late = sorted.filter(isLate);
  return late.length > 0 ? late : sorted.filter((x) => x.dueDate === sorted[0].dueDate);
}

export const isOverdueNow = (items: readonly DueItem[], today: string) => items.some((x) => !x.dueDate || x.dueDate < today);

// ---- Who gets it -------------------------------------------------------------------

export type GuardianContact = { name: string; relation: string | null; phone: string | null; email: string | null; isPrimary: boolean };
export type ReminderTarget = { channel: ReminderChannel; role: "student" | "guardian"; name: string; address: string };

/**
 * The addresses a reminder goes to, each once. Without a guardian marked as the main one
 * the first counts. Whoever has no address is left out.
 */
export function reminderTargets(p: {
  student: { name: string; email: string | null; phone: string | null };
  guardians: readonly GuardianContact[];
  channels: readonly ReminderChannel[];
  types: readonly ReminderRecipientType[];
}): ReminderTarget[] {
  const main = p.guardians.filter((g) => g.isPrimary);
  const guardians = p.types.includes("guardian_all") ? p.guardians : p.types.includes("guardian_primary") ? (main.length > 0 ? main : p.guardians.slice(0, 1)) : [];
  const people = [
    ...(p.types.includes("student") ? [{ ...p.student, role: "student" as const }] : []),
    ...guardians.map((g) => ({ ...g, role: "guardian" as const })),
  ];
  const seen = new Set<string>();
  const out: ReminderTarget[] = [];
  for (const channel of p.channels) {
    for (const x of people) {
      const address = ((channel === "email" ? x.email : x.phone) ?? "").trim();
      const key = `${channel}:${address.toLowerCase()}`;
      if (!address || seen.has(key)) continue;
      seen.add(key);
      out.push({ channel, role: x.role, name: x.name, address });
    }
  }
  return out;
}

// ---- The text ----------------------------------------------------------------------

/** What the texts in Message Templates may use. Those of the old texts are still filled in. */
export function reminderVariables(p: {
  institutionName: string;
  recipientName: string;
  student: { name: string; admissionNo: string; rollNo: string | null; programmeName: string; yearNo: number };
  items: readonly DueItem[];
  totalDuePaise: number;
  today: string;
  appBaseUrl: string;
}): Record<string, string> {
  const money = (paise: number) => rupees(paiseToRupees(paise));
  const sum = (list: readonly DueItem[]) => list.reduce((n, x) => n + x.amountPaise, 0);
  const first = p.items[0];
  const line = (x: DueItem) =>
    `- ${x.label}: ${money(x.amountPaise)}${x.dueDate ? `, last date ${formatIndiaDate(x.dueDate)} (${whenText(x.dueDate, p.today)})` : ""}`;
  const url = `${p.appBaseUrl.replace(/\/$/, "")}/fees/my`;
  const total = money(p.totalDuePaise);
  return {
    institution_name: p.institutionName,
    recipient_name: p.recipientName,
    student_name: p.student.name,
    admission_no: p.student.admissionNo,
    roll_no: p.student.rollNo ?? p.student.admissionNo,
    programme_name: p.student.programmeName,
    year_no: String(p.student.yearNo),
    dues_list: p.items.map(line).join("\n"),
    amount: money(sum(p.items)),
    installment_no: first?.label ?? "–",
    installment_amount: money(first?.amountPaise ?? 0),
    due_date: first?.dueDate ? formatIndiaDate(first.dueDate) : "–",
    days_info: first?.dueDate ? whenText(first.dueDate, p.today) : "–",
    balance: total,
    balance_due: total,
    total_due: total,
    overdue_amount: money(sum(p.items.filter((x) => !x.dueDate || x.dueDate < p.today))),
    pay_url: url,
    action_url: url,
    counter_instructions: "pay at the college office",
  };
}
