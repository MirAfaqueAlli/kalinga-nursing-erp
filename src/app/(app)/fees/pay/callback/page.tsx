import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";

import { GatewayCallbackClient } from "@/components/fees/gateway-callback-client";
import { PageHeader } from "@/components/page";
import { db } from "@/db";
import {
  enrollment,
  invoice,
  paymentGatewayOrder,
  receipt,
  student,
} from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { isOnlinePaymentOn } from "@/lib/payment-gateway";

export const dynamic = "force-dynamic";

export default async function GatewayCallbackPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [sp, session] = await Promise.all([
    searchParams,
    requireAnyPermission([
      "student.self.view",
      "fees.payment.collect",
      "fees.billing.view",
    ]),
  ]);

  const orderRef = typeof sp.orderRef === "string" ? sp.orderRef.trim() : "";
  if (!orderRef) notFound();

  const rows = await db
    .select({
      orderId: paymentGatewayOrder.orderId,
      gatewayOrderRef: paymentGatewayOrder.gatewayOrderRef,
      gatewayName: paymentGatewayOrder.gatewayName,
      amount: paymentGatewayOrder.amount,
      currency: paymentGatewayOrder.currency,
      status: paymentGatewayOrder.status,
      enrollmentId: paymentGatewayOrder.enrollmentId,
      paymentId: paymentGatewayOrder.paymentId,
      invoiceNo: invoice.invoiceNo,
      studentName: student.name,
      studentUserId: student.userId,
    })
    .from(paymentGatewayOrder)
    .innerJoin(invoice, eq(paymentGatewayOrder.invoiceId, invoice.invoiceId))
    .innerJoin(enrollment, eq(paymentGatewayOrder.enrollmentId, enrollment.enrollmentId))
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(eq(paymentGatewayOrder.gatewayOrderRef, orderRef))
    .limit(1);

  if (rows.length === 0) notFound();
  const order = rows[0];

  const isStaff =
    hasPermission(session, "fees.payment.collect") ||
    hasPermission(session, "fees.billing.view");

  if (!isStaff && order.studentUserId !== session.userId) {
    redirect("/403");
  }

  let existingReceipt: { receiptId: number; receiptNo: string } | null = null;
  if (order.paymentId) {
    const rcps = await db
      .select({ receiptId: receipt.receiptId, receiptNo: receipt.receiptNo })
      .from(receipt)
      .where(eq(receipt.paymentId, order.paymentId))
      .limit(1);
    existingReceipt = rcps[0] ?? null;
  }

  const studentBackHref = isStaff
    ? `/fees/students/${order.enrollmentId}`
    : "/fees/my";

  // An old link, while no payment company is connected. A receipt already given can still be opened.
  if (!isOnlinePaymentOn() && !existingReceipt) redirect(studentBackHref);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Online Fee Payment"
        description="Complete payment gateway verification and receive your sequential ERP receipt."
        backHref={studentBackHref}
      />
      <GatewayCallbackClient
        order={{
          gatewayOrderRef: order.gatewayOrderRef,
          gatewayName: order.gatewayName,
          amount: Number(order.amount),
          currency: order.currency,
          status: order.status,
          enrollmentId: order.enrollmentId,
          invoiceNo: order.invoiceNo,
          studentName: order.studentName,
          receiptId: existingReceipt?.receiptId ?? null,
          receiptNo: existingReceipt?.receiptNo ?? null,
        }}
        studentBackHref={studentBackHref}
      />
    </div>
  );
}
