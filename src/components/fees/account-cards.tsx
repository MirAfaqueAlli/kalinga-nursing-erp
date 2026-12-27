import Link from "next/link";
import type { ReactNode } from "react";

import a from "@/components/admissions/admissions.module.css";
import { SkyBand, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import type { StudentFeeAccountDTO } from "@/lib/billing";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { VOID_LABEL } from "@/lib/receipt-rules";

import f from "./fees.module.css";

type Account = StudentFeeAccountDTO;
type Line = Account["lines"][number];
type Payment = Account["payments"][number];

/** Everything still to pay today, with the late fine the nightly run has not added yet. */
export const owedOf = (x: Account) => Math.round((x.dues.totalDue + x.applicableLateFine.totalFine) * 100) / 100;

/** What the student has to pay, what came in and what is left. */
export function AccountFigures({ account }: { account: Account }) {
  const d = account.dues;
  const fine = Math.round((d.fineAmount + account.applicableLateFine.totalFine) * 100) / 100;
  return (
    <div className={`${a.bandWrap} ${sky.rise}`}>
      <SkyBand
        label="Fees of this year"
        items={[
          { label: "Total fees", value: rupees(d.totalAmount) },
          ...(d.discountAmount > 0 ? [{ label: "Taken off", value: rupees(d.discountAmount) }] : []),
          ...(fine > 0 ? [{ label: "Late fine", value: rupees(fine) }] : []),
          { label: "Paid", value: rupees(d.totalPaid) },
          { label: "Left to pay", value: rupees(owedOf(account)) },
          ...(d.overdue > 0 ? [{ label: "Overdue", value: rupees(d.overdue) }] : []),
        ]}
      />
    </div>
  );
}

export function InstalmentsCard({ account, today, action }: { account: Account; today: string; action?: ReactNode }) {
  const fines = new Map(account.applicableLateFine.breakdown.map((b) => [b.installmentNo, b.fineAmount]));
  return (
    <section className={`${sky.card} ${sky.rise}`}>
      <div className={st.head}>
        <h2>Instalments</h2>
        {action}
      </div>
      <div className={sky.tableWrap}>
        <table className={`${sky.table} ${f.instalments}`}>
          <thead>
            <tr>
              <th scope="col">Last date</th>
              <th scope="col" className={sky.num}>Amount</th>
              <th scope="col" className={sky.num}>Paid</th>
              <th scope="col" className={sky.num}>Left</th>
            </tr>
          </thead>
          <tbody>
            {account.installments.filter((i) => i.amount > 0 || i.paidAmount > 0).map((i) => {
              const fine = fines.get(i.installmentNo) ?? 0;
              return (
                <tr key={i.installmentId}>
                  <td>
                    {formatIndiaDate(i.dueDate)}
                    {i.chargeName ? <small className={f.sub}>{i.chargeName}</small> : null}
                    {i.balanceDue > 0 && i.dueDate < today ? <small className={f.late}>Overdue</small> : null}
                  </td>
                  <td className={sky.num}>{rupees(i.amount)}</td>
                  <td className={sky.num}>{rupees(i.paidAmount)}</td>
                  <td className={sky.num}>
                    <b>{i.balanceDue > 0 ? rupees(i.balanceDue) : "Paid"}</b>
                    {fine > 0 ? <small className={f.late}>+ {rupees(fine)} fine</small> : null}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** A training fee that was taken back; nobody gives discounts. */
const isTakenOff = (l: Line) => l.source === "concession";

/** What the bill is made of: fees and charges first, then what was taken off. */
export function BillCard({
  account,
  action,
  extra,
}: {
  account: Account;
  action?: ReactNode;
  /** What stands under a line, and the button at its end. */
  extra?: (line: Line) => { note?: ReactNode; button?: ReactNode };
}) {
  const lines = [...account.lines.filter((l) => !isTakenOff(l)), ...account.lines.filter(isTakenOff)];
  const reasons = new Map(account.concessions.map((x) => [x.concessionId, x.reason]));
  const name = (l: Line): string => {
    return (isTakenOff(l) && l.referenceId ? reasons.get(l.referenceId) : null) ?? l.description;
  };
  const total = Math.round(account.dues.netTotal * 100) / 100;
  return (
    <section className={`${sky.card} ${sky.rise}`}>
      <div className={st.head}>
        <h2>The bill</h2>
        {action}
      </div>
      <ul className={f.lines}>
        {lines.map((l) => {
          const x = extra?.(l) ?? {};
          return (
            <li key={l.lineId}>
              <span>
                {name(l)}
                {x.note ? <small>{x.note}</small> : null}
              </span>
              <b className={l.amount < 0 ? f.off : undefined}>{l.amount < 0 ? `− ${rupees(-l.amount)}` : rupees(l.amount)}</b>
              {x.button}
            </li>
          );
        })}
        <li className={f.total}>
          <span>Total</span>
          <b>{rupees(total)}</b>
        </li>
      </ul>
    </section>
  );
}

const WAITS = new Set(["requested", "pending", "approved"]);

export function PaymentsCard({ account, button }: { account: Account; button?: (p: Payment, left: number) => ReactNode }) {
  if (account.payments.length === 0) return null;
  return (
    <section className={`${sky.card} ${sky.rise}`}>
      <div className={st.head}>
        <h2>Payments</h2>
      </div>
      <ul className={f.lines}>
        {account.payments.map((p) => {
          const asked = account.refunds.filter((r) => r.paymentId === p.paymentId && WAITS.has(r.status)).reduce((n, r) => n + r.amount, 0);
          // `refundedAmount` counts the refunds still waiting too.
          const left = p.isReversal || p.voided ? 0 : Math.round((p.amount - p.refundedAmount) * 100) / 100;
          const given = p.isReversal ? 0 : Math.round((p.refundedAmount - asked) * 100) / 100;
          return (
            <li key={p.paymentId}>
              <span>
                {p.receiptId ? <Link href={`/fees/receipts/${p.receiptId}`}>{p.receiptNo}</Link> : p.isReversal ? (p.voided ? VOID_LABEL[p.voided] : "Money given back") : "Payment"}
                <small>{[formatIndiaDate(p.paidOn.slice(0, 10)), p.modeLabel, p.transactionRef].filter(Boolean).join(", ")}</small>
                {p.voided && !p.isReversal ? <small className={f.late}>{VOID_LABEL[p.voided]}</small> : null}
                {asked > 0 ? <small className={f.asked}>Refund of {rupees(asked)} asked</small> : null}
                {given > 0 ? <small>{rupees(given)} given back</small> : null}
              </span>
              <b className={p.amount < 0 ? f.off : undefined}>{p.amount < 0 ? `− ${rupees(-p.amount)}` : rupees(p.amount)}</b>
              {button?.(p, left)}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
