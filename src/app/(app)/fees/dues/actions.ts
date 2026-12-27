"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAnyPermission, requirePermission } from "@/lib/auth";
import { addFollowup, DUES_HELD, DUES_HELD_PATH, DUES_NOTE, DUES_PATH, DUES_REMINDERS_PATH } from "@/lib/dues";
import { ExamError, recheckHallTicket, type TicketRecheck } from "@/lib/exams";
import { todayCollegeIso } from "@/lib/fees";
import { isValidIsoDate } from "@/lib/leave-rules";
import type { ReminderRecipientType } from "@/lib/reminder-rules";
import { previewReminders, saveReminderRule, sendReminders, switchReminderRule, type ReminderChoice, type ReminderPreview } from "@/lib/reminders";

type State = { error: string } | null;

const OPEN_AGAIN = { error: "Open the page again." };

/** What went wrong in words; a database fault says nothing the office could use. */
function problem(e: unknown): { error: string } {
  if (e instanceof Error && !("sqlMessage" in e) && !("cause" in e && e.cause)) return { error: e.message };
  console.error("[fees] dues:", e);
  return { error: "It could not be saved. Please try again." };
}

function done(path: string, notice: string): never {
  revalidatePath("/fees", "layout");
  redirect(`${path}?notice=${encodeURIComponent(notice)}`);
}

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

// ---- Reminders by hand -------------------------------------------------------------

export type SendChoice = { studentIds: number[]; student: boolean; guardian: boolean; again: boolean };

function readChoice(x: SendChoice): ReminderChoice | null {
  if (!Array.isArray(x?.studentIds) || x.studentIds.length === 0 || x.studentIds.length > 2000) return null;
  if (!x.studentIds.every((n) => Number.isSafeInteger(n) && n > 0)) return null;
  return {
    studentIds: x.studentIds,
    types: [...(x.student === true ? ["student" as const] : []), ...(x.guardian === true ? ["guardian_primary" as const] : [])],
    again: x.again === true,
  };
}

export async function previewReminderAction(x: SendChoice): Promise<{ preview: ReminderPreview } | { error: string }> {
  await requirePermission("fees.reminder.send");
  const choice = readChoice(x);
  if (!choice) return OPEN_AGAIN;
  try {
    return { preview: await previewReminders(choice) };
  } catch (e) {
    return problem(e);
  }
}

export async function sendReminderAction(x: SendChoice): Promise<{ notice: string } | { error: string }> {
  const session = await requirePermission("fees.reminder.send");
  const choice = readChoice(x);
  if (!choice) return OPEN_AGAIN;
  try {
    const res = await sendReminders({ ...choice, actorUserId: session.userId });
    revalidatePath("/fees", "layout");
    if (res.later) return { notice: `The reminders to ${plural(res.students, "student")} are going out now.` };
    if (res.failed > 0) return { error: `${plural(res.failed, "email")} could not be sent. The Reminders tab shows which.` };
    return { notice: `Reminder sent for ${plural(res.students, "student")}.` };
  } catch (e) {
    return problem(e);
  }
}

// ---- Automatic reminders -----------------------------------------------------------

export async function saveRuleAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.reminder.manage");
  const when = String(f.get("when") ?? "");
  const text = String(f.get("days") ?? "").trim();
  const n = when === "on" ? 0 : Number(text);
  if (!["before", "on", "after"].includes(when)) return { error: "Choose when it goes." };
  if (when !== "on" && (!/^\d+$/.test(text) || n < 1 || n > 180)) return { error: "Enter the number of days, 1 to 180." };
  const guardians = String(f.get("guardians") ?? "");
  const types: ReminderRecipientType[] = [
    ...(f.get("student") ? ["student" as const] : []),
    ...(guardians === "guardian_primary" || guardians === "guardian_all" ? [guardians as ReminderRecipientType] : []),
  ];
  if (types.length === 0) return { error: "Choose who gets it." };
  const ruleId = Number(f.get("ruleId")) || null;
  try {
    await saveReminderRule({
      ruleId,
      daysOffset: when === "before" ? -n : n,
      recipientTypes: types,
      sms: f.has("smsAsked") ? f.has("sms") : null,
      actorUserId: session.userId,
    });
  } catch (e) {
    return problem(e);
  }
  done(DUES_REMINDERS_PATH, ruleId ? "Reminder changed." : "Reminder added.");
}

export async function switchRuleAction(f: FormData): Promise<void> {
  const session = await requirePermission("fees.reminder.manage");
  const ruleId = Number(f.get("ruleId"));
  const on = f.get("on") === "1";
  if (!Number.isSafeInteger(ruleId) || ruleId <= 0) redirect(DUES_REMINDERS_PATH);
  await switchReminderRule({ ruleId, on, actorUserId: session.userId });
  done(DUES_REMINDERS_PATH, on ? "Reminder switched on." : "Reminder switched off.");
}

// ---- Notes -------------------------------------------------------------------------

export async function addNoteAction(_prev: State, f: FormData): Promise<State> {
  const session = await requireAnyPermission(DUES_NOTE);
  const studentId = Number(f.get("studentId"));
  const note = String(f.get("note") ?? "").trim();
  const promisedOn = String(f.get("promisedOn") ?? "").trim() || null;
  if (!Number.isSafeInteger(studentId) || studentId <= 0) return OPEN_AGAIN;
  if (promisedOn && (!isValidIsoDate(promisedOn) || promisedOn < todayCollegeIso())) return { error: "The promised date must be today or later." };
  if (!note && !promisedOn) return { error: "Write what they said, or choose the date they promised." };
  if (note.length > 500) return { error: "The note is too long." };
  try {
    await addFollowup({ studentId, note: note || "Promised to pay", promisedOn, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  done(`${DUES_PATH}/${studentId}`, "Note saved.");
}

// ---- Hall tickets ------------------------------------------------------------------

/** Checks a hall ticket held for fees again. It is issued only when nothing holds it back any more. */
export async function recheckFeeHoldAction(formData: FormData) {
  const session = await requireAnyPermission(DUES_HELD);
  const fail = (message: string): never => redirect(`${DUES_HELD_PATH}?error=${encodeURIComponent(message)}`);
  const ticketId = Number(formData.get("ticketId"));
  if (!Number.isInteger(ticketId) || ticketId <= 0) fail("Hall ticket not found.");
  let res: TicketRecheck;
  try {
    res = await recheckHallTicket({ ticketId, actorUserId: session.userId, source: "fees_office", feesOnly: true });
  } catch (e) {
    if (e instanceof ExamError) return fail(e.message);
    throw e;
  }
  revalidatePath(`/exams/${res.examId}/hall-tickets`);
  revalidatePath("/exams/my");
  if (res.released) done(DUES_HELD_PATH, `Hall ticket issued for ${res.examName}.`);
  fail(`Still held: ${res.reasons.join("; ")}.`);
}
