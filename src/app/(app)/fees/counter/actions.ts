"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";

import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { previewFeePayment, recordFeePayment } from "@/lib/billing";
import { amountToIndianWords } from "@/lib/billing-math";
import { COUNTER_PATH, findNumberUses, getBillFor, listPayModesFor, mayHandleCash, type NumberUse } from "@/lib/counter";
import { readCounterPayment, type CounterPayment, type PaymentPart } from "@/lib/counter-rules";
import { recheckHallTicketsAfterPayment } from "@/lib/exams";
import { todayCollegeIso } from "@/lib/fees";
import { dispatchOutboxIds } from "@/lib/messaging/outbox";
import { tellTakenOff } from "@/lib/student-changes";

const text = z.string().max(300);
const schema = z.object({
  enrollmentId: z.number().int().positive(),
  amount: text,
  mode: text,
  number: text,
  bank: text,
  chequeDate: text,
  paidOn: text,
  note: text,
  removeFine: z.boolean(),
  fineReason: text,
});
export type CounterForm = z.infer<typeof schema>;

export type PaymentCheck = {
  payment: CounterPayment;
  words: string;
  parts: PaymentPart[];
  balanceAfter: number;
  usedBefore: NumberUse[];
};

async function read(form: CounterForm) {
  const session = await requirePermission("fees.payment.collect");
  const parsed = schema.safeParse(form);
  if (!parsed.success) return { error: "Something in the form is not right. Load the page again." } as const;
  const input = parsed.data;
  if (input.removeFine && !hasPermission(session, "fees.fine.waive")) return { error: "You can't remove a late fine." } as const;
  const bill = await getBillFor(input.enrollmentId);
  if (!bill) return { error: "This student has no bill for this year yet." } as const;
  if (input.mode === "cash" && !mayHandleCash(session)) return { error: "The Accountant takes cash. Choose another way of paying." } as const;
  const modes = (await listPayModesFor(session)).map((m) => m.code);
  const r = readCounterPayment(input, { modes, today: todayCollegeIso(), earliest: bill.earliest });
  if ("error" in r) return { error: r.error } as const;
  const p = r.value;
  return {
    session,
    payment: p,
    params: {
      invoiceId: bill.invoiceId,
      amountRupees: p.amount,
      modeCodeOrId: p.mode,
      transactionRef: p.number,
      bankName: p.bank,
      chequeDate: p.chequeDate,
      paidOnIso: p.paidOn,
      actorUserId: session.userId,
      waiveFine: p.removeFine,
      waiveFineReason: p.fineReason,
      notes: p.note,
      gatewayStatus: "counter",
    },
  } as const;
}

const message = (e: unknown) => (e instanceof Error ? e.message : "It could not be saved. Try again.");

/** Everything that will happen, before anything is saved. */
export async function checkPaymentAction(form: CounterForm): Promise<{ error: string } | { check: PaymentCheck }> {
  const r = await read(form);
  if ("error" in r) return { error: r.error! };
  try {
    const [preview, usedBefore] = await Promise.all([
      previewFeePayment(r.params),
      r.payment.number ? findNumberUses(r.payment.number) : [],
    ]);
    return { check: { payment: r.payment, words: amountToIndianWords(r.payment.amount), ...preview, usedBefore } };
  } catch (e) {
    return { error: message(e) };
  }
}

/** Saves the payment and gives its receipt. The same `key` never saves twice. */
export async function savePaymentAction(
  form: CounterForm,
  key: string,
  sameNumberSeen: boolean,
): Promise<{ error: string } | { receiptId: number }> {
  const r = await read(form);
  if ("error" in r) return { error: r.error! };
  if (!/^cnt_[\w-]{8,80}$/.test(key)) return { error: "Load the page again." };
  try {
    if (r.payment.number && !sameNumberSeen) {
      const uses = await findNumberUses(r.payment.number);
      if (uses.length > 0) return { error: `This number was just used for ${uses[0].name}. Check it and save again.` };
    }
    const saved = await recordFeePayment({ ...r.params, idempotencyKey: `${key}_${r.session.userId}` });
    if (!saved.duplicate) {
      await dispatchOutboxIds(saved.outboxIds);
      await recheckHallTicketsAfterPayment({ paymentId: saved.paymentId, actorUserId: r.session.userId });
      if (saved.waivedFineAmount > 0) {
        await tellTakenOff({
          enrollmentId: form.enrollmentId,
          what: "Late fine",
          amount: saved.waivedFineAmount,
          reason: r.payment.fineReason ?? "",
          actorUserId: r.session.userId,
          username: r.session.username,
        });
      }
    }
    for (const path of ["/dashboard", "/fees", COUNTER_PATH, "/fees/students", "/fees/my", "/fees/refunds", "/fees/reports", `/fees/students/${form.enrollmentId}`]) {
      revalidatePath(path);
    }
    return { receiptId: saved.receiptId };
  } catch (e) {
    return { error: message(e) };
  }
}
