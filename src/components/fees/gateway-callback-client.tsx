"use client";

import { useState, useTransition } from "react";

import { CheckCircle2, CreditCard, Printer, ShieldCheck } from "lucide-react";
import Link from "next/link";

import { completeStubGatewayPaymentAction } from "@/app/(app)/fees/billing-actions";
import { formatInrAmount } from "@/lib/fee-calc";

export function GatewayCallbackClient({
  order,
  studentBackHref,
}: {
  order: {
    gatewayOrderRef: string;
    gatewayName: string;
    amount: number;
    currency: string;
    status: string;
    enrollmentId: number;
    invoiceNo: string;
    studentName: string;
    receiptId: number | null;
    receiptNo: string | null;
  };
  studentBackHref: string;
}) {
  const [isPending, startTransition] = useTransition();
  const [modeCode, setModeCode] = useState("upi");
  const [doneReceipt, setDoneReceipt] = useState<{
    receiptId: number;
    receiptNo: string;
  } | null>(
    order.receiptId && order.receiptNo
      ? { receiptId: order.receiptId, receiptNo: order.receiptNo }
      : null,
  );
  const [error, setError] = useState<string | null>(null);

  function handleConfirmStubPayment() {
    setError(null);
    startTransition(async () => {
      const res = await completeStubGatewayPaymentAction({
        gatewayOrderRef: order.gatewayOrderRef,
        modeCode,
      });
      if (!res.ok) {
        setError(res.error);
        return;
      }
      setDoneReceipt({ receiptId: res.receiptId, receiptNo: res.receiptNo });
    });
  }

  return (
    <div className="mx-auto max-w-lg rounded-xl border border-slate-200 bg-white p-6 shadow-xs">
      <div className="flex items-center gap-2.5 border-b border-slate-200 pb-4">
        <CreditCard className="h-5 w-5 text-teal-600" />
        <div>
          <h1 className="text-base font-semibold text-slate-900">
            Online Fee Payment Checkout
          </h1>
          <p className="text-xs text-slate-500">
            Gateway: <span className="font-mono uppercase">{order.gatewayName}</span> · Order{" "}
            <span className="font-mono">{order.gatewayOrderRef}</span>
          </p>
        </div>
      </div>

      <dl className="mt-4 space-y-2 text-xs">
        <div className="flex justify-between">
          <dt className="text-slate-500">Student</dt>
          <dd className="font-medium text-slate-900">{order.studentName}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-500">Invoice</dt>
          <dd className="font-mono font-medium text-slate-900">{order.invoiceNo}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-slate-500">Payable Amount</dt>
          <dd className="text-sm font-bold text-teal-700">{formatInrAmount(order.amount)}</dd>
        </div>
      </dl>

      {error ? (
        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-800">
          {error}
        </div>
      ) : null}

      {doneReceipt ? (
        <div className="mt-5 space-y-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4 text-xs text-emerald-900">
          <div className="flex items-center gap-2 font-semibold">
            <CheckCircle2 className="h-4 w-4 text-emerald-700" />
            Payment verified &amp; receipt issued: {doneReceipt.receiptNo}
          </div>
          <div className="flex flex-wrap gap-2">
            <Link
              href={`/fees/receipts/${doneReceipt.receiptId}`}
              className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-700 px-3.5 py-2 font-semibold text-white hover:bg-emerald-800"
            >
              <Printer className="h-3.5 w-3.5" /> Print / Download Receipt
            </Link>
            <Link
              href={studentBackHref}
              className="rounded-lg border border-emerald-300 bg-white px-3.5 py-2 font-medium text-emerald-900 hover:bg-emerald-100"
            >
              Return to Fee Ledger
            </Link>
          </div>
        </div>
      ) : (
        <div className="mt-5 space-y-4 rounded-xl border border-slate-200 bg-slate-50 p-4">
          <div className="flex items-start gap-2 text-xs text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-teal-600" />
            <span>
              Development Stub Gateway simulation. In production, the merchant gateway posts to{" "}
              <code className="rounded bg-white px-1 py-0.5">/api/fees/gateway/webhook</code>{" "}
              after card/UPI authentication.
            </span>
          </div>

          <div>
            <label className="mb-1 block text-xs font-medium text-slate-700">
              Online Channel
            </label>
            <select
              value={modeCode}
              onChange={(e) => setModeCode(e.target.value)}
              className="w-full rounded-lg border border-slate-300 bg-white px-2.5 py-2 text-xs"
            >
              <option value="upi">UPI</option>
              <option value="card">Debit / Credit Card</option>
              <option value="neft">Netbanking / NEFT</option>
            </select>
          </div>

          <div className="flex flex-wrap justify-between gap-2">
            <Link
              href={studentBackHref}
              className="rounded-lg border border-slate-300 bg-white px-3.5 py-2 text-xs font-medium text-slate-700 hover:bg-slate-50"
            >
              Cancel
            </Link>
            <button
              type="button"
              onClick={handleConfirmStubPayment}
              disabled={isPending}
              className="rounded-lg bg-teal-600 px-4 py-2 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50"
            >
              {isPending ? "Verifying & Issuing Receipt..." : "Verify & Complete Online Payment"}
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
