import { amountToIndianWords } from "@/lib/billing-math";
import { yearLabel } from "@/lib/counter-rules";
import { formatInrAmount } from "@/lib/fee-calc";
import { formatIndiaDate } from "@/lib/leave-rules";
import { buildLetterhead } from "@/lib/letterhead-rules";
import { REFUND_KIND_LABELS, refundNo } from "@/lib/refund-rules";
import type { RefundDetail } from "@/lib/refunds";

import r from "./receipt.module.css";

/** What the student signs when the money is handed over; the same look as a receipt. */
export function RefundPaper({ refund: x }: { refund: RefundDetail }) {
  const l = buildLetterhead(x.institution);
  const from = x.receipts.flatMap((p) => (p.receiptNo ? [p.receiptNo] : [])).join(", ");
  const facts: Array<[string, string | null]> = [
    ["Refund no.", refundNo(x.requestId)],
    ["Date", x.paidOn ? formatIndiaDate(x.paidOn) : null],
    ["Student", x.name],
    x.rollNo ? ["Roll no.", x.rollNo] : ["Admission no.", x.admissionNo],
    ["Course", `${x.programmeName}, ${yearLabel(x.yearNo)}, ${x.ayLabel}`],
    [x.receipts.length > 1 ? "From receipts" : "From receipt", from],
    ["Reason", x.reason],
    ["Paid by", x.mode],
    ["Number", x.number],
  ];
  return (
    <>
      <style>{"@media print { @page { size: A5 portrait; margin: 9mm; } }"}</style>
      <article className={r.sheet}>
        <header className={r.head}>
          {l.logoUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={l.logoUrl} alt="" />
          ) : null}
          <div>
            <strong>{l.name}</strong>
            {[l.address, l.contactLine, l.registrationLine].map((t) => (t ? <span key={t}>{t}</span> : null))}
          </div>
        </header>
        <div className={r.title}>
          <h2>Refund</h2>
        </div>
        <dl className={r.facts}>
          {facts.map(([k, v]) =>
            v ? (
              <div key={k} style={{ display: "contents" }}>
                <dt>{k}</dt>
                <dd>{v}</dd>
              </div>
            ) : null,
          )}
        </dl>
        <table className={r.lines}>
          <thead>
            <tr>
              <th scope="col">Given back</th>
              <th scope="col">Amount</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>
                {REFUND_KIND_LABELS[x.kind]}, {yearLabel(x.yearNo)}, {x.ayLabel}
              </td>
              <td>{formatInrAmount(x.amount)}</td>
            </tr>
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              <td>{formatInrAmount(x.amount)}</td>
            </tr>
          </tfoot>
        </table>
        <p className={r.words}>{amountToIndianWords(x.amount)}</p>
        {x.studentLeft ? <p className={r.left}>The student left the college. Nothing more is to be paid for this year.</p> : null}
        <p className={r.left}>I received this amount from the college.</p>
        <footer className={r.signs}>
          <span>
            Approved by: {x.decidedBy ?? "–"}
            <br />
            Given by: {x.paidBy ?? "–"}
          </span>
          <span>Signature of the student</span>
        </footer>
      </article>
    </>
  );
}
