import {
  BarChart3,
  CalendarCheck,
  CalendarClock,
  RotateCcw,
  SlidersHorizontal,
  Users,
  Wallet,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import c from "@/components/academics/academics.module.css";
import a from "@/components/admissions/admissions.module.css";
import t from "@/components/attendance/attendance.module.css";
import f from "@/components/fees/fees.module.css";
import { SkyBand, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { DAYS_PATH, dayHref, listUnclosedDays } from "@/lib/day-close";
import { listFeeHolds } from "@/lib/exams";
import { DUES_HELD, DUES_HELD_PATH, DUES_PATH, DUES_VIEW } from "@/lib/dues";
import { todayCollegeIso } from "@/lib/fees";
import {
  collectedBetween,
  FEES_FIGURES,
  FEES_STUDENTS,
  FEES_STUDENTS_PATH,
  listFeesSet,
  loadFeeRows,
} from "@/lib/fees-overview";
import { hasNoBill, rupees, summarizeFeeBatches, yearsWithoutFees, type FeeShow } from "@/lib/fees-overview-rules";
import { yearTitle } from "@/lib/hours-sheet";
import { formatIndiaDate } from "@/lib/leave-rules";
import { REFUNDS_PATH, REFUNDS_VIEW, sumRefunds } from "@/lib/refunds";

export const dynamic = "force-dynamic";

const STAFF = [
  ...FEES_FIGURES,
  "fees.refund.request",
  "fees.refund.approve",
  "fees.reminder.view",
  "fees.reminder.manage",
  "fees.reminder.send",
  "fees.structure.view",
  "fees.head.view",
  "fees.plan.view",
  "fees.late_rule.view",
];
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function listHref(show: FeeShow | null, batchId?: number) {
  const q = new URLSearchParams({ ...(batchId ? { batchId: String(batchId) } : {}), ...(show ? { show } : {}) });
  return `${FEES_STUDENTS_PATH}?${q}`;
}

/** What came in, what is owed, what waits for somebody, and how each batch stands. */
export default async function FeesOverviewPage() {
  const session = await requireAnyPermission([...STAFF, "student.self.view"]);
  if (!hasAnyPermission(session, STAFF)) redirect("/fees/my");
  const can = (code: string) => hasPermission(session, code);
  const figures = hasAnyPermission(session, FEES_FIGURES);
  const opensStudents = hasAnyPermission(session, FEES_STUDENTS);
  const opensReports = can("fees.report.view") || can("fees.billing.view");
  const reviewsDays = can("fees.dayclose.review");
  const today = todayCollegeIso();
  const month = `${today.slice(0, 7)}-01`;

  const [rows, set, day, thisMonth, days, refunds, holds] = await Promise.all([
    figures ? loadFeeRows() : [],
    figures ? listFeesSet() : [],
    figures ? collectedBetween(today, today) : null,
    figures ? collectedBetween(month, today) : null,
    reviewsDays || can("fees.payment.collect") ? listUnclosedDays(reviewsDays ? null : session.userId) : [],
    hasAnyPermission(session, REFUNDS_VIEW) ? sumRefunds() : null,
    can("exams.hallticket.release_dues") ? listFeeHolds() : [],
  ]);

  const batches = summarizeFeeBatches(rows);
  const sum = (pick: (b: (typeof batches)[number]) => number) => batches.reduce((n, b) => n + Math.round(pick(b) * 100), 0) / 100;
  const overdue = sum((b) => b.overdue);
  const noBill = rows.filter(hasNoBill).length;
  const owing = new Set(rows.filter((r) => r.overdue > 0).map((r) => r.studentId)).size;
  const notSet = yearsWithoutFees(rows, set);
  const report = (from: string) => (opensReports ? `/fees/reports?from=${from}&to=${today}` : undefined);

  const waitingRefunds = refunds ? refunds.asked + refunds.approved : 0;

  const attention = [
    ...notSet.map((y) => ({
      key: `${y.programmeId}:${y.ayId}:${y.yearNo}`,
      href: can("fees.structure.view") ? "/fees/setup" : null,
      title: `${y.programmeName}, ${yearTitle(y.yearNo)}`,
      line: `No fee amount set for ${y.ayLabel}`,
      count: plural(y.students, "student"),
    })),
    ...(days.length > 0
      ? [
          {
            key: "days",
            href: days.length === 1 ? dayHref(days[0].userId, days[0].date) : `${DAYS_PATH}?show=open`,
            title: "Days not closed",
            line: days.length === 1 ? `${formatIndiaDate(days[0].date)}, ${days[0].name}` : `The oldest is ${formatIndiaDate(days[0].date)}, ${days[0].name}`,
            count: plural(days.length, "day"),
          },
        ]
      : []),
    ...(refunds && refunds.asked > 0
      ? [{ key: "refunds", href: `${REFUNDS_PATH}?status=asked`, title: "Refunds", line: "Waiting for approval", count: String(refunds.asked) }]
      : []),
    ...(refunds && refunds.approved > 0
      ? [{ key: "refundsToPay", href: `${REFUNDS_PATH}?status=approved`, title: "Refunds", line: "Approved, to be paid", count: rupees(refunds.approvedAmount) }]
      : []),
    ...(holds.length > 0
      ? [{ key: "holds", href: DUES_HELD_PATH, title: "Hall tickets", line: "Held because of unpaid fees", count: plural(holds.length, "student") }]
      : []),
  ];

  const tiles: Array<{ href: string; title: string; line: string; warn?: boolean; icon: LucideIcon; show: boolean }> = [
    { href: "/fees/counter", title: "Collect Fees", line: "Take money, print the receipt", icon: Wallet, show: can("fees.payment.collect") },
    { href: FEES_STUDENTS_PATH, title: "Student Fees", line: "Bill and payments of each student", icon: Users, show: opensStudents },
    {
      href: DUES_PATH,
      title: "Dues",
      line: !figures ? "Who has to pay, and reminders" : owing > 0 ? `${plural(owing, "student")} overdue` : "Nobody is overdue",
      warn: owing > 0,
      icon: CalendarClock,
      show: hasAnyPermission(session, [...DUES_VIEW, ...DUES_HELD]),
    },
    {
      href: REFUNDS_PATH,
      title: "Refunds",
      line: waitingRefunds > 0 ? `${waitingRefunds} waiting` : "Nothing waiting",
      warn: waitingRefunds > 0,
      icon: RotateCcw,
      show: hasAnyPermission(session, REFUNDS_VIEW),
    },
    {
      href: DAYS_PATH,
      title: "Day Close",
      line: days.length > 0 ? `${plural(days.length, "day")} not closed` : "Count the cash, close the day",
      warn: days.length > 0,
      icon: CalendarCheck,
      show: can("fees.payment.collect") || reviewsDays,
    },
    { href: "/fees/reports", title: "Reports", line: "Money received, by date", icon: BarChart3, show: opensReports },
    {
      href: "/fees/setup",
      title: "Fee Setup",
      line: notSet.length > 0 ? `${plural(notSet.length, "year")} not set` : "Fee amounts of each year",
      warn: notSet.length > 0,
      icon: SlidersHorizontal,
      show: can("fees.structure.view"),
    },
  ];

  const cell = (text: string | number, show: FeeShow | null, batchId: number, tone: string) =>
    opensStudents ? (
      <Link href={listHref(show, batchId)} className={tone}>
        {text}
      </Link>
    ) : (
      text
    );

  return (
    <SkyPage>
      <SkyHero badge="Fees" title="Fees" />

      {day && thisMonth ? (
        <div className={`${a.bandWrap} ${sky.rise}`}>
          <SkyBand
            label="Fees now"
            items={[
              { label: "Collected today", value: rupees(day.amount), href: report(today) },
              { label: "Collected this month", value: rupees(thisMonth.amount), href: report(month) },
              { label: "Overdue", value: rupees(overdue), href: opensStudents ? listHref("overdue") : undefined },
              { label: noBill === 1 ? "Student with no bill" : "Students with no bill", value: noBill, href: opensStudents ? listHref("nobill") : undefined },
            ]}
          />
        </div>
      ) : null}

      {attention.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${f.attention}`}>
          <div className={st.head}>
            <h2>Needs attention</h2>
          </div>
          <ul className={t.short}>
            {attention.map((x) => {
              const body = (
                <>
                  <span>
                    {x.title}
                    <small>{x.line}</small>
                  </span>
                  <b>{x.count}</b>
                </>
              );
              return <li key={x.key}>{x.href ? <Link href={x.href}>{body}</Link> : <div className={f.plain}>{body}</div>}</li>;
            })}
          </ul>
        </section>
      ) : null}

      <div className={`${a.tiles} ${f.tiles} ${sky.rise}`}>
        {tiles
          .filter((x) => x.show)
          .map((x) => {
            const Icon = x.icon;
            return (
              <Link key={x.href} href={x.href} className={a.tile}>
                <span className={a.tileIcon}>
                  <Icon size={20} strokeWidth={1.9} aria-hidden />
                </span>
                <strong>{x.title}</strong>
                {x.warn ? <span className={a.tileWarn}>{x.line}</span> : <small>{x.line}</small>}
              </Link>
            );
          })}
      </div>

      {figures ? (
        <section className={`${sky.card} ${sky.rise} ${c.batches}`}>
          <div className={`${st.head} ${t.batchesHead}`}>
            <div>
              <h2>Batches</h2>
              <small>Fees of all their years together</small>
            </div>
            {batches.length > 0 && opensStudents ? (
              <LeaveFilter action={FEES_STUDENTS_PATH} hidden={{}} q="" searchPlaceholder="Find a student" selects={[]} clearHref={null} />
            ) : null}
          </div>
          {batches.length === 0 ? (
            <SkyEmpty icon={<Users size={22} aria-hidden />} title="No student yet" />
          ) : (
            <div className={sky.tableWrap}>
              <table className={`${sky.table} ${c.batchTable}`}>
                <thead>
                  <tr>
                    <th>Batch</th>
                    <th>Students</th>
                    <th>Total fees</th>
                    <th>Paid</th>
                    <th>Still to pay</th>
                    <th>Overdue</th>
                    <th>No bill</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => (
                    <tr key={b.batchId}>
                      <td>
                        <strong>{b.name}</strong>
                        <small>{b.programmeName}</small>
                      </td>
                      <td data-label="Students">{cell(b.students, null, b.batchId, c.fine)}</td>
                      <td data-label="Total fees">{b.total > 0 ? rupees(b.total) : "–"}</td>
                      <td data-label="Paid">{b.total > 0 ? rupees(b.paid) : "–"}</td>
                      <td data-label="Still to pay">{b.total > 0 ? cell(rupees(b.due), "due", b.batchId, c.fine) : "–"}</td>
                      <td data-label="Overdue">{b.total > 0 ? cell(rupees(b.overdue), "overdue", b.batchId, b.overdue > 0 ? c.fix : c.fine) : "–"}</td>
                      <td data-label="No bill">{b.noBill > 0 ? cell(b.noBill, "nobill", b.batchId, c.fix) : "–"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}
    </SkyPage>
  );
}
