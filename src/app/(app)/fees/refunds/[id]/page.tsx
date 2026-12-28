import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import f from "@/components/fees/fees.module.css";
import r from "@/components/fees/receipt.module.css";
import { RefundPaper } from "@/components/fees/refund-paper";
import { ApproveRefund, PayRefund, RefuseRefund, TakeBackRefund } from "@/components/fees/refund-steps";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { listPayModesFor } from "@/lib/counter";
import { clock, yearLabel } from "@/lib/counter-rules";
import { FEES_STUDENTS, FEES_STUDENTS_PATH } from "@/lib/fees-overview";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { REFUND_KIND_LABELS, refundNo, refundStatusText, refundSteps } from "@/lib/refund-rules";
import { getRefund, REFUNDS_PATH, REFUNDS_VIEW } from "@/lib/refunds";

export const dynamic = "force-dynamic";

const when = (at: string) => `${formatIndiaDate(at.slice(0, 10))}, ${clock(at)}`;

/** One refund: what it is, what it does to the bill, the next step, and the paper once it is paid. */
export default async function RefundPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ id }, sp, session] = await Promise.all([params, searchParams, requireAnyPermission(REFUNDS_VIEW)]);
  const requestId = Number(id);
  if (!Number.isSafeInteger(requestId) || requestId <= 0) notFound();
  const x = await getRefund(requestId);
  if (!x) notFound();

  const may = refundSteps(
    { status: x.status, askedBy: x.askedById },
    {
      userId: session.userId,
      asks: hasPermission(session, "fees.refund.request"),
      approves: hasPermission(session, "fees.refund.approve"),
      pays: hasPermission(session, "fees.payment.collect"),
    },
  );
  const line = `${rupees(x.amount)} for ${x.name}`;
  const moves = x.kind === "credit_transfer";
  const paper = x.status === "paid" && !moves && x.amount > 0;
  const effect = [
    x.kind === "caution_deposit" && x.deposit !== null && x.deposit > x.amount ? `${rupees(x.deposit - x.amount)} of the deposit pays what is left on the bill.` : "",
    x.bill && x.bill.closed > 0 ? `The student left: ${rupees(x.bill.closed)} comes off the bill.` : "",
    moves ? `It moves to ${x.target?.label ?? "the other year"} at once.` : "",
  ]
    .filter(Boolean)
    .join(" ");

  const facts: Array<[string, ReactNode]> = [
    ["Status", refundStatusText(x)],
    ["What for", REFUND_KIND_LABELS[x.kind]],
    ...(x.target ? ([["To", <Link key="to" href={`${FEES_STUDENTS_PATH}/${x.target.enrollmentId}`} className={sky.link}>{x.target.label}</Link>]] as Array<[string, ReactNode]>) : []),
    ["Reason", x.reason],
    ...(x.receipts.length > 0
      ? ([
          [
            x.receipts.length > 1 ? "From receipts" : "From receipt",
            x.receipts.map((p, i) => (
              <span key={i}>
                {p.receiptId ? (
                  <Link href={`/fees/receipts/${p.receiptId}`} className={sky.link}>
                    {p.receiptNo}
                  </Link>
                ) : (
                  "Payment"
                )}
                {x.receipts.length > 1 ? `, ${rupees(p.amount)}` : ""}
              </span>
            )),
          ],
        ] as Array<[string, ReactNode]>)
      : []),
    ["Asked by", `${x.askedBy ?? "–"}, ${when(x.askedAt)}`],
    ...(x.decidedAt
      ? ([[x.status === "refused" ? "Refused by" : x.status === "withdrawn" ? "Taken back by" : "Approved by", `${x.decidedBy ?? "–"}, ${when(x.decidedAt)}`]] as Array<[string, ReactNode]>)
      : []),
    ...(x.decisionNote ? ([["Why", x.decisionNote]] as Array<[string, ReactNode]>) : []),
    ...(x.paidAt && !moves && x.amount > 0
      ? ([
          ["Paid by", `${x.paidBy ?? "–"}, ${when(x.paidAt)}`],
          ["How", [x.mode, x.number].filter(Boolean).join(", ") || "–"],
        ] as Array<[string, ReactNode]>)
      : []),
  ];

  return (
    <div>
      <div className={paper ? r.screen : undefined}>
        <SkyPage>
          <SkyHero
            badge="Fees"
            title={`Refund of ${rupees(x.amount)}`}
            back={{ href: REFUNDS_PATH }}
            text={
              <>
                {hasAnyPermission(session, FEES_STUDENTS) ? (
                  <Link href={`${FEES_STUDENTS_PATH}/${x.enrollmentId}`} className={sky.link}>
                    {x.name}
                  </Link>
                ) : (
                  x.name
                )}
                , {x.programmeName}, {yearLabel(x.yearNo)}. <span className={f.whole}>{refundNo(x.requestId)}</span>
              </>
            }
            actions={
              <>
                {may.takeBack ? <TakeBackRefund requestId={requestId} line={line} /> : null}
                {may.refuse ? <RefuseRefund requestId={requestId} line={line} /> : null}
                {may.approve ? <ApproveRefund requestId={requestId} line={line} effect={effect || null} /> : null}
                {may.pay ? <PayRefund requestId={requestId} line={line} modes={await listPayModesFor(session)} /> : null}
                {paper ? <PrintButton primary /> : null}
              </>
            }
          />
          <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
          {may.why ? <p className={`${sky.hint} ${f.why}`}>{may.why}</p> : null}
          <div className={paper ? f.abovePaper : f.counter}>
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>The refund</h2>
              </div>
              <dl className={`${f.facts} ${f.inCard}`}>
                {facts.map(([k, v]) => (
                  <div key={k} style={{ display: "contents" }}>
                    <dt>{k}</dt>
                    <dd>{v}</dd>
                  </div>
                ))}
              </dl>
            </section>
            {x.bill ? (
              <section className={`${sky.card} ${sky.rise}`}>
                <div className={st.head}>
                  <h2>The bill</h2>
                </div>
                <ul className={f.lines}>
                  {(
                    [
                      ["To pay for this year", rupees(x.bill.total)],
                      ["Paid", rupees(x.bill.paid)],
                      ["Left to pay now", rupees(x.bill.left)],
                    ] as const
                  ).map(([k, v]) => (
                    <li key={k}>
                      <span>{k}</span>
                      <b>{v}</b>
                    </li>
                  ))}
                  {x.status === "asked" && x.deposit ? (
                    <li>
                      <span>Caution deposit, comes off the bill</span>
                      <b className={f.off}>− {rupees(x.deposit)}</b>
                    </li>
                  ) : null}
                  {x.bill.closed > 0 ? (
                    <li>
                      <span>Not to be paid, the student left</span>
                      <b className={f.off}>− {rupees(x.bill.closed)}</b>
                    </li>
                  ) : null}
                  <li className={f.total}>
                    <span>Left to pay after this refund</span>
                    <b>{rupees(x.bill.leftAfter)}</b>
                  </li>
                </ul>
              </section>
            ) : null}
          </div>
        </SkyPage>
      </div>
      {paper ? <RefundPaper refund={x} /> : null}
    </div>
  );
}
