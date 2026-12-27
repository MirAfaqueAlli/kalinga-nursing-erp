"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { recordReceiptPrint } from "@/lib/billing";
import { readRupees } from "@/lib/fees-overview-rules";
import { rupees } from "@/lib/fees-overview-rules";
import { RECEIPTS_PATH, RECEIPTS_VIEW, voidReceipt } from "@/lib/receipts";

type State = { error: string } | null;

const text = (f: FormData, name: string) => String(f.get(name) ?? "").trim();

/** Printed at the office: 0 for the original, else the number of the duplicate. */
export async function printReceiptAction(receiptId: number): Promise<{ copy: number } | { error: string }> {
  const session = await requireAnyPermission(RECEIPTS_VIEW);
  if (!Number.isSafeInteger(receiptId) || receiptId <= 0) return { error: "Open the page again." };
  try {
    const { copy } = await recordReceiptPrint({ receiptId, actorUserId: session.userId });
    return { copy };
  } catch (e) {
    console.error("[fees] receipt print:", e);
    return { error: "It could not be printed. Please try again." };
  }
}

async function takeOff(f: FormData, kind: "receipt_cancelled" | "cheque_returned"): Promise<State> {
  const session = await requireAnyPermission(["fees.payment.collect", "fees.refund.approve"]);
  const receiptId = Number(f.get("receiptId"));
  if (!Number.isSafeInteger(receiptId) || receiptId <= 0) return { error: "Open the page again." };
  const reason = text(f, "reason");
  if (reason.length < 3) return { error: "Write the reason." };
  if (reason.length > 200) return { error: "The reason is too long." };
  const typed = text(f, "charge");
  const charge = kind === "cheque_returned" && typed ? readRupees(typed) : null;
  if (typed && kind === "cheque_returned" && charge === null) return { error: "Enter the bank charge in rupees, for example 300." };
  let done: Awaited<ReturnType<typeof voidReceipt>>;
  try {
    done = await voidReceipt({
      receiptId,
      kind,
      reason,
      returnedOn: text(f, "returnedOn"),
      charge,
      who: { userId: session.userId, collects: hasPermission(session, "fees.payment.collect"), approves: hasPermission(session, "fees.refund.approve") },
    });
  } catch (e) {
    if (e instanceof Error && !("sqlMessage" in e) && !("cause" in e && e.cause)) return { error: e.message };
    console.error("[fees] receipt:", e);
    return { error: "It could not be saved. Please try again." };
  }
  revalidatePath("/fees", "layout");
  revalidatePath("/dashboard");
  const notice = `${kind === "cheque_returned" ? "Cheque marked as returned" : "Receipt cancelled"}. ${rupees(done.amount)} is to be paid again.`;
  redirect(`${RECEIPTS_PATH}/${receiptId}?notice=${encodeURIComponent(notice)}`);
}

export async function cancelReceiptAction(_prev: State, f: FormData): Promise<State> {
  return takeOff(f, "receipt_cancelled");
}

export async function returnChequeAction(_prev: State, f: FormData): Promise<State> {
  return takeOff(f, "cheque_returned");
}
