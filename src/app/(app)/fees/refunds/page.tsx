import { FileSpreadsheet, RotateCcw } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import f from "@/components/fees/fees.module.css";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAnyPermission } from "@/lib/auth";
import { todayCollegeIso } from "@/lib/fees";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import {
  readRefundFilter,
  REFUND_KIND_LABELS,
  REFUND_KINDS,
  REFUND_STATUS,
  REFUND_STATUS_LABEL,
  refundNo,
  refundQuery,
  refundStatusText,
  type RefundStatus,
} from "@/lib/refund-rules";
import { countRefunds, hasRefundSteps, listRefunds, REFUNDS_PATH, REFUNDS_VIEW, sumRefunds } from "@/lib/refunds";

export const dynamic = "force-dynamic";

const PER_PAGE = 50;
const PILL: Record<RefundStatus, string> = { asked: sky.pillAmber, approved: sky.pillSky, paid: sky.pillGreen, refused: sky.pillRed, withdrawn: sky.pillGrey };

/** Every refund somebody asked for; those that wait come first. */
export default async function RefundsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp] = await Promise.all([searchParams, requireAnyPermission(REFUNDS_VIEW)]);
  const filter = readRefundFilter(sp);
  const query = refundQuery(filter);
  const [count, sum, ready] = await Promise.all([countRefunds(filter), sumRefunds(), hasRefundSteps()]);
  const pages = Math.max(1, Math.ceil(count / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(sp.page)) || 1));
  const rows = await listRefunds(filter, { size: PER_PAGE, skip: (page - 1) * PER_PAGE });
  const today = todayCollegeIso();
  const pageHref = (n: number) => `${REFUNDS_PATH}?${query}${query ? "&" : ""}page=${n}`;

  return (
    <SkyPage>
      <SkyHero
        badge="Fees"
        title="Refunds"
        back={{ href: "/fees" }}
        actions={
          count > 0 ? (
            // A file, not a page: a plain link.
            <a href={`${REFUNDS_PATH}/export?${query}`} className={`${sky.button} ${sky.ghost}`}>
              <FileSpreadsheet size={16} aria-hidden />
              Excel
            </a>
          ) : null
        }
      />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      <SkyBanner tone="error" message={ready ? undefined : "Refunds work after database change 76 is run."} />
      <div className={`${a.bandWrap} ${sky.rise}`}>
        <SkyBand
          label="Refunds"
          items={[
            { label: "Wait for approval", value: sum.asked },
            { label: sum.approved > 0 ? `To be paid (${sum.approved})` : "To be paid", value: rupees(sum.approvedAmount) },
            { label: sum.year ? `Given back in ${sum.year}` : "Given back", value: rupees(sum.paid) },
          ]}
        />
      </div>
      <LeaveFilter
        key={`filter:${query}`}
        action={REFUNDS_PATH}
        hidden={{}}
        q={filter.q}
        searchLabel="Search refunds"
        searchPlaceholder="Name, refund or UPI number"
        selects={[
          {
            name: "status",
            label: "Which refunds",
            value: filter.status ?? "",
            options: [{ value: "", label: "All refunds" }, ...REFUND_STATUS.map((x) => ({ value: x, label: REFUND_STATUS_LABEL[x] }))],
          },
          {
            name: "kind",
            label: "What for",
            value: filter.kind ?? "",
            options: [{ value: "", label: "For anything" }, ...REFUND_KINDS.map((x) => ({ value: x, label: REFUND_KIND_LABELS[x] }))],
          },
        ]}
        dates={[
          { name: "from", label: "Asked from", value: filter.from, max: today },
          { name: "to", label: "To", value: filter.to, max: today },
        ]}
        clearHref={query ? REFUNDS_PATH : null}
      />
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty
            icon={<RotateCcw size={22} aria-hidden />}
            title={query ? "No refund found" : "No refunds yet"}
            text={query ? undefined : "Ask for one on the student's page in Student Fees."}
          />
        ) : (
          <div className={sky.tableWrap}>
            <table className={`${sky.table} ${f.opens} ${f.receipts}`}>
              <thead>
                <tr>
                  <th scope="col">Refund</th>
                  <th scope="col">Student</th>
                  <th scope="col">Asked</th>
                  <th scope="col">What for</th>
                  <th scope="col">Status</th>
                  <th scope="col" className={sky.num}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.requestId}>
                    <td>
                      <Link href={`${REFUNDS_PATH}/${r.requestId}`}>{refundNo(r.requestId)}</Link>
                    </td>
                    <td>
                      {r.name}
                      <small className={f.sub}>{r.rollNo ?? r.admissionNo}</small>
                    </td>
                    <td>
                      {formatIndiaDate(r.askedOn)}
                      <small className={f.sub}>{r.askedBy ?? "–"}</small>
                    </td>
                    <td>
                      {REFUND_KIND_LABELS[r.kind]}
                      <small className={f.sub}>{r.reason}</small>
                    </td>
                    <td>
                      <span className={`${sky.pill} ${PILL[r.status]}`}>{refundStatusText(r)}</span>
                    </td>
                    <td className={sky.num}>
                      <b>{rupees(r.amount)}</b>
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
              {(page - 1) * PER_PAGE + 1} to {(page - 1) * PER_PAGE + rows.length} of {count}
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
