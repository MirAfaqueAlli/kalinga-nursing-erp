"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAnyPermission, requirePermission } from "@/lib/auth";
import {
  addDeposit,
  cancelDeposit,
  closeCashDay,
  dayHref,
  DAYS_VIEW,
  DEPOSITS_PATH,
  reopenCashDay,
  setSeenInBank,
} from "@/lib/day-close";
import { DENOMINATIONS, differenceText } from "@/lib/day-close-rules";
import { cashActor } from "@/lib/day-close-tabs";
import { readRupees, rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { listWatchers } from "@/lib/receipts";
import { sendUpdate, type UpdateInput } from "@/lib/user-updates";

type State = { error: string } | null;

const text = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
const OPEN_AGAIN = { error: "Open the page again." };
const idOf = (f: FormData, name: string) => {
  const n = Number(f.get(name));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

/** What went wrong in words; a database fault says nothing the office could use. */
function problem(e: unknown): { error: string } {
  if (e instanceof Error && !("sqlMessage" in e) && !("cause" in e && e.cause)) return { error: e.message };
  console.error("[fees] day close:", e);
  return { error: "It could not be saved. Please try again." };
}

function done(path: string, notice: string): never {
  revalidatePath("/fees", "layout");
  revalidatePath("/dashboard");
  redirect(`${path}?notice=${encodeURIComponent(notice)}`);
}

/** Saved already: a message that can't go must not look like a failure. */
async function tell(to: () => Promise<number[]> | number[], update: UpdateInput) {
  try {
    await sendUpdate(await to(), update);
  } catch (e) {
    console.error("[fees] telling about a cash day:", e);
  }
}

export async function closeDayAction(_prev: State, f: FormData): Promise<State> {
  const session = await requireAnyPermission(DAYS_VIEW);
  const [userId, day] = [idOf(f, "userId"), text(f, "day")];
  if (!userId) return OPEN_AGAIN;
  const notes: Record<string, number> = {};
  for (const d of DENOMINATIONS) {
    const raw = text(f, `n${d}`);
    if (raw === "") continue;
    if (!/^\d{1,6}$/.test(raw)) return { error: `Check the number of ₹${d}.` };
    notes[String(d)] = Number(raw);
  }
  let r: Awaited<ReturnType<typeof closeCashDay>>;
  try {
    r = await closeCashDay({ userId, day, notes, reason: text(f, "reason"), actor: cashActor(session) });
  } catch (e) {
    return problem(e);
  }
  const off = differenceText(r.difference);
  const on = formatIndiaDate(day);
  const link = dayHref(userId, day);
  if (off) {
    await tell(() => listWatchers(session.userId), {
      kind: "dayclose.difference",
      title: `Cash is ${off}: ${r.name}`,
      body: `${on}. ${r.reason}`,
      link,
    });
  }
  if (userId !== session.userId) {
    await tell(() => [userId], { kind: "dayclose.closed", title: `Your cash of ${on} was counted and closed`, body: off ? `It is ${off}. ${r.reason}` : "The cash matches.", link });
  }
  done(link, off ? `Day closed. The cash is ${off}.` : "Day closed. The cash matches.");
}

export async function reopenDayAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.dayclose.reopen");
  const [userId, day, reason] = [idOf(f, "userId"), text(f, "day"), text(f, "reason")];
  if (!userId) return OPEN_AGAIN;
  try {
    await reopenCashDay({ userId, day, reason, actor: cashActor(session) });
  } catch (e) {
    return problem(e);
  }
  const link = dayHref(userId, day);
  await tell(() => [userId], { kind: "dayclose.reopened", title: `Your day ${formatIndiaDate(day)} was opened again`, body: `${reason} Count the cash and close it again.`, link });
  done(link, "The day is open again. The first count stays below.");
}

export async function addDepositAction(_prev: State, f: FormData): Promise<State> {
  const session = await requireAnyPermission(DAYS_VIEW);
  const userId = idOf(f, "userId");
  if (!userId) return OPEN_AGAIN;
  const amount = readRupees(text(f, "amount"));
  if (amount === null) return { error: "Enter the amount in rupees, for example 20000." };
  let inHand: number;
  try {
    ({ inHand } = await addDeposit({ userId, amount, day: text(f, "day"), slipNo: text(f, "slipNo"), actor: cashActor(session) }));
  } catch (e) {
    return problem(e);
  }
  done(DEPOSITS_PATH, `${rupees(amount)} put in the bank. ${rupees(inHand)} is still in hand.`);
}

export async function cancelDepositAction(_prev: State, f: FormData): Promise<State> {
  const session = await requireAnyPermission(DAYS_VIEW);
  const depositId = idOf(f, "depositId");
  if (!depositId) return OPEN_AGAIN;
  try {
    await cancelDeposit({ depositId, reason: text(f, "reason"), actor: cashActor(session) });
  } catch (e) {
    return problem(e);
  }
  done(DEPOSITS_PATH, "Taken back. The cash is in hand again.");
}

/** The tick saves at once; the row stays until the page is loaded again. */
export async function seenInBankAction(paymentId: number, seen: boolean): Promise<State> {
  const session = await requirePermission("fees.dayclose.review");
  if (!Number.isSafeInteger(paymentId) || paymentId <= 0 || typeof seen !== "boolean") return OPEN_AGAIN;
  try {
    await setSeenInBank({ paymentId, seen, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  return null;
}
