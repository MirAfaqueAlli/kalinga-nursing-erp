import { Landmark } from "lucide-react";

import a from "@/components/admissions/admissions.module.css";
import { PutInBank, TakeBackDeposit } from "@/components/fees/cash-steps";
import f from "@/components/fees/fees.module.css";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAnyPermission } from "@/lib/auth";
import { DAYS_PATH, DAYS_VIEW, DEPOSITS_PATH, hasDayBook, listDeposits } from "@/lib/day-close";
import { filterQuery, readDayFilter } from "@/lib/day-close-rules";
import { cashActor, cashScope, loadDayClose } from "@/lib/day-close-tabs";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** Cash that went to the bank, with the slip numbers. */
export default async function CashInBankPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requireAnyPermission(DAYS_VIEW)]);
  const { person, from, to } = readDayFilter(sp);
  const query = filterQuery({ person, from, to });
  const scope = cashScope(session);
  const actor = cashActor(session);
  const [{ holders, band, today }, rows, ready] = await Promise.all([loadDayClose(session, "bank"), listDeposits({ person: scope ?? person, from, to }), hasDayBook()]);
  const mine = holders.find((h) => h.userId === actor.userId);

  return (
    <SkyPage>
      <SkyHero
        badge="Fees"
        title="Cash put in the bank"
        back={{ href: DAYS_PATH }}
        actions={ready && mine && mine.inHand > 0 ? <PutInBank userId={mine.userId} name={null} inHand={mine.inHand} today={today} from={mine.lastClosed ?? undefined} /> : null}
      />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      <SkyBanner tone="error" message={ready ? undefined : "This works after database change 79 is run."} />
      <div className={`${a.bandWrap} ${sky.rise}`}>
        <SkyBand label="Day Close" items={band} />
      </div>
      <LeaveFilter
        key={`filter:${query}`}
        action={DEPOSITS_PATH}
        hidden={{}}
        selects={
          scope === null
            ? [
                {
                  name: "person",
                  label: "Person",
                  value: String(person ?? ""),
                  options: [
                    { value: "", label: "Everybody" },
                    ...[...holders].sort((x, y) => x.name.localeCompare(y.name)).map((h) => ({ value: String(h.userId), label: h.name })),
                  ],
                },
              ]
            : []
        }
        dates={[
          { name: "from", label: "From", value: from, max: today },
          { name: "to", label: "To", value: to, max: today },
        ]}
        clearHref={query ? DEPOSITS_PATH : null}
      />
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty icon={<Landmark size={22} aria-hidden />} title={query ? "Nothing found" : "Nothing put in the bank yet"} />
        ) : (
          <div className={sky.tableWrap}>
            <table className={`${sky.table} ${f.cashBank}`}>
              <thead>
                <tr>
                  <th scope="col">Day</th>
                  <th scope="col">Person</th>
                  <th scope="col">Bank slip</th>
                  <th scope="col" className={sky.num}>Amount</th>
                  <th scope="col">
                    <span className={f.quietHead}>Change</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((d) => (
                  <tr key={d.depositId}>
                    <td>{formatIndiaDate(d.day)}</td>
                    <td>
                      {d.name}
                      {d.enteredById !== d.userId ? <small className={f.sub}>Entered by {d.enteredBy}</small> : null}
                    </td>
                    <td>{d.slipNo}</td>
                    <td className={sky.num}>
                      <b className={d.cancelledBy ? f.gone : undefined}>{rupees(d.amount)}</b>
                    </td>
                    <td>
                      {d.cancelledBy ? (
                        <small className={f.late}>
                          Taken back by {d.cancelledBy}: {d.cancelReason}
                        </small>
                      ) : d.free && (d.userId === actor.userId || actor.helps) ? (
                        <TakeBackDeposit depositId={d.depositId} line={`${rupees(d.amount)}, slip ${d.slipNo}, ${formatIndiaDate(d.day)}`} />
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </SkyPage>
  );
}
