import { CalendarCheck, FileSpreadsheet } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { PutInBank } from "@/components/fees/cash-steps";
import f from "@/components/fees/fees.module.css";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { dayHref, DAYS_PATH, DAYS_VIEW, hasDayBook } from "@/lib/day-close";
import { DAY_SHOW, DAY_SHOW_LABEL, dayStatusText, differenceText, filterDays, filterQuery, readDayFilter, type DayRow } from "@/lib/day-close-rules";
import { cashActor, cashScope, loadDayClose } from "@/lib/day-close-tabs";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

const PER_PAGE = 50;
const pill = (r: DayRow, today: string) =>
  r.status === "closed" ? sky.pillGreen : r.status === "reopened" ? sky.pillRed : r.day === today ? sky.pillSky : sky.pillAmber;

/** The cash each person holds, and their days: counted and closed, or not yet. */
export default async function DayClosePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requireAnyPermission(DAYS_VIEW)]);
  const filter = readDayFilter(sp);
  const query = filterQuery(filter);
  const everybody = cashScope(session) === null;
  const actor = cashActor(session);
  const [{ days, holders, band, today }, ready] = await Promise.all([loadDayClose(session, filter.show === "difference" ? "difference" : "days"), hasDayBook()]);
  const list = filterDays(days, filter);
  const pages = Math.max(1, Math.ceil(list.length / PER_PAGE));
  const page = Math.min(pages, Math.max(1, Math.trunc(Number(sp.page)) || 1));
  const rows = list.slice((page - 1) * PER_PAGE, page * PER_PAGE);
  const pageHref = (n: number) => `${DAYS_PATH}?${query}${query ? "&" : ""}page=${n}`;
  const holding = holders.filter((h) => h.inHand !== 0);

  return (
    <SkyPage>
      <SkyHero
        badge="Fees"
        title="Day Close"
        back={{ href: "/fees" }}
        actions={
          list.length > 0 ? (
            // A file, not a page: a plain link.
            <a href={`${DAYS_PATH}/export?${query}`} className={`${sky.button} ${sky.ghost}`}>
              <FileSpreadsheet size={16} aria-hidden />
              Excel
            </a>
          ) : null
        }
      />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      <SkyBanner tone="error" message={ready ? undefined : "Closing a day works after database change 79 is run."} />
      <div className={`${a.bandWrap} ${sky.rise}`}>
        <SkyBand label="Day Close" items={band} />
      </div>
      {holding.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${f.attention}`}>
          <div className={st.head}>
            <h2>Cash in hand</h2>
          </div>
          <ul className={f.lines}>
            {holding.map((h) => (
              <li key={h.userId}>
                <span>
                  {everybody ? h.name : "With you"}
                  <small>{h.lastClosed ? `Last counted ${formatIndiaDate(h.lastClosed)}` : "Never counted"}</small>
                </span>
                <b>{rupees(h.inHand)}</b>
                {ready && h.inHand > 0 && (h.userId === actor.userId || actor.helps) ? (
                  <PutInBank small userId={h.userId} name={h.userId === actor.userId ? null : h.name} inHand={h.inHand} today={today} from={h.lastClosed ?? undefined} />
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <LeaveFilter
        key={`filter:${query}`}
        action={DAYS_PATH}
        hidden={{}}
        selects={[
          {
            name: "show",
            label: "Which days",
            value: filter.show ?? "",
            options: [{ value: "", label: "All days" }, ...DAY_SHOW.map((x) => ({ value: x, label: DAY_SHOW_LABEL[x] }))],
          },
          ...(everybody
            ? [
                {
                  name: "person",
                  label: "Person",
                  value: String(filter.person ?? ""),
                  options: [
                    { value: "", label: "Everybody" },
                    ...[...holders].sort((x, y) => x.name.localeCompare(y.name)).map((h) => ({ value: String(h.userId), label: h.name })),
                  ],
                },
              ]
            : []),
        ]}
        dates={[
          { name: "from", label: "From", value: filter.from, max: today },
          { name: "to", label: "To", value: filter.to, max: today },
        ]}
        clearHref={query ? DAYS_PATH : null}
      />
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty
            icon={<CalendarCheck size={22} aria-hidden />}
            title={query ? "No day found" : "No days yet"}
            text={query ? undefined : "A day appears here when fees are taken on it."}
          />
        ) : (
          <div className={sky.tableWrap}>
            <table className={`${sky.table} ${f.cashDays}`}>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Person</th>
                  <th scope="col" className={sky.num}>Cash there should be</th>
                  <th scope="col" className={sky.num}>Counted</th>
                  <th scope="col">Difference</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={`${r.userId}:${r.day}`}>
                    <td>
                      <Link href={dayHref(r.userId, r.day)}>{formatIndiaDate(r.day)}</Link>
                    </td>
                    <td>{r.name}</td>
                    <td className={sky.num}>{rupees(r.expected)}</td>
                    <td className={sky.num}>{r.counted === null ? "–" : <b>{rupees(r.counted)}</b>}</td>
                    <td>
                      {r.difference === null ? "–" : r.difference === 0 ? "None" : <span className={f.late}>{differenceText(r.difference)}</span>}
                      {r.reason ? <small className={f.sub}>{r.reason}</small> : null}
                    </td>
                    <td>
                      <span className={`${sky.pill} ${pill(r, today)}`}>{dayStatusText(r, today)}</span>
                      {r.closedBy && r.closedBy !== r.name ? <small className={f.sub}>by {r.closedBy}</small> : null}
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
              {(page - 1) * PER_PAGE + 1} to {(page - 1) * PER_PAGE + rows.length} of {list.length}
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
