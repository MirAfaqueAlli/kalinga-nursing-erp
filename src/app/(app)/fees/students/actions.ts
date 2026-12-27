"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth";
import {
  createInvoiceLine,
  removeExtraCharge,
} from "@/lib/billing";
import { yearLabel } from "@/lib/counter-rules";
import { recheckHallTicketsAfterPayment } from "@/lib/exams";
import { toPaise } from "@/lib/fee-calc";
import { todayCollegeIso } from "@/lib/fees";
import { readRupees, rupees } from "@/lib/fees-overview-rules";
import { giveFeesToGroup, listGroupsWithoutFees, previewStudentPlan, saveStudentPlan, type StudentPlanPreview } from "@/lib/give-fees";
import { isValidIsoDate } from "@/lib/leave-rules";
import { askRefund, REFUNDS_PATH, type AskRefund } from "@/lib/refunds";
import { tellTakenOff } from "@/lib/student-changes";

type State = { error: string } | null;

const studentPath = (enrollmentId: number) => `/fees/students/${enrollmentId}`;
const text = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
const id = (f: FormData, name: string) => {
  const n = Number(f.get(name));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const OPEN_AGAIN = { error: "Open the page again." };
const NO_AMOUNT = { error: "Enter the amount in rupees, for example 5000." };

/** What went wrong in words; a database fault says nothing the office could use. */
function problem(e: unknown): { error: string } {
  if (e instanceof Error && !("sqlMessage" in e) && !("cause" in e && e.cause)) return { error: e.message };
  console.error("[fees] student fees:", e);
  return { error: "It could not be saved. Please try again." };
}

function reasonOf(f: FormData): { reason: string } | { error: string } {
  const reason = text(f, "reason");
  if (reason.length < 3) return { error: "Write the reason." };
  if (reason.length > 200) return { error: "The reason is too long." };
  return { reason };
}

function refresh() {
  revalidatePath("/fees", "layout");
  revalidatePath("/dashboard");
}

function done(path: string, notice: string): never {
  refresh();
  redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice)}`);
}

/** " Hall ticket issued for X." when less to pay released a held hall ticket. */
async function ticketNote(enrollmentId: number, actorUserId: number): Promise<string> {
  const released = (await recheckHallTicketsAfterPayment({ enrollmentId, actorUserId })).filter((r) => r.released);
  const names = [...new Set(released.map((r) => r.examName))];
  return names.length > 0 ? ` Hall ticket issued for ${names.join(", ")}.` : "";
}

// ---- Fees and instalments ----------------------------------------------------------

export async function previewPlanAction(enrollmentId: number, planId: number): Promise<{ plan: StudentPlanPreview } | { error: string }> {
  const session = await requirePermission("fees.billing.assign");
  if (!Number.isSafeInteger(enrollmentId) || !Number.isSafeInteger(planId) || planId <= 0) return OPEN_AGAIN;
  try {
    return { plan: await previewStudentPlan({ enrollmentId, planId, actorUserId: session.userId }) };
  } catch (e) {
    return problem(e);
  }
}

export async function savePlanAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.billing.assign");
  const enrollmentId = id(f, "enrollmentId");
  const planId = id(f, "planId");
  if (!enrollmentId) return OPEN_AGAIN;
  if (!planId) return { error: "Choose how the fees are paid." };
  let note: string;
  try {
    await saveStudentPlan({ enrollmentId, planId, dueDates: f.getAll("dueDate").map(String), actorUserId: session.userId });
    note = await ticketNote(enrollmentId, session.userId);
  } catch (e) {
    return problem(e);
  }
  done(studentPath(enrollmentId), `Saved.${note}`);
}

export async function giveFeesAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.billing.assign");
  const planId = id(f, "planId");
  const group = (await listGroupsWithoutFees()).find((g) => g.key === text(f, "group"));
  if (!group) return { error: "Everybody in this batch has fees now. Load the page again." };
  if (!planId) return { error: "Choose how the fees are paid." };
  let given: number;
  try {
    ({ given } = await giveFeesToGroup({
      group,
      enrollmentIds: f.getAll("student").map(Number),
      planId,
      dueDates: f.getAll("dueDate").map(String),
      actorUserId: session.userId,
    }));
  } catch (e) {
    return problem(e);
  }
  done(
    `/fees/students?batchId=${group.batchId}`,
    `Fees given to ${given} ${given === 1 ? "student" : "students"} of ${group.batchName}, ${yearLabel(group.yearNo)}.`,
  );
}

// ---- Extra charges -----------------------------------------------------------------

export async function addChargeAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.billing.assign");
  const enrollmentId = id(f, "enrollmentId");
  if (!enrollmentId) return OPEN_AGAIN;
  const what = text(f, "what");
  if (what.length < 2) return { error: "Write what it is for." };
  if (what.length > 150) return { error: "What it is for is too long." };
  const amount = readRupees(text(f, "amount"));
  if (amount === null) return NO_AMOUNT;
  const dueDate = text(f, "dueDate");
  if (!isValidIsoDate(dueDate)) return { error: "Choose the last date." };
  if (dueDate < todayCollegeIso()) return { error: "The last date can't be a day that is over." };
  try {
    await createInvoiceLine({ enrollmentId, headId: null, description: what, amount, dueDate, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  done(studentPath(enrollmentId), `${what}: ${rupees(amount)} added.`);
}

export async function removeChargeAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.billing.assign");
  const r = reasonOf(f);
  if ("error" in r) return r;
  const lineId = id(f, "lineId");
  if (!lineId) return OPEN_AGAIN;
  let enrollmentId: number;
  let note: string;
  try {
    const gone = await removeExtraCharge({ lineId, reason: r.reason, actorUserId: session.userId });
    enrollmentId = gone.enrollmentId;
    await tellTakenOff({ enrollmentId, what: `Charge "${gone.description}"`, amount: gone.amount, reason: r.reason, actorUserId: session.userId, username: session.username });
    note = await ticketNote(enrollmentId, session.userId);
  } catch (e) {
    return problem(e);
  }
  done(studentPath(enrollmentId), `Charge removed.${note}`);
}

// ---- Money back --------------------------------------------------------------------

/** Asks for money back; somebody else approves it on the Refunds page. */
async function ask(f: FormData, what: (enrollmentId: number) => Omit<AskRefund, "enrollmentId" | "reason" | "actorUserId"> | { error: string }): Promise<State> {
  const session = await requirePermission("fees.refund.request");
  const enrollmentId = id(f, "enrollmentId");
  if (!enrollmentId) return OPEN_AGAIN;
  const x = what(enrollmentId);
  if ("error" in x) return x;
  const r = reasonOf(f);
  if ("error" in r) return r;
  let requestId: number;
  try {
    ({ requestId } = await askRefund({ ...x, enrollmentId, reason: r.reason, actorUserId: session.userId }));
  } catch (e) {
    return problem(e);
  }
  done(`${REFUNDS_PATH}/${requestId}`, "Asked. Somebody else has to approve it now.");
}

const amountOf = (f: FormData) => {
  const amount = readRupees(text(f, "amount"));
  return amount === null ? null : toPaise(amount);
};

export async function askRefundAction(_prev: State, f: FormData): Promise<State> {
  return ask(f, () => {
    const paymentId = id(f, "paymentId");
    const amountPaise = amountOf(f);
    if (!paymentId) return OPEN_AGAIN;
    return amountPaise === null ? NO_AMOUNT : { kind: "payment", paymentId, amountPaise, studentLeft: f.get("studentLeft") === "1" };
  });
}

/** Money paid beyond the bill: back to the student, or on to another year. */
export async function askCreditAction(_prev: State, f: FormData): Promise<State> {
  return ask(f, () => {
    const amountPaise = amountOf(f);
    const target = id(f, "target") || null;
    return amountPaise === null ? NO_AMOUNT : { kind: target ? "credit_transfer" : "excess", amountPaise, targetEnrollmentId: target };
  });
}

export async function returnDepositAction(_prev: State, f: FormData): Promise<State> {
  return ask(f, () => ({ kind: "caution_deposit", studentLeft: f.get("studentLeft") === "1" }));
}
