import { ChartNoAxesColumn, FileSpreadsheet } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";

import a from "@/components/admissions/admissions.module.css";
import f from "@/components/fees/fees.module.css";
import r from "@/components/fees/receipt.module.css";
import { PaperTable, ReportPaper } from "@/components/fees/report-paper";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { yearLabel } from "@/lib/counter-rules";
import { DAYS_PATH, DAYS_VIEW, getCollege } from "@/lib/day-close";
import { getCashPart, getMoneyReport, listReportChoices, MONEY_PATH, onlyText, REPORTS_VIEW, reportTabs } from "@/lib/fee-reports";
import { todayCollegeIso } from "@/lib/fees";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import {
  cashDifference,
  moneyColumns,
  moneyPeriodText,
  moneyQuery,
  moneyTables,
  quickPeriods,
  readMoneyFilter,
  signedRupees,
  type MoneyFilter,
  type MoneyLine,
  type MoneyTable,
} from "@/lib/money-report-rules";
import { RECEIPTS_VIEW } from "@/lib/receipts";

export const dynamic = "force-dynamic";

/** All the money of a period: how it came, for what, from whom, on which day, and where the cash is. */
export default async function MoneyReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requireAnyPermission(REPORTS_VIEW)]);
  const today = todayCollegeIso();
  const filter = readMoneyFilter(sp, today);
  const [report, cash, { courses, sessions }, institution] = await Promise.all([getMoneyReport(filter), getCashPart(filter), listReportChoices(), getCollege()]);
  const query = moneyQuery(filter);
  const quick = quickPeriods(today, sessions.find((s) => s.isCurrent === 1) ?? null);
  const plain = moneyQuery(readMoneyFilter({}, today));
  const columns = moneyColumns(report.total);
  const tables = moneyTables(report);
  const any = report.days.length > 0;
  const only = onlyText(filter, courses);
  const opensDays = hasAnyPermission(session, DAYS_VIEW);
  const opensReceipts = !only && hasAnyPermission(session, RECEIPTS_VIEW);
  const cells = (l: MoneyLine) => columns.map((c) => signedRupees(l[c.key]));

  /** A month opens day by day, a day opens its receipts. */
  const lineHref = (t: MoneyTable, l: MoneyLine): string | null => {
    if (t.id !== "days") return null;
    if (report.byMonth) return `${MONEY_PATH}?${moneyQuery(monthOf(l.key, filter))}`;
    return opensReceipts ? `/fees/receipts?from=${l.key}&to=${l.key}` : null;
  };

  return (
    <div>
      <div className={any || cash ? r.screen : undefined}>
        <SkyPage>
          <SkyHero
            badge="Fees"
            title="Reports"
            back={{ href: "/fees" }}
            tabs={reportTabs("money")}
            tabsLabel="Reports"
            actions={
              any || cash ? (
                <>
                  {/* A file, not a page: a plain link. */}
                  <a href={`${MONEY_PATH}/export?${query}`} className={`${sky.button} ${sky.ghost}`}>
                    <FileSpreadsheet size={16} aria-hidden />
                    Excel
                  </a>
                  <PrintButton doc="report" primary />
                </>
              ) : null
            }
          />
          <SkyBanner tone="error" message={report.kept ? undefined : "Old months can still change a little until database change 80 is run."} />
          <nav className={`${sky.chips} ${f.periods}`} aria-label="Period">
            {quick.map((p) => {
              const active = p.from === filter.from && p.to === filter.to;
              return (
                <Link
                  key={p.label}
                  href={`${MONEY_PATH}?${moneyQuery({ ...filter, from: p.from, to: p.to })}`}
                  className={`${sky.chip} ${active ? sky.chipActive : ""}`}
                  aria-current={active ? "true" : undefined}
                >
                  {p.label}
                </Link>
              );
            })}
          </nav>
          <LeaveFilter
            key={`filter:${query}`}
            action={MONEY_PATH}
            hidden={{}}
            selects={[
              {
                name: "course",
                label: "Course",
                value: String(filter.course ?? ""),
                options: [{ value: "", label: "All courses" }, ...courses.map((c) => ({ value: String(c.programmeId), label: c.name }))],
              },
              {
                name: "year",
                label: "Year of study",
                value: String(filter.year ?? ""),
                options: [
                  { value: "", label: "All years" },
                  ...Array.from({ length: Math.max(1, ...courses.map((c) => c.years)) }, (_, i) => ({ value: String(i + 1), label: yearLabel(i + 1) })),
                ],
              },
            ]}
            dates={[
              { name: "from", label: "From", value: filter.from, max: today },
              { name: "to", label: "To", value: filter.to, max: today },
            ]}
            clearHref={query !== plain ? MONEY_PATH : null}
          />
          <div className={`${a.bandWrap} ${sky.rise}`}>
            <SkyBand
              label={moneyPeriodText(filter)}
              items={[
                { label: "Received", value: rupees(report.total.received) },
                { label: "Given back", value: rupees(report.total.givenBack) },
                ...(report.total.voided !== 0 ? [{ label: "Returned or cancelled", value: rupees(report.total.voided) }] : []),
                { label: "Remains", value: signedRupees(report.total.remains) },
              ]}
            />
          </div>
          <div className={f.tables}>
            {any ? (
              tables.map((t) => (
                <section key={t.id} className={`${sky.card} ${sky.rise}`}>
                  <div className={st.head}>
                    <h2>{t.title}</h2>
                  </div>
                  <div className={sky.tableWrap}>
                    <table className={`${sky.table} ${f.money}`}>
                      <thead>
                        <tr>
                          <th scope="col">{t.first}</th>
                          {columns.map((c) => (
                            <th key={c.key} scope="col" className={sky.num}>
                              {c.label}
                            </th>
                          ))}
                        </tr>
                      </thead>
                      <tbody>
                        {t.groups.map((g, i) => (
                          <Fragment key={i}>
                            {g.lines.map((l) => {
                              const href = lineHref(t, l);
                              return (
                                <tr key={l.key}>
                                  <td>{href ? <Link href={href}>{l.label}</Link> : l.label}</td>
                                  {cells(l).map((c, n) => (
                                    <td key={n} className={sky.num} data-label={columns[n].label}>
                                      {c}
                                    </td>
                                  ))}
                                </tr>
                              );
                            })}
                            {g.sum ? (
                              <tr className={f.sum}>
                                <td>{g.sum.label}</td>
                                {cells(g.sum).map((c, n) => (
                                  <td key={n} className={sky.num} data-label={columns[n].label}>
                                    {c}
                                  </td>
                                ))}
                              </tr>
                            ) : null}
                          </Fragment>
                        ))}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td>Total</td>
                          {cells(t.total).map((c, n) => (
                            <td key={n} className={sky.num} data-label={columns[n].label}>
                              {c}
                            </td>
                          ))}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                </section>
              ))
            ) : (
              <section className={`${sky.card} ${sky.rise}`}>
                <SkyEmpty icon={<ChartNoAxesColumn size={22} aria-hidden />} title="No money in this time" />
              </section>
            )}
            {cash ? (
              <section className={`${sky.card} ${sky.rise}`}>
                <div className={st.head}>
                  <h2>Cash with the staff</h2>
                  {cash.notClosed > 0 && opensDays ? (
                    <Link href={`${DAYS_PATH}?show=open&from=${filter.from}&to=${filter.to}`} className={sky.link}>
                      {cash.notClosed === 1 ? "1 day not closed" : `${cash.notClosed} days not closed`}
                    </Link>
                  ) : null}
                </div>
                <div className={sky.tableWrap}>
                  <table className={`${sky.table} ${f.money}`}>
                    <thead>
                      <tr>
                        <th scope="col">Person</th>
                        <th scope="col" className={sky.num}>Taken</th>
                        <th scope="col" className={sky.num}>Given back</th>
                        <th scope="col" className={sky.num}>Put in the bank</th>
                        <th scope="col" className={sky.num}>Short or extra</th>
                        <th scope="col" className={sky.num}>In hand today</th>
                      </tr>
                    </thead>
                    <tbody>
                      {cash.people.map((p) => (
                        <tr key={p.userId}>
                          <td>{p.name}</td>
                          <td className={sky.num} data-label="Taken">{rupees(p.taken)}</td>
                          <td className={sky.num} data-label="Given back">{rupees(p.givenBack)}</td>
                          <td className={sky.num} data-label="Put in the bank">{rupees(p.banked)}</td>
                          <td className={sky.num} data-label="Short or extra">{p.difference === 0 ? "None" : <span className={f.late}>{cashDifference(p.difference)}</span>}</td>
                          <td className={sky.num} data-label="In hand today">{signedRupees(p.inHand)}</td>
                        </tr>
                      ))}
                    </tbody>
                    {cash.people.length > 1 ? (
                      <tfoot>
                        <tr>
                          <td>Total</td>
                          <td className={sky.num} data-label="Taken">{rupees(cash.total.taken)}</td>
                          <td className={sky.num} data-label="Given back">{rupees(cash.total.givenBack)}</td>
                          <td className={sky.num} data-label="Put in the bank">{rupees(cash.total.banked)}</td>
                          <td className={sky.num} data-label="Short or extra">{cashDifference(cash.total.difference)}</td>
                          <td className={sky.num} data-label="In hand today">{signedRupees(cash.total.inHand)}</td>
                        </tr>
                      </tfoot>
                    ) : null}
                  </table>
                </div>
              </section>
            ) : null}
          </div>
        </SkyPage>
      </div>
      {any || cash ? (
        <ReportPaper title="Money received" period={moneyPeriodText(filter)} only={only} today={today} institution={institution}>
          {any
            ? tables.map((t) => (
                <PaperTable
                  key={t.id}
                  title={t.title}
                  head={[t.first, ...columns.map((c) => c.label)]}
                  rows={t.groups.flatMap((g) => [
                    ...g.lines.map((l) => ({ key: l.key, cells: [l.label, ...cells(l)] })),
                    ...(g.sum ? [{ key: "sum", cells: [g.sum.label, ...cells(g.sum)], sum: true }] : []),
                  ])}
                  foot={["Total", ...cells(t.total)]}
                />
              ))
            : null}
          {cash ? (
            <PaperTable
              title="Cash with the staff"
              head={["Person", "Taken", "Given back", "Put in the bank", "Short or extra", `In hand on ${formatIndiaDate(today)}`]}
              rows={cash.people.map((p) => ({
                key: String(p.userId),
                cells: [p.name, rupees(p.taken), rupees(p.givenBack), rupees(p.banked), cashDifference(p.difference), signedRupees(p.inHand)],
              }))}
              foot={
                cash.people.length > 1
                  ? ["Total", rupees(cash.total.taken), rupees(cash.total.givenBack), rupees(cash.total.banked), cashDifference(cash.total.difference), signedRupees(cash.total.inHand)]
                  : null
              }
            />
          ) : null}
        </ReportPaper>
      ) : null}
    </div>
  );
}

/** The part of a month that lies inside the chosen period. */
function monthOf(key: string, f: MoneyFilter): MoneyFilter {
  const last = new Date(Date.UTC(Number(key.slice(0, 4)), Number(key.slice(5, 7)), 0)).toISOString().slice(0, 10);
  const first = `${key}-01`;
  return { ...f, from: first < f.from ? f.from : first, to: last > f.to ? f.to : last };
}
