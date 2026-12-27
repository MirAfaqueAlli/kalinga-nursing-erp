import { FileSpreadsheet, ReceiptText } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import f from "@/components/fees/fees.module.css";
import { SkyBand, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAnyPermission } from "@/lib/auth";
import { clock } from "@/lib/counter-rules";
import { todayCollegeIso } from "@/lib/fees";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { readReceiptFilter, RECEIPT_SHOW, RECEIPT_SHOW_LABEL, receiptMark, receiptQuery } from "@/lib/receipt-rules";
import { listReceiptChoices, listReceipts, RECEIPTS_PATH, RECEIPTS_VIEW, sumReceipts } from "@/lib/receipts";

export const dynamic = "force-dynamic";

const PER_PAGE = 50;

/** Every receipt of the college, the newest first. */
export default async function ReceiptsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp] = await Promise.all([searchParams, requireAnyPermission(RECEIPTS_VIEW)]);
  const filter = readReceiptFilter(sp);
  const query = receiptQuery(filter);
  const [sum, { modes, takers }] = await Promise.all([sumReceipts(filter), listReceiptChoices()]);
  const pages = Math.max(1, Math.ceil(sum.count / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(sp.page)) || 1));
  const rows = await listReceipts(filter, { size: PER_PAGE, skip: (page - 1) * PER_PAGE });
  const today = todayCollegeIso();
  const pageHref = (n: number) => `${RECEIPTS_PATH}?${query}${query ? "&" : ""}page=${n}`;

  return (
    <SkyPage>
      <SkyHero
        badge="Fees"
        title="Receipts"
        back={{ href: "/fees" }}
        actions={
          sum.count > 0 ? (
            // A file, not a page: a plain link.
            <a href={`${RECEIPTS_PATH}/export?${query}`} className={`${sky.button} ${sky.ghost}`}>
              <FileSpreadsheet size={16} aria-hidden />
              Excel
            </a>
          ) : null
        }
      />
      <LeaveFilter
        key={`filter:${query}`}
        action={RECEIPTS_PATH}
        hidden={{}}
        q={filter.q}
        searchLabel="Search receipts"
        searchPlaceholder="Name, receipt, cheque or UPI number"
        selects={[
          {
            name: "show",
            label: "Which receipts",
            value: filter.show ?? "",
            options: [{ value: "", label: "All receipts" }, ...RECEIPT_SHOW.map((x) => ({ value: x, label: RECEIPT_SHOW_LABEL[x] }))],
          },
          {
            name: "mode",
            label: "Paid by",
            value: filter.mode,
            options: [{ value: "", label: "Paid any way" }, ...modes.map((m) => ({ value: m.code, label: m.label }))],
          },
          {
            name: "by",
            label: "Taken by",
            value: filter.by ? String(filter.by) : "",
            options: [{ value: "", label: "Taken by anybody" }, ...takers.map((t) => ({ value: String(t.userId), label: t.name }))],
          },
        ]}
        dates={[
          { name: "from", label: "From", value: filter.from, max: today },
          { name: "to", label: "To", value: filter.to, max: today },
        ]}
        clearHref={query ? RECEIPTS_PATH : null}
      />
      {sum.count > 0 && filter.show !== "cancelled" && filter.show !== "returned" ? (
        <div className={`${a.bandWrap} ${sky.rise}`}>
          <SkyBand
            label="These receipts"
            items={[
              { label: sum.count === 1 ? "Receipt" : "Receipts", value: sum.count },
              { label: "Money taken", value: rupees(sum.amount) },
              ...(sum.givenBack > 0 ? [{ label: "Given back", value: rupees(sum.givenBack) }] : []),
              ...(sum.cancelled > 0 ? [{ label: "Cancelled", value: sum.cancelled }] : []),
              ...(sum.returned > 0 ? [{ label: "Cheques returned", value: sum.returned }] : []),
            ]}
          />
        </div>
      ) : null}
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty icon={<ReceiptText size={22} aria-hidden />} title={query ? "No receipt found" : "No receipts yet"} />
        ) : (
          <div className={sky.tableWrap}>
            <table className={`${sky.table} ${f.opens} ${f.receipts}`}>
              <thead>
                <tr>
                  <th scope="col">Receipt</th>
                  <th scope="col">Student</th>
                  <th scope="col">Date</th>
                  <th scope="col">Paid by</th>
                  <th scope="col">Taken by</th>
                  <th scope="col" className={sky.num}>Amount</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const day = r.paidOn.slice(0, 10);
                  const mark = receiptMark(r);
                  return (
                    <tr key={r.receiptId}>
                      <td>
                        <Link href={`${RECEIPTS_PATH}/${r.receiptId}`}>{r.receiptNo}</Link>
                      </td>
                      <td>
                        {r.name}
                        <small className={f.sub}>{r.rollNo ?? r.admissionNo}</small>
                      </td>
                      <td>
                        {formatIndiaDate(day)}
                        <small className={f.sub}>{r.enteredOn === day ? clock(r.paidOn) : `Entered ${formatIndiaDate(r.enteredOn)}`}</small>
                      </td>
                      <td>
                        {r.modeLabel}
                        {r.number ? <small className={f.sub}>{r.number}</small> : null}
                      </td>
                      <td>{r.takenBy ?? "–"}</td>
                      <td className={sky.num}>
                        <b className={r.voided ? f.gone : undefined}>{rupees(r.amount)}</b>
                        {mark ? <small className={mark.tone === "red" ? f.late : f.part}>{mark.text}</small> : null}
                      </td>
                    </tr>
                  );
                })}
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
              {(page - 1) * PER_PAGE + 1} to {(page - 1) * PER_PAGE + rows.length} of {sum.count}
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
