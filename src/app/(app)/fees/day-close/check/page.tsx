import { CheckCircle2 } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { SeenTick } from "@/components/fees/cash-steps";
import f from "@/components/fees/fees.module.css";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requirePermission } from "@/lib/auth";
import { listPayModes } from "@/lib/counter";
import { BANK_CHECK_PATH, DAYS_PATH, hasDayBook, listBank, sumBank } from "@/lib/day-close";
import { filterQuery, readBankFilter } from "@/lib/day-close-rules";
import { loadDayClose } from "@/lib/day-close-tabs";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { formatIstDateTime } from "@/lib/notice-rules";

export const dynamic = "force-dynamic";

const PER_PAGE = 50;

/** UPI, bank and cheque payments are typed by hand: each gets a tick once it is seen in the bank. */
export default async function BankCheckPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requirePermission("fees.dayclose.review")]);
  const filter = readBankFilter(sp);
  const query = filterQuery(filter);
  const [{ band, today }, sum, modes, ready] = await Promise.all([loadDayClose(session, "check"), sumBank(filter), listPayModes(), hasDayBook()]);
  const pages = Math.max(1, Math.ceil(sum.count / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(sp.page)) || 1));
  const rows = await listBank(filter, { size: PER_PAGE, skip: (page - 1) * PER_PAGE });
  const pageHref = (n: number) => `${BANK_CHECK_PATH}?${query}${query ? "&" : ""}page=${n}`;

  return (
    <SkyPage>
      <SkyHero badge="Fees" title="Seen in the bank" text="Open the bank statement and tick each payment you find in it." back={{ href: DAYS_PATH }} />
      <SkyBanner tone="error" message={ready ? undefined : "This works after database change 79 is run."} />
      <div className={`${a.bandWrap} ${sky.rise}`}>
        <SkyBand label="Day Close" items={band} />
      </div>
      <LeaveFilter
        key={`filter:${query}`}
        action={BANK_CHECK_PATH}
        hidden={{}}
        q={filter.q}
        searchLabel="Search payments"
        searchPlaceholder="Name, receipt or UPI number"
        selects={[
          {
            name: "show",
            label: "Which payments",
            value: filter.show ?? "",
            options: [
              { value: "", label: "To find" },
              { value: "seen", label: "Seen" },
              { value: "all", label: "All" },
            ],
          },
          {
            name: "mode",
            label: "Paid by",
            value: filter.mode,
            options: [{ value: "", label: "Any way" }, ...modes.filter((m) => m.code !== "cash").map((m) => ({ value: m.code, label: m.label }))],
          },
        ]}
        dates={[
          { name: "from", label: "Paid from", value: filter.from, max: today },
          { name: "to", label: "To", value: filter.to, max: today },
        ]}
        clearHref={query ? BANK_CHECK_PATH : null}
      />
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty icon={<CheckCircle2 size={22} aria-hidden />} title={query ? "No payment found" : ready ? "Every payment was seen" : "Nothing to show yet"} />
        ) : (
          <div className={sky.tableWrap}>
            <table className={`${sky.table} ${f.bankCheck}`}>
              <thead>
                <tr>
                  <th scope="col">Paid on</th>
                  <th scope="col">Student</th>
                  <th scope="col">Paid by</th>
                  <th scope="col" className={sky.num}>Amount</th>
                  <th scope="col">In the bank</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  // The tick is part of the key: after a reload it starts from what is saved.
                  <tr key={`${r.paymentId}:${r.seenAt ?? ""}`}>
                    <td>{formatIndiaDate(r.paidOn.slice(0, 10))}</td>
                    <td>
                      {r.name}
                      {r.receiptId ? (
                        <small className={f.sub}>
                          <Link href={`/fees/receipts/${r.receiptId}`} className={sky.link}>
                            {r.receiptNo}
                          </Link>
                        </small>
                      ) : null}
                    </td>
                    <td>
                      {r.modeLabel}
                      <small className={f.sub}>{r.number ?? "No number"}</small>
                    </td>
                    <td className={sky.num}>
                      <b>{rupees(r.amount)}</b>
                    </td>
                    <td>
                      <SeenTick
                        paymentId={r.paymentId}
                        seen={r.seenBy !== null}
                        who={r.seenBy ? `${r.seenBy}, ${formatIstDateTime(r.seenAt)}` : null}
                        label={`${rupees(r.amount)} of ${r.name} was seen in the bank`}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
        {sum.count > 0 ? (
          <nav className={f.pages} aria-label="Pages">
            {page > 1 ? (
              <Link href={pageHref(page - 1)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                Back
              </Link>
            ) : (
              <span />
            )}
            <span>
              {pages > 1 ? `${(page - 1) * PER_PAGE + 1} to ${(page - 1) * PER_PAGE + rows.length} of ${sum.count}, ` : ""}
              {rupees(sum.amount)} in all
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
