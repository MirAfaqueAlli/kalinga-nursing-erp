import { CheckCircle2, FileText, Search, Users } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { CollectForm } from "@/components/fees/collect-form";
import f from "@/components/fees/fees.module.css";
import { YearChips } from "@/components/fees/year-chips";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getStudentFeeAccount } from "@/lib/billing";
import {
  COUNTER_PATH,
  findForCounter,
  getBillFor,
  isDayClosed,
  listCounterDay,
  listCounterYears,
  listPayModesFor,
  type CounterEntry,
} from "@/lib/counter";
import { clock, yearLabel, type CounterInstallment } from "@/lib/counter-rules";
import { summariseCounterDay } from "@/lib/day-close-rules";
import { todayCollegeIso } from "@/lib/fees";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { VOID_LABEL } from "@/lib/receipt-rules";
import { getSetting } from "@/lib/settings";

export const dynamic = "force-dynamic";

const studentHref = (enrollmentId: number, q: string) => `${COUNTER_PATH}?${new URLSearchParams({ ...(q ? { q } : {}), enrollmentId: String(enrollmentId) })}`;

/** Find a student, take the money, print the receipt; and what was taken today. */
export default async function CollectFeesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requireAnyPermission(["fees.payment.collect", "fees.billing.view"])]);
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const id = Number(sp.enrollmentId);
  const account = Number.isSafeInteger(id) && id > 0 ? await getStudentFeeAccount(id) : null;

  return (
    <SkyPage>
      <SkyHero badge="Fees" title="Collect Fees" back={{ href: "/fees" }} />
      <LeaveFilter
        key={`${q}:${account?.enrollment.enrollmentId ?? ""}`}
        action={COUNTER_PATH}
        hidden={{}}
        q={q}
        searchPlaceholder="Find a student: name or number"
        selects={[]}
        clearHref={q || account ? COUNTER_PATH : null}
      />
      {account ? (
        <Student account={account} q={q} collects={hasPermission(session, "fees.payment.collect")} assigns={hasPermission(session, "fees.billing.assign")} removesFine={hasPermission(session, "fees.fine.waive")} userId={session.userId} user={{ isSuper: session.isSuper, permissions: session.permissions }} />
      ) : q ? (
        <Found q={q} />
      ) : (
        <Today everybody={hasPermission(session, "fees.dayclose.review")} userId={session.userId} />
      )}
    </SkyPage>
  );
}

async function Found({ q }: { q: string }) {
  const { list, more } = await findForCounter(q);
  return (
    <section className={`${sky.card} ${sky.rise}`}>
      {list.length === 0 ? (
        <SkyEmpty icon={<Search size={22} aria-hidden />} title="No student found" text="Try another name or number." />
      ) : (
        <>
          <ul className={f.found}>
            {list.map((x) => (
              <li key={x.studentId}>
                <Link href={studentHref(x.enrollmentId, q)}>
                  <span>
                    <strong>{x.name}</strong>
                    <small>{[x.rollNo ?? x.admissionNo, x.programmeName, yearLabel(x.yearNo), x.current ? null : "Not a student now"].filter(Boolean).join(", ")}</small>
                  </span>
                  <span className={f.owes}>
                    {x.due > 0 ? <b>{rupees(x.due)}</b> : <b className={f.quiet}>{x.noBill ? "No bill yet" : "Paid"}</b>}
                    {x.overdue > 0 ? <em>{rupees(x.overdue)} overdue</em> : null}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
          {more > 0 ? <p className={f.more}>{more} more. Type more of the name or the number.</p> : null}
        </>
      )}
    </section>
  );
}

async function Student({
  account,
  q,
  collects,
  assigns,
  removesFine,
  userId,
  user,
}: {
  account: NonNullable<Awaited<ReturnType<typeof getStudentFeeAccount>>>;
  q: string;
  collects: boolean;
  assigns: boolean;
  removesFine: boolean;
  userId: number;
  user: { isSuper: boolean; permissions: string[] };
}) {
  const en = account.enrollment;
  const today = todayCollegeIso();
  const [years, bill, modes, closed, fineSetting] = await Promise.all([
    listCounterYears(en.studentId),
    getBillFor(en.enrollmentId),
    listPayModesFor(user),
    isDayClosed(userId, today),
    getSetting<boolean>("fees.allow_late_fine_waiver", true),
  ]);
  const late = account.applicableLateFine;
  const fineToAdd = new Map(late.breakdown.map((b) => [b.installmentNo, b.fineAmount]));
  const installments: CounterInstallment[] = account.installments.filter((i) => i.amount > 0 || i.paidAmount > 0).map((i) => ({
    no: i.installmentNo,
    name: i.chargeName,
    due: i.dueDate,
    amount: i.amount,
    paid: i.paidAmount,
    left: i.balanceDue,
    overdue: i.balanceDue > 0 && i.dueDate < today,
    fineToAdd: fineToAdd.get(i.installmentNo) ?? 0,
    fineInside: late.postedUnpaidByInstallment[i.installmentId] ?? 0,
  }));
  const owed = Math.round((account.dues.totalDue + late.totalFine) * 100) / 100;
  const yearName = `${yearLabel(en.yearNo)}, ${en.ayLabel}`;

  return (
    <>
      <section className={`${sky.card} ${sky.rise} ${f.person}`}>
        <div className={f.who}>
          <div>
            <h2>{en.studentName}</h2>
            <p>{[en.rollNo ?? en.admissionNo, en.programmeName, yearName].join(", ")}</p>
          </div>
          <div className={f.owed}>
            {bill ? (
              <>
                <strong>{rupees(owed)}</strong>
                <span>{account.dues.overdue > 0 ? <em>{rupees(account.dues.overdue)} overdue</em> : "left to pay"}</span>
              </>
            ) : null}
            <Link href={`/fees/students/${en.enrollmentId}`}>Full account</Link>
          </div>
        </div>
        <YearChips years={years} open={en.enrollmentId} href={(id) => studentHref(id, q)} label="Which year the money is for" />
      </section>

      {!bill ? (
        <section className={`${sky.card} ${sky.rise}`}>
          <SkyEmpty
            icon={<FileText size={22} aria-hidden />}
            title="No bill yet"
            text={`${en.studentName} has no fees for ${yearName}.`}
            action={
              assigns ? (
                <Link href={`/fees/students/${en.enrollmentId}`} className={`${sky.button} ${sky.primary}`}>
                  Give the fees
                </Link>
              ) : undefined
            }
          />
        </section>
      ) : (
        <div className={f.counter}>
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={st.head}>
              <h2>Instalments</h2>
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
                  {installments.map((i) => (
                    <tr key={i.no}>
                      <td>
                        {formatIndiaDate(i.due)}
                        {i.name ? <small className={f.sub}>{i.name}</small> : null}
                        {i.overdue ? <small className={f.late}>Overdue</small> : null}
                      </td>
                      <td className={sky.num}>{rupees(i.amount)}</td>
                      <td className={sky.num}>{rupees(i.paid)}</td>
                      <td className={sky.num}>
                        <b>{i.left > 0 ? rupees(i.left) : "Paid"}</b>
                        {i.fineToAdd > 0 ? <small className={f.late}>+ {rupees(i.fineToAdd)} fine</small> : null}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>

          <section className={`${sky.card} ${sky.rise}`}>
            {owed <= 0 ? (
              <SkyEmpty icon={<CheckCircle2 size={22} aria-hidden />} title="Everything is paid" text={yearName} />
            ) : !collects ? (
              <SkyEmpty icon={<Users size={22} aria-hidden />} title="Only the accounts office takes money" />
            ) : (
              <>
                <div className={st.head}>
                  <h2>Take a payment</h2>
                </div>
                {closed ? (
                  <div className={f.closed}>
                    <SkyBanner tone="error" message="You closed your day today, so money can't be taken for today. The Principal can open your day again." />
                  </div>
                ) : null}
                <CollectForm
                  key={`${en.enrollmentId}:${account.payments.reduce((n, p) => Math.max(n, p.paymentId), 0)}`}
                  enrollmentId={en.enrollmentId}
                  name={en.studentName}
                  modes={modes}
                  installments={installments}
                  today={today}
                  earliest={bill.earliest}
                  canRemoveFine={removesFine && fineSetting}
                />
              </>
            )}
          </section>
        </div>
      )}
    </>
  );
}

/** A cashier sees their own receipts; whoever checks the closed days sees everybody's. */
async function Today({ everybody, userId }: { everybody: boolean; userId: number }) {
  const today = todayCollegeIso();
  const list = await listCounterDay(today, everybody ? null : userId);
  const { modes } = summariseCounterDay(list.filter((x) => !x.voided).map((x) => ({ mode: x.mode, modeLabel: x.modeLabel, amountPaise: Math.round(x.amount * 100), gatewayStatus: null })));
  const total = modes.reduce((n, m) => n + m.netPaise, 0) / 100;
  return (
    <>
      {list.length > 0 ? (
        <div className={`${a.bandWrap} ${sky.rise}`}>
          <SkyBand label="Money today" items={[{ label: "Total today", value: rupees(total) }, ...modes.map((m) => ({ label: m.label, value: rupees(m.netPaise / 100) }))]} />
        </div>
      ) : null}
      <section className={`${sky.card} ${sky.rise}`}>
        <div className={st.head}>
          <h2>{everybody ? "Today" : "Taken by you today"}</h2>
        </div>
        {list.length === 0 ? (
          <SkyEmpty icon={<Search size={22} aria-hidden />} title="Nothing taken yet today" text="Find a student to start." />
        ) : (
          <div className={sky.tableWrap}>
            <table className={`${sky.table} ${f.day}`}>
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Receipt</th>
                  <th scope="col">Paid by</th>
                  {everybody ? <th scope="col">Taken by</th> : null}
                  <th scope="col">Time</th>
                  <th scope="col" className={sky.num}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {list.map((x) => (
                  <Line key={x.paymentId} x={x} everybody={everybody} today={today} />
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}

function Line({ x, everybody, today }: { x: CounterEntry; everybody: boolean; today: string }) {
  return (
    <tr>
      <td>
        <Link href={studentHref(x.enrollmentId, "")}>{x.name}</Link>
      </td>
      <td>
        {x.receiptId ? <Link href={`/fees/receipts/${x.receiptId}`}>{x.receiptNo}</Link> : x.amount < 0 ? "Money given back" : "None"}
        {x.voided ? <small className={f.late}>{VOID_LABEL[x.voided]}</small> : null}
      </td>
      <td>
        {x.modeLabel}
        {x.number ? <small className={f.sub}>{x.number}</small> : null}
      </td>
      {everybody ? <td>{x.takenBy}</td> : null}
      <td>{x.paidOn.slice(0, 10) === today ? clock(x.paidOn) : `Paid ${formatIndiaDate(x.paidOn.slice(0, 10))}`}</td>
      <td className={sky.num}>
        <b className={x.voided ? f.gone : undefined}>{rupees(x.amount)}</b>
      </td>
    </tr>
  );
}
