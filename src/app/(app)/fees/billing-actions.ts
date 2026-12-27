"use server";

import { revalidatePath } from "next/cache";

import { getSessionUser } from "@/lib/auth";
import {
  finalizeOnlineGatewayOrder,
} from "@/lib/billing";
import { recheckHallTicketsAfterPayment } from "@/lib/exams";
import { computeStubPaymentRefSignature } from "@/lib/payment-gateway";

function revalidateBillingPaths(enrollmentId?: number, receiptId?: number) {
  revalidatePath("/dashboard");
  revalidatePath("/fees");
  revalidatePath("/fees/counter");
  revalidatePath("/fees/students");
  revalidatePath("/fees/my");
  revalidatePath("/fees/refunds");
  revalidatePath("/fees/reports");
  if (enrollmentId) revalidatePath(`/fees/students/${enrollmentId}`);
  if (receiptId) revalidatePath(`/fees/receipts/${receiptId}`);
}

export async function completeStubGatewayPaymentAction(input: {
  gatewayOrderRef: string;
  modeCode?: string;
}): Promise<
  | {
      ok: true;
      paymentId: number;
      receiptId: number;
      receiptNo: string;
    }
  | { ok: false; error: string }
> {
  const user = await getSessionUser();
  if (!user) return { ok: false, error: "Unauthorized." };

  const gatewayPaymentRef = `STUB_PAY_${Date.now().toString(36).toUpperCase()}`;
  const sig = computeStubPaymentRefSignature(input.gatewayOrderRef, gatewayPaymentRef);

  const res = await finalizeOnlineGatewayOrder({
    gatewayOrderRef: input.gatewayOrderRef,
    gatewayPaymentRef,
    signature: sig,
    modeCode: input.modeCode ?? "upi",
    actorUserId: user.userId,
  });

  if (!res.verified || !res.receiptId || !res.paymentId || !res.receiptNo) {
    return { ok: false, error: res.error ?? "Online payment verification failed." };
  }

  revalidateBillingPaths(undefined, res.receiptId);
  await recheckHallTicketsAfterPayment({ paymentId: res.paymentId, actorUserId: user.userId });
  return {
    ok: true,
    paymentId: res.paymentId,
    receiptId: res.receiptId,
    receiptNo: res.receiptNo,
  };
}
