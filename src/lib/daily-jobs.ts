/** Work the ERP does by itself while it is running. Started once by `instrumentation.ts`. */
import { getLastLateFeeRun, runDailyLateFees } from "@/lib/billing";
import { isPendingMigration } from "@/lib/db-errors";
import { env } from "@/lib/env";
import { keepOpenForms } from "@/lib/feedback";
import { getLateFineRule } from "@/lib/fee-set";
import { todayCollegeIso } from "@/lib/fees";
import { closeOldGrievances } from "@/lib/grievances";
import { sendAgain } from "@/lib/messaging/outbox";
import { runDailyReminders } from "@/lib/reminders";

/** The hour, on the college's clock, from which the morning's work is done. */
export const MORNING_HOUR = 9;
const EVERY_MS = 10 * 60_000;

const hourNow = () => Number(new Intl.DateTimeFormat("en-GB", { timeZone: env.APP_TIMEZONE, hour: "2-digit", hourCycle: "h23" }).format(new Date()));

/** The late fines of today, once. */
export async function runMorningFines(): Promise<void> {
  if (!(await getLateFineRule())) return;
  if ((await getLastLateFeeRun())?.summary.asOfDate === todayCollegeIso()) return;
  const r = await runDailyLateFees({});
  for (const x of r.failures) console.error(`[daily] late fine of bill ${x.invoiceId}:`, x.error);
}

let busy = false;
/** The day open feedback forms last followed the teachers and students of the college. */
let formsKept = "";
let grievancesClosed = "";

async function tick() {
  if (busy) return;
  busy = true;
  try {
    // First, so that the reminders ask for the fine too.
    if (hourNow() >= MORNING_HOUR) await runMorningFines();
  } catch (e) {
    console.error("[daily] late fines:", e);
  }
  try {
    const today = todayCollegeIso();
    if (hourNow() >= MORNING_HOUR && formsKept !== today) {
      await keepOpenForms();
      formsKept = today;
    }
  } catch (e) {
    console.error("[daily] feedback forms:", e);
  }
  try {
    const today = todayCollegeIso();
    if (grievancesClosed !== today) {
      await closeOldGrievances();
      grievancesClosed = today;
    }
  } catch (e) {
    // Nothing to close before migration 82.
    if (!isPendingMigration(e)) console.error("[daily] grievances:", e);
  }
  try {
    // A server started later in the day does it then; runDailyReminders does a day only once.
    if (hourNow() >= MORNING_HOUR) await runDailyReminders();
  } catch (e) {
    console.error("[daily] fee reminders:", e);
  }
  try {
    await sendAgain();
  } catch (e) {
    console.error("[daily] emails:", e);
  } finally {
    busy = false;
  }
}

export function startDailyJobs() {
  const g = globalThis as { __dailyJobs?: boolean };
  if (g.__dailyJobs) return;
  g.__dailyJobs = true;
  setTimeout(tick, 30_000).unref();
  setInterval(tick, EVERY_MS).unref();
}
