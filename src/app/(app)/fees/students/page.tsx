import { Users } from "lucide-react";
import Link from "next/link";

import f from "@/components/fees/fees.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { yearLabel } from "@/lib/counter-rules";
import { FEES_STUDENTS, FEES_STUDENTS_PATH, loadFeeRows } from "@/lib/fees-overview";
import { FEE_SHOW, FEE_SHOW_LABEL, filterFeeRows, hasNoBill, isFeeShow, rupees, summarizeFeeBatches } from "@/lib/fees-overview-rules";

export const dynamic = "force-dynamic";

const PER_PAGE = 50;

/** Every student with their fees of the year; one click opens the account. */
export default async function StudentFeesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requireAnyPermission(FEES_STUDENTS)]);
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const show = isFeeShow(sp.show) ? sp.show : null;
  const assigns = hasPermission(session, "fees.billing.assign");
  const all = await loadFeeRows();
  const batches = summarizeFeeBatches(all);
  const batchId = batches.find((b) => String(b.batchId) === sp.batchId)?.batchId ?? null;
  const rows = filterFeeRows(all, { q, show, batchId });
  const pages = Math.max(1, Math.ceil(rows.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Number(sp.page) || 1));
  const shown = rows.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const pageHref = (n: number) =>
    `${FEES_STUDENTS_PATH}?${new URLSearchParams({ ...(q ? { q } : {}), ...(show ? { show } : {}), ...(batchId ? { batchId: String(batchId) } : {}), page: String(n) })}`;

  return (
    <SkyPage>
      <SkyHero
        badge="Fees"
        title="Student Fees"
        back={{ href: "/fees" }}
        actions={
          assigns ? (
            <Link href={`${FEES_STUDENTS_PATH}/give`} className={`${sky.button} ${sky.primary}`}>
              Give fees to a batch
            </Link>
          ) : null
        }
      />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      <LeaveFilter
        key={`${batchId}:${show}:${q}`}
        action={FEES_STUDENTS_PATH}
        hidden={{}}
        q={q}
        searchPlaceholder="Find a student: name or number"
        selects={[
          {
            name: "batchId",
            label: "Batch",
            value: batchId ? String(batchId) : "",
            options: [{ value: "", label: "All batches" }, ...batches.map((b) => ({ value: String(b.batchId), label: b.name }))],
          },
          {
            name: "show",
            label: "Which students",
            value: show ?? "",
            options: [{ value: "", label: "All students" }, ...FEE_SHOW.map((x) => ({ value: x, label: FEE_SHOW_LABEL[x] }))],
          },
        ]}
        clearHref={q || show || batchId ? FEES_STUDENTS_PATH : null}
      />
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty icon={<Users size={22} aria-hidden />} title="No student here" />
        ) : (
          <div className={sky.tableWrap}>
            <table className={`${sky.table} ${f.opens}`}>
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Year</th>
                  <th scope="col" className={sky.num}>Fees</th>
                  <th scope="col" className={sky.num}>Paid</th>
                  <th scope="col" className={sky.num}>Left</th>
                </tr>
              </thead>
              <tbody>
                {shown.map((r) => (
                  <tr key={r.enrollmentId}>
                    <td>
                      <Link href={`${FEES_STUDENTS_PATH}/${r.enrollmentId}`}>{r.name}</Link>
                      <small className={f.sub}>{r.rollNo ?? r.admissionNo}</small>
                    </td>
                    <td data-label="Year">
                      {r.programmeName}, {yearLabel(r.yearNo)}
                      {r.current ? null : <small className={f.sub}>{r.ayLabel}</small>}
                    </td>
                    <td data-label="Fees" className={sky.num}>{r.invoiceNo ? rupees(r.netTotal) : "–"}</td>
                    <td data-label="Paid" className={sky.num}>{r.invoiceNo ? rupees(r.totalPaid) : "–"}</td>
                    <td data-label="Left" className={sky.num}>
                      <b>{r.totalDue > 0 ? rupees(r.totalDue) : hasNoBill(r) ? "No bill yet" : "Paid"}</b>
                      {r.overdue > 0 ? <small className={f.late}>{rupees(r.overdue)} overdue</small> : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {pages > 1 ? (
          <nav className={f.pages} aria-label="Pages">
            {page > 1 ? (
              <Link href={pageHref(page - 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                Back
              </Link>
            ) : (
              <span />
            )}
            <span>
              {(page - 1) * PER_PAGE + 1} to {(page - 1) * PER_PAGE + shown.length} of {rows.length}
            </span>
            {page < pages ? (
              <Link href={pageHref(page + 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                Next
              </Link>
            ) : (
              <span />
            )}
          </nav>
        ) : null}
      </section>
    </SkyPage>
  );
}
