import { FileSpreadsheet, Users } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import f from "@/components/fees/fees.module.css";
import r from "@/components/fees/receipt.module.css";
import { PaperTable, ReportPaper } from "@/components/fees/report-paper";
import { SkyBand, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { yearLabel } from "@/lib/counter-rules";
import { getCollege } from "@/lib/day-close";
import { listReportChoices, REPORTS_VIEW, reportTabs, YEAR_PATH, yearPlace } from "@/lib/fee-reports";
import { todayCollegeIso } from "@/lib/fees";
import { FEES_STUDENTS, FEES_STUDENTS_PATH, loadFeeRows } from "@/lib/fees-overview";
import { hasNoBill, rupees } from "@/lib/fees-overview-rules";
import { ofYear, readYearFilter, sumFees, yearBatches, yearQuery, type YearSums } from "@/lib/money-report-rules";

export const dynamic = "force-dynamic";

const MONEY = ["Total fees", "Paid", "Left", "Overdue"];
const noBillText = (n: number) => `${n} without a bill`;

/** What the students of one academic year have to pay, batch by batch; a batch opens its students. */
export default async function YearReportPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requireAnyPermission(REPORTS_VIEW)]);
  const [{ courses, sessions }, all, institution] = await Promise.all([listReportChoices(), loadFeeRows(), getCollege()]);
  const filter = readYearFilter(sp, sessions);
  const rows = ofYear(all, filter);
  const batches = yearBatches(rows);
  const sums = sumFees(rows);
  const place = yearPlace(filter, sessions, courses, batches);
  const query = yearQuery(filter);
  const opensStudents = hasAnyPermission(session, FEES_STUDENTS);
  const money = (x: YearSums) => [x.total, x.paid, x.due, x.overdue].map(rupees);
  const one = filter.batch !== null;

  return (
    <div>
      <div className={rows.length > 0 ? r.screen : undefined}>
        <SkyPage>
          <SkyHero
            badge={one ? "Fees of the year" : "Fees"}
            title={one ? (batches[0]?.name ?? "Batch") : "Reports"}
            text={one && batches[0] ? `${batches[0].programmeName}, ${batches[0].years.map(yearLabel).join(", ")}, ${place.session}` : undefined}
            back={{ href: one ? `${YEAR_PATH}?${yearQuery({ ...filter, batch: null })}` : "/fees" }}
            tabs={one ? undefined : reportTabs("year")}
            tabsLabel="Reports"
            actions={
              rows.length > 0 ? (
                <>
                  {/* A file, not a page: a plain link. */}
                  <a href={`${YEAR_PATH}/export?${query}`} className={`${sky.button} ${sky.ghost}`}>
                    <FileSpreadsheet size={16} aria-hidden />
                    Excel
                  </a>
                  <PrintButton doc="report" primary />
                </>
              ) : null
            }
          />
          {one ? null : (
            <LeaveFilter
              key={`filter:${query}`}
              action={YEAR_PATH}
              hidden={{}}
              selects={[
                { name: "ay", label: "Academic year", value: String(filter.ay ?? ""), options: sessions.map((s) => ({ value: String(s.ayId), label: s.label })) },
                {
                  name: "course",
                  label: "Course",
                  value: String(filter.course ?? ""),
                  options: [{ value: "", label: "All courses" }, ...courses.map((c) => ({ value: String(c.programmeId), label: c.name }))],
                },
              ]}
              clearHref={query !== yearQuery(readYearFilter({}, sessions)) ? YEAR_PATH : null}
            />
          )}
          <div className={`${a.bandWrap} ${sky.rise}`}>
            <SkyBand
              label="Fees of the year"
              items={[{ label: "Students", value: sums.students }, ...money(sums).map((value, i) => ({ label: MONEY[i], value }))]}
            />
          </div>
          <section className={`${sky.card} ${sky.rise}`}>
            {rows.length === 0 ? (
              <SkyEmpty icon={<Users size={22} aria-hidden />} title="No students in this year" />
            ) : (
              <div className={sky.tableWrap}>
                <table className={`${sky.table} ${f.money}`}>
                  <thead>
                    <tr>
                      <th scope="col">{one ? "Student" : "Batch"}</th>
                      {one ? null : (
                        <th scope="col" className={sky.num}>
                          Students
                        </th>
                      )}
                      {MONEY.map((m) => (
                        <th key={m} scope="col" className={sky.num}>
                          {m}
                        </th>
                      ))}
                    </tr>
                  </thead>
                  <tbody>
                    {one
                      ? rows.map((s) => (
                          <tr key={s.enrollmentId}>
                            <td>
                              {opensStudents ? <Link href={`${FEES_STUDENTS_PATH}/${s.enrollmentId}`}>{s.name}</Link> : s.name}
                              <small className={f.sub}>{s.rollNo ?? s.admissionNo}</small>
                              {hasNoBill(s) ? <small className={f.late}>No bill yet</small> : null}
                            </td>
                            {[s.netTotal, s.totalPaid, s.totalDue, s.overdue].map((n, i) => (
                              <td key={i} className={sky.num} data-label={MONEY[i]}>
                                {rupees(n)}
                              </td>
                            ))}
                          </tr>
                        ))
                      : batches.map((b) => (
                          <tr key={b.batchId}>
                            <td>
                              <Link href={`${YEAR_PATH}?${yearQuery({ ...filter, batch: b.batchId })}`}>{b.name}</Link>
                              <small className={f.sub}>
                                {b.programmeName}, {b.years.map(yearLabel).join(", ")}
                              </small>
                            </td>
                            <td className={sky.num} data-label="Students">
                              {b.students}
                              {b.noBill > 0 ? <small className={f.sub}>{noBillText(b.noBill)}</small> : null}
                            </td>
                            {money(b).map((m, i) => (
                              <td key={i} className={sky.num} data-label={MONEY[i]}>
                                {m}
                              </td>
                            ))}
                          </tr>
                        ))}
                  </tbody>
                  <tfoot>
                    <tr>
                      <td>Total</td>
                      {one ? null : <td className={sky.num} data-label="Students">{sums.students}</td>}
                      {money(sums).map((m, i) => (
                        <td key={i} className={sky.num} data-label={MONEY[i]}>
                          {m}
                        </td>
                      ))}
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </section>
        </SkyPage>
      </div>
      {rows.length > 0 ? (
        <ReportPaper title="Fees of the year" period={place.session} only={place.only} today={todayCollegeIso()} institution={institution}>
          {one ? (
            <PaperTable
              title={`${sums.students} ${sums.students === 1 ? "student" : "students"}`}
              head={["Student", ...MONEY]}
              rows={rows.map((s) => ({
                key: String(s.enrollmentId),
                cells: [
                  <>
                    {s.name}{" "}
                    <small>
                      {s.rollNo ?? s.admissionNo}
                      {hasNoBill(s) ? ", no bill yet" : ""}
                    </small>
                  </>,
                  ...[s.netTotal, s.totalPaid, s.totalDue, s.overdue].map(rupees),
                ],
              }))}
              foot={["Total", ...money(sums)]}
            />
          ) : (
            <PaperTable
              title="Batches"
              head={["Batch", "Students", ...MONEY]}
              rows={batches.map((b) => ({
                key: String(b.batchId),
                cells: [
                  <>
                    {b.name}{" "}
                    <small>
                      {b.programmeName}, {b.years.map(yearLabel).join(", ")}
                      {b.noBill > 0 ? `, ${noBillText(b.noBill)}` : ""}
                    </small>
                  </>,
                  b.students,
                  ...money(b),
                ],
              }))}
              foot={["Total", sums.students, ...money(sums)]}
            />
          )}
        </ReportPaper>
      ) : null}
    </div>
  );
}
