import Link from "next/link";
import { redirect } from "next/navigation";

import { Badge, Stat, inputCls, labelCls, primaryBtn, theadRow } from "@/components/library/library-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { formatInrAmount } from "@/lib/fee-calc";
import { todayCollegeIso } from "@/lib/fees";
import { formatIndiaDate } from "@/lib/leave-rules";
import { isOnlinePaymentOn } from "@/lib/payment-gateway";
import { getSettlementLines, listSettlements, listUnsettledOnlinePayments } from "@/lib/settlements";

import { recordSettlementAction } from "../day-close-actions";

export const dynamic = "force-dynamic";

const LINE_BADGE = {
  matched: <Badge color="green">Matched</Badge>,
  amount_mismatch: <Badge color="red">Amount differs</Badge>,
  unmatched: <Badge color="amber">No payment found</Badge>,
  duplicate: <Badge color="red">Duplicate</Badge>,
};

export default async function SettlementsPage({
  searchParams,
}: {
  searchParams: Promise<{ id?: string; error?: string; notice?: string }>;
}) {
  await requirePermission("fees.settlement.manage");
  // Hidden until the college has a payment company; then it goes back into the menu.
  if (!isOnlinePaymentOn()) redirect("/fees");
  const sp = await searchParams;
  const selectedId = Number(sp.id);
  const [settlements, unsettled] = await Promise.all([listSettlements(50), listUnsettledOnlinePayments(3)]);
  const selected = Number.isInteger(selectedId) ? settlements.find((s) => s.settlementId === selectedId) : undefined;
  const lines = selected ? await getSettlementLines(selected.settlementId) : [];
  const late = unsettled.filter((u) => u.late);

  return (
    <div className="space-y-6">
      <PageHeader
        title="Online Settlements"
        description="Match each payment-gateway payout to the bank: paste the gateway's settlement report and every line is checked against the online payments the ERP recorded."
        backHref="/fees"
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="Online payments not yet settled" value={unsettled.length} />
        <Stat
          label="Waiting over 3 days"
          value={late.length}
          hint={late.length > 0 ? "Chase these with the gateway" : "Nothing overdue"}
        />
        <Stat label="Unsettled value" value={formatInrAmount(unsettled.reduce((s, u) => s + u.amount, 0))} />
      </div>

      {selected ? (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h2 className="text-base font-semibold text-slate-900">
              {selected.gatewayName} · {selected.settlementRef} · {formatIndiaDate(selected.settledOn)}
            </h2>
            <Link href="/fees/settlements" className="text-xs text-teal-700 hover:underline">
              Close
            </Link>
          </div>
          <p className="text-sm text-slate-600">
            Gross {formatInrAmount(selected.gross)} − fee {formatInrAmount(selected.fee)} − tax {formatInrAmount(selected.tax)} ={" "}
            {formatInrAmount(selected.gross - selected.fee - selected.tax)}; bank credited {formatInrAmount(selected.net)}
            {selected.difference !== 0 ? (
              <span className="font-semibold text-red-700"> (differs by {formatInrAmount(selected.difference)})</span>
            ) : null}
            .
          </p>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className={theadRow}>
                  <th className="px-3 py-2">Gateway ref</th>
                  <th className="px-3 py-2 text-right">Amount</th>
                  <th className="px-3 py-2 text-right">Fee + tax</th>
                  <th className="px-3 py-2">Result</th>
                  <th className="px-3 py-2">ERP payment</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {lines.map((l) => (
                  <tr key={l.lineId}>
                    <td className="px-3 py-2 font-mono text-xs">{l.gatewayRef}</td>
                    <td className="px-3 py-2 text-right">{formatInrAmount(l.amount)}</td>
                    <td className="px-3 py-2 text-right text-slate-500">{formatInrAmount(l.fee + l.tax)}</td>
                    <td className="px-3 py-2">{LINE_BADGE[l.matchStatus]}</td>
                    <td className="px-3 py-2 text-xs">
                      {l.paymentId && l.enrollmentId ? (
                        <Link href={`/fees/students/${l.enrollmentId}`} className="text-teal-700 hover:underline">
                          {l.receiptNo ?? `#${l.paymentId}`} · {l.studentName}
                          {l.paymentAmount !== null && l.paymentAmount !== l.amount ? ` (ERP ${formatInrAmount(l.paymentAmount)})` : ""}
                        </Link>
                      ) : (
                        "—"
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {selected.note ? <p className="text-xs text-slate-500">Note: {selected.note}</p> : null}
        </section>
      ) : null}

      <form action={recordSettlementAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">Record a settlement</h2>
        <div className="grid gap-3 sm:grid-cols-4">
          <label className="space-y-1">
            <span className={labelCls}>Gateway</span>
            <input name="gatewayName" required maxLength={40} defaultValue="Razorpay" className={inputCls} />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>Settlement / UTR ref</span>
            <input name="settlementRef" required minLength={3} maxLength={100} className={inputCls} />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>Credited on</span>
            <input type="date" name="settledOn" required max={todayCollegeIso()} className={inputCls} />
          </label>
          <label className="space-y-1">
            <span className={labelCls}>Amount credited to bank (₹)</span>
            <input name="netAmount" required inputMode="decimal" className={inputCls} />
          </label>
        </div>
        <label className="block space-y-1">
          <span className={labelCls}>Settlement lines (paste CSV from the gateway report)</span>
          <textarea
            name="lines"
            required
            rows={8}
            placeholder={"payment_id,amount,fee,tax\npay_Nx1a2b3c,25000,500,90"}
            className={`${inputCls} font-mono text-xs`}
          />
          <span className="block text-[11px] text-slate-500">
            Needs a header row with a reference column (payment_id, order_id, reference, utr…) and amount; fee and tax are optional.
            Comma- or tab-separated, so you can paste straight from a spreadsheet.
          </span>
        </label>
        <label className="block space-y-1">
          <span className={labelCls}>Note (optional)</span>
          <input name="note" maxLength={255} className={inputCls} />
        </label>
        <div className="flex justify-end">
          <button className={primaryBtn}>Match &amp; save</button>
        </div>
      </form>

      <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-700">Settlements</div>
        <table className="w-full text-sm">
          <thead>
            <tr className={theadRow}>
              <th className="px-4 py-2">Credited on</th>
              <th className="px-4 py-2">Gateway / ref</th>
              <th className="px-4 py-2 text-right">Lines matched</th>
              <th className="px-4 py-2 text-right">Bank credit</th>
              <th className="px-4 py-2">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {settlements.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No settlements recorded yet.
                </td>
              </tr>
            ) : (
              settlements.map((s) => (
                <tr key={s.settlementId} className={s.settlementId === selected?.settlementId ? "bg-teal-50/50" : undefined}>
                  <td className="px-4 py-2">{formatIndiaDate(s.settledOn)}</td>
                  <td className="px-4 py-2">
                    <Link href={`/fees/settlements?id=${s.settlementId}`} className="font-medium text-teal-700 hover:underline">
                      {s.gatewayName} · {s.settlementRef}
                    </Link>
                  </td>
                  <td className="px-4 py-2 text-right">
                    {s.matchedCount} / {s.lineCount}
                  </td>
                  <td className="px-4 py-2 text-right">{formatInrAmount(s.net)}</td>
                  <td className="px-4 py-2">
                    {s.status === "reconciled" ? <Badge color="green">Reconciled</Badge> : <Badge color="red">Exceptions</Badge>}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </section>

      {unsettled.length > 0 ? (
        <section className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <div className="border-b border-slate-200 bg-slate-50 px-4 py-3 text-xs font-semibold text-slate-700">
            Online payments awaiting settlement
          </div>
          <table className="w-full text-sm">
            <thead>
              <tr className={theadRow}>
                <th className="px-4 py-2">Paid on</th>
                <th className="px-4 py-2">Student</th>
                <th className="px-4 py-2">Gateway ref</th>
                <th className="px-4 py-2 text-right">Amount</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {unsettled.map((u) => (
                <tr key={u.paymentId} className={u.late ? "bg-amber-50" : undefined}>
                  <td className="px-4 py-2">
                    {formatIndiaDate(u.paidOn.slice(0, 10))}
                    {u.late ? <span className="ml-2 text-[11px] font-semibold text-amber-800">over 3 days</span> : null}
                  </td>
                  <td className="px-4 py-2">
                    <Link href={`/fees/students/${u.enrollmentId}`} className="hover:underline">
                      {u.studentName}
                    </Link>
                    {u.receiptNo ? <span className="ml-1 text-xs text-slate-500">{u.receiptNo}</span> : null}
                  </td>
                  <td className="px-4 py-2 font-mono text-xs">{u.transactionRef ?? u.orderRef ?? "—"}</td>
                  <td className="px-4 py-2 text-right font-semibold">{formatInrAmount(u.amount)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ) : null}
    </div>
  );
}
