"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth";
import { mayHandleCash } from "@/lib/counter";
import { recheckHallTicketsAfterPayment } from "@/lib/exams";
import { rupees } from "@/lib/fees-overview-rules";
import { approveRefund, payRefund, REFUNDS_PATH, refuseRefund, withdrawRefund } from "@/lib/refunds";

type State = { error: string } | null;

const text = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
const OPEN_AGAIN = { error: "Open the page again." };
const idOf = (f: FormData) => {
  const n = Number(f.get("requestId"));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

/** What went wrong in words; a database fault says nothing the office could use. */
function problem(e: unknown): { error: string } {
  if (e instanceof Error && !("sqlMessage" in e) && !("cause" in e && e.cause)) return { error: e.message };
  console.error("[fees] refund:", e);
  return { error: "It could not be saved. Please try again." };
}

function done(path: string, notice: string): never {
  revalidatePath("/fees", "layout");
  revalidatePath("/dashboard");
  redirect(`${path}?notice=${encodeURIComponent(notice)}`);
}

export async function approveRefundAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.refund.approve");
  const requestId = idOf(f);
  if (!requestId) return OPEN_AGAIN;
  let notice: string;
  try {
    const r = await approveRefund({ requestId, actorUserId: session.userId });
    notice = r.transferPaymentId ? "Approved. The money moved to the other year." : r.paid ? "Approved. The deposit paid what was left on the bill." : "Approved. It can be paid now.";
    // Less to pay on this bill or on the other year may release a held hall ticket.
    const released = [
      ...(await recheckHallTicketsAfterPayment({ enrollmentId: r.enrollmentId, actorUserId: session.userId })),
      ...(r.transferPaymentId ? await recheckHallTicketsAfterPayment({ paymentId: r.transferPaymentId, actorUserId: session.userId }) : []),
    ].filter((t) => t.released);
    const names = [...new Set(released.map((t) => t.examName))];
    if (names.length > 0) notice += ` Hall ticket issued for ${names.join(", ")}.`;
  } catch (e) {
    return problem(e);
  }
  done(`${REFUNDS_PATH}/${requestId}`, notice);
}

export async function refuseRefundAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.refund.approve");
  const requestId = idOf(f);
  if (!requestId) return OPEN_AGAIN;
  try {
    await refuseRefund({ requestId, note: text(f, "note"), actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  done(`${REFUNDS_PATH}/${requestId}`, "Refused.");
}

export async function withdrawRefundAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.refund.request");
  const requestId = idOf(f);
  if (!requestId) return OPEN_AGAIN;
  try {
    await withdrawRefund({ requestId, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  done(`${REFUNDS_PATH}/${requestId}`, "Taken back.");
}

export async function payRefundAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.payment.collect");
  const requestId = idOf(f);
  if (!requestId) return OPEN_AGAIN;
  if (text(f, "mode") === "cash" && !mayHandleCash(session)) return { error: "The Accountant gives cash back. Choose another way." };
  let amount: number;
  try {
    ({ amount } = await payRefund({ requestId, mode: text(f, "mode"), number: text(f, "number"), actorUserId: session.userId }));
  } catch (e) {
    return problem(e);
  }
  done(`${REFUNDS_PATH}/${requestId}`, `${rupees(amount)} given back. Print the paper for the student to sign.`);
}
