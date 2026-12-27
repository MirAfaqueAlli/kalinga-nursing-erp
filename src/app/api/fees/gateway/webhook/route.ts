import { eq } from "drizzle-orm";

import { db } from "@/db";
import { paymentGatewayOrder } from "@/db/schema";
import { finalizeOnlineGatewayOrder } from "@/lib/billing";
import { recheckHallTicketsAfterPayment } from "@/lib/exams";
import { computeStubPaymentRefSignature, getPaymentGateway, isOnlinePaymentOn } from "@/lib/payment-gateway";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  if (!isOnlinePaymentOn()) {
    return Response.json({ ok: false, error: "No payment company is connected." }, { status: 404 });
  }

  const rawBody = await request.text();
  const signatureHeader = request.headers.get("x-gateway-signature");

  const gateway = getPaymentGateway();
  const event = await gateway.parseWebhook({ rawBody, signatureHeader });

  if (!event.verified) {
    return Response.json(
      { ok: false, error: "Invalid payment gateway webhook signature." },
      { status: 401 },
    );
  }

  if (!event.gatewayOrderRef) {
    return Response.json(
      { ok: false, error: "Missing gatewayOrderRef in webhook payload." },
      { status: 400 },
    );
  }

  if (event.eventType === "payment.failed") {
    await db
      .update(paymentGatewayOrder)
      .set({ status: "failed" })
      .where(eq(paymentGatewayOrder.gatewayOrderRef, event.gatewayOrderRef));
    return Response.json({ ok: true, status: "failed" });
  }

  if (event.eventType !== "payment.captured") {
    return Response.json({ ok: true, ignored: true });
  }

  const refSig = computeStubPaymentRefSignature(
    event.gatewayOrderRef,
    event.gatewayPaymentRef || `WH_${Date.now()}`,
  );

  const finalized = await finalizeOnlineGatewayOrder({
    gatewayOrderRef: event.gatewayOrderRef,
    gatewayPaymentRef: event.gatewayPaymentRef || `WH_${Date.now()}`,
    signature: refSig,
    modeCode: "upi",
    actorUserId: null,
  });

  if (!finalized.verified) {
    return Response.json(
      { ok: false, error: finalized.error ?? "Failed to finalize captured payment." },
      { status: 422 },
    );
  }

  if (finalized.paymentId && !finalized.duplicate) {
    // Clearing the dues may release a hall ticket held back for fees.
    await recheckHallTicketsAfterPayment({ paymentId: finalized.paymentId, actorUserId: null });
  }

  return Response.json({
    ok: true,
    paymentId: finalized.paymentId,
    receiptId: finalized.receiptId,
    receiptNo: finalized.receiptNo,
    duplicate: Boolean(finalized.duplicate),
  });
}
