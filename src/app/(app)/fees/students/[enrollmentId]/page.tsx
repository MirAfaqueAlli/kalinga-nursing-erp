import { FileText } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AccountFigures, BillCard, InstalmentsCard, owedOf, PaymentsCard } from "@/components/fees/account-cards";
import {
  ChargeButton,
  CreditButton,
  DepositButton,
  PlanButton,
  RefundButton,
  RemoveCharge,
} from "@/components/fees/fee-dialogs";
import f from "@/components/fees/fees.module.css";
import { YearChips } from "@/components/fees/year-chips";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getStudentFeeAccount } from "@/lib/billing";
import { COUNTER_PATH, listCounterYears } from "@/lib/counter";
import { yearLabel } from "@/lib/counter-rules";
import { todayCollegeIso } from "@/lib/fees";
import { FEES_STUDENTS, FEES_STUDENTS_PATH } from "@/lib/fees-overview";
import { rupees } from "@/lib/fees-overview-rules";
import { listPlanOptions, loadStudentFee } from "@/lib/give-fees";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getRefundOptions } from "@/lib/refunds";
import { listSentReminders, SENT_WORDS } from "@/lib/reminders";

export const dynamic = "force-dynamic";

/** One student: what the year costs, when it is due, what was paid, and everything the office can change. */
export default async function StudentFeePage({
  params,
  searchParams,
}: {
  params: Promise<{ enrollmentId: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ enrollmentId }, sp, session] = await Promise.all([params, searchParams, requireAnyPermission(FEES_STUDENTS)]);
  const id = Number(enrollmentId);
  if (!Number.isSafeInteger(id) || id <= 0) notFound();
  const account = await getStudentFeeAccount(id);
  if (!account) notFound();

  const can = (code: string) => hasPermission(session, code);
  const assigns = can("fees.billing.assign");
  const asksRefund = can("fees.refund.request");
  const en = account.enrollment;
  const today = todayCollegeIso();
  const [years, fee, plans, back, reminders] = await Promise.all([
    listCounterYears(en.studentId),
    loadStudentFee(id),
    assigns ? listPlanOptions() : [],
    getRefundOptions(id),
    listSentReminders({ studentId: en.studentId, limit: 20 }),
  ]);
  const billed = account.invoice !== null;
  // A deposit nobody paid yet is not the student's money.
  const deposit = account.dues.totalPaid > 0 ? back.deposit : 0;
  const owed = owedOf(account);
  const yearName = `${en.programmeName}, ${yearLabel(en.yearNo)}, ${en.ayLabel}`;
  const wrong = fee.wrongFee
    ? `This bill has the fee of another year (${fee.wrongFee}). ${fee.fee ? "Saving the instalments again puts the right fee on it." : "The fee of this year is not set yet."}`
    : undefined;
  const plan = (first: boolean) =>
    assigns && fee.fee ? (
      <PlanButton
        enrollmentId={id}
        plans={plans}
        today={today}
        first={first}
        note={fee.wrongFee ? `The bill will get the right fee: ${fee.fee.name}.` : undefined}
      />
    ) : null;

  return (
    <SkyPage>
      <SkyHero
        badge="Fees"
        title={en.studentName}
        text={[en.rollNo ?? en.admissionNo, yearName].join(", ")}
        back={{ href: FEES_STUDENTS_PATH }}
        actions={
          billed && owed > 0 && can("fees.payment.collect") ? (
            <Link href={`${COUNTER_PATH}?enrollmentId=${id}`} className={`${sky.button} ${sky.primary}`}>
              Collect
            </Link>
          ) : undefined
        }
      />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      <SkyBanner tone="error" message={wrong} />
      <div className={f.years}>
        <YearChips years={years} open={id} href={(x) => `${FEES_STUDENTS_PATH}/${x}`} label="Years of this student" />
      </div>

      {!billed ? (
        <section className={`${sky.card} ${sky.rise}`}>
          {fee.fee ? (
            <SkyEmpty icon={<FileText size={22} aria-hidden />} title="No fees given yet" text={yearName} action={plan(true)} />
          ) : (
            <SkyEmpty
              icon={<FileText size={22} aria-hidden />}
              title="The fee of this year is not set"
              text={yearName}
              action={
                can("fees.structure.view") ? (
                  <Link href="/fees/setup" className={`${sky.button} ${sky.primary}`}>
                    Set the fee
                  </Link>
                ) : undefined
              }
            />
          )}
        </section>
      ) : (
        <>
          <AccountFigures account={account} />
          <div className={f.counter}>
            <div className={f.stack}>
              <InstalmentsCard account={account} today={today} action={plan(!account.assignedPlan)} />
              <PaymentsCard
                account={account}
                button={(p, left) =>
                  asksRefund && left > 0 ? <RefundButton enrollmentId={id} paymentId={p.paymentId} receiptNo={p.receiptNo} left={left} /> : null
                }
              />
            </div>
            <div className={f.stack}>
              <BillCard
                account={account}
                action={
                  assigns ? <ChargeButton enrollmentId={id} today={today} /> : null
                }
                extra={(l) => {
                  if (l.source === "extra_charge" && l.referenceId === null) {
                    const own = account.installments.find((i) => i.chargeLineId === l.lineId);
                    return {
                      note: own ? `Last date ${formatIndiaDate(own.dueDate)}` : null,
                      button: assigns && !(own && own.paidAmount > 0) ? <RemoveCharge lineId={l.lineId} line={`${l.description}, ${rupees(l.amount)}`} /> : null,
                    };
                  }
                  return {};
                }}
              />
              {back.creditBalance > 0 || deposit > 0 ? (
                <section className={`${sky.card} ${sky.rise}`}>
                  <div className={st.head}>
                    <h2>Money that belongs to the student</h2>
                  </div>
                  <ul className={f.lines}>
                    {back.creditBalance > 0 ? (
                      <li>
                        <span>
                          Paid too much
                          {back.creditAsked > 0 ? <small className={f.asked}>{rupees(back.creditAsked)} asked back, waiting</small> : null}
                        </span>
                        <b>{rupees(back.creditBalance)}</b>
                        {asksRefund && back.availableCredit > 0 ? (
                          <CreditButton enrollmentId={id} available={back.availableCredit} years={back.otherYears} />
                        ) : null}
                      </li>
                    ) : null}
                    {deposit > 0 ? (
                      <li>
                        <span>
                          Caution deposit
                          {back.depositAsked ? <small className={f.asked}>Asked back, waiting</small> : null}
                        </span>
                        <b>{rupees(deposit)}</b>
                        {asksRefund && !back.depositAsked ? <DepositButton enrollmentId={id} held={deposit} left={account.dues.totalDue} /> : null}
                      </li>
                    ) : null}
                  </ul>
                </section>
              ) : null}
              {reminders.rows.length > 0 ? (
                <section className={`${sky.card} ${sky.rise}`}>
                  <div className={st.head}>
                    <h2>Reminders sent</h2>
                  </div>
                  <ul className={f.lines}>
                    {reminders.rows.map((x) => (
                      <li key={x.logId}>
                        <span>
                          {formatIndiaDate(x.at.slice(0, 10))}
                          <small>
                            {x.to}, {x.channel === "sms" ? "SMS" : "email"}
                          </small>
                        </span>
                        <small className={x.status === "failed" ? f.late : undefined}>{SENT_WORDS[x.status]}</small>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
            </div>
          </div>
        </>
      )}
    </SkyPage>
  );
}
