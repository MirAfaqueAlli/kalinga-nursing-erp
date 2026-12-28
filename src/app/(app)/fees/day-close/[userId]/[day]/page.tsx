import Link from "next/link";
import { notFound } from "next/navigation";

import { CashDayPaper } from "@/components/fees/cash-day-paper";
import { CountCash, OpenAgain } from "@/components/fees/cash-steps";
import f from "@/components/fees/fees.module.css";
import r from "@/components/fees/receipt.module.css";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { dayHref, DAYS_PATH, DAYS_VIEW, getCashDay, getCollege, hasDayBook } from "@/lib/day-close";
import { DENOMINATIONS, differenceText } from "@/lib/day-close-rules";
import { cashActor, cashScope } from "@/lib/day-close-tabs";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";
import { formatIstDateTime } from "@/lib/notice-rules";

export const dynamic = "force-dynamic";

/** One person's cash of one day: what came in, what should be there, the count, and the paper. */
export default async function CashDayPage({
  params,
  searchParams,
}: {
  params: Promise<{ userId: string; day: string }>;
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const [{ userId: rawId, day }, sp, session] = await Promise.all([params, searchParams, requireAnyPermission(DAYS_VIEW)]);
  const userId = Number(rawId);
  if (!Number.isSafeInteger(userId) || userId <= 0 || !isValidIsoDate(day)) notFound();
  if (cashScope(session) !== null && userId !== session.userId) notFound();
  const [x, ready] = await Promise.all([getCashDay(userId, day), hasDayBook()]);
  if (!x) notFound();

  const actor = cashActor(session);
  const own = userId === actor.userId;
  const closes = own || actor.helps;
  const on = formatIndiaDate(day);
  const paper = x.close !== null;
  const minus = (n: number) => `− ${rupees(n)}`;
  const slips = x.deposits.filter((d) => !d.afterCount).map((d) => d.slipNo).join(", ");
  const afterwards = x.deposits.filter((d) => d.afterCount);
  const papers = x.entries.filter((e) => (e.mode === "cheque" || e.mode === "dd") && e.amount > 0 && !e.cancelled);
  const notes = x.close ? DENOMINATIONS.filter((d) => x.close!.notes[d] > 0).map((d) => `₹${d} × ${x.close!.notes[d]}`) : [];

  return (
    <div>
      <div className={paper ? r.screen : undefined}>
        <SkyPage>
          <SkyHero
            badge="Day Close"
            title={own ? `Your cash, ${on}` : `${x.name}, ${on}`}
            back={{ href: DAYS_PATH }}
            actions={
              <>
                {x.isLastClosed && actor.helps && !own && ready ? <OpenAgain userId={userId} day={day} name={x.name} /> : null}
                {paper ? <PrintButton doc="day-close" primary /> : null}
              </>
            }
          />
          <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
          <SkyBanner tone="error" message={ready ? undefined : "Closing a day works after database change 79 is run."} />
          <div className={f.counter}>
            <div className={f.stack}>
              <section className={`${sky.card} ${sky.rise}`}>
                <div className={st.head}>
                  <h2>Cash</h2>
                </div>
                <ul className={f.lines}>
                  <li>
                    <span>There from before</span>
                    <b>{rupees(x.before)}</b>
                  </li>
                  <li>
                    <span>Taken</span>
                    <b>{rupees(x.taken)}</b>
                  </li>
                  {x.givenBack > 0 ? (
                    <li>
                      <span>Given back to students</span>
                      <b>{minus(x.givenBack)}</b>
                    </li>
                  ) : null}
                  {x.banked > 0 ? (
                    <li>
                      <span>
                        Put in the bank
                        {slips ? <small>Slip {slips}</small> : null}
                      </span>
                      <b>{minus(x.banked)}</b>
                    </li>
                  ) : null}
                  <li className={f.total}>
                    <span>There should be</span>
                    <b>{rupees(x.expected)}</b>
                  </li>
                  {!x.close && x.later !== 0 ? (
                    <li>
                      <span>Came and went after this day</span>
                      <b>{x.later < 0 ? minus(-x.later) : rupees(x.later)}</b>
                    </li>
                  ) : null}
                </ul>
              </section>
              <section className={`${sky.card} ${sky.rise}`}>
                <div className={st.head}>
                  <h2>All money of the day</h2>
                </div>
                <ul className={f.lines}>
                  {x.modes.length === 0 ? (
                    <li>
                      <span>Nothing is left on this day.</span>
                    </li>
                  ) : null}
                  {x.modes.map((m) => (
                    <li key={m.mode}>
                      <span>
                        {m.label}
                        {m.refundedPaise > 0 ? <small>{rupees(m.collectedPaise / 100)} taken, {rupees(m.refundedPaise / 100)} given back</small> : null}
                      </span>
                      <b>{m.netPaise < 0 ? minus(-m.netPaise / 100) : rupees(m.netPaise / 100)}</b>
                    </li>
                  ))}
                </ul>
              </section>
            </div>
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>{x.close ? "The count" : "Count the cash"}</h2>
              </div>
              {x.close ? (
                <dl className={`${f.facts} ${f.inCard}`}>
                  <dt>Counted</dt>
                  <dd>{rupees(x.close.counted)}</dd>
                  <dt>Difference</dt>
                  <dd className={x.close.difference ? f.late : f.good}>{differenceText(x.close.difference) ?? "None, it matches"}</dd>
                  {x.close.reason ? (
                    <>
                      <dt>Why</dt>
                      <dd>{x.close.reason}</dd>
                    </>
                  ) : null}
                  {notes.length > 0 ? (
                    <>
                      <dt>Notes and coins</dt>
                      <dd>
                        {notes.map((n) => (
                          <span key={n}>{n}</span>
                        ))}
                      </dd>
                    </>
                  ) : null}
                  {x.later !== 0 ? (
                    <>
                      <dt>Of this after {on}</dt>
                      <dd>{x.later < 0 ? minus(-x.later) : rupees(x.later)}</dd>
                    </>
                  ) : null}
                  <dt>Closed by</dt>
                  <dd>
                    {x.close.byName}
                    <span>{formatIstDateTime(x.close.at)}</span>
                  </dd>
                  {afterwards.map((d) => (
                    <div key={d.depositId} style={{ display: "contents" }}>
                      <dt>Then put in the bank</dt>
                      <dd>
                        {rupees(d.amount)}
                        <span>Slip {d.slipNo}</span>
                      </dd>
                    </div>
                  ))}
                </dl>
              ) : x.olderOpen ? (
                <p className={`${sky.hint} ${f.inCard}`}>
                  <Link href={dayHref(userId, x.olderOpen)} className={sky.link}>
                    Close {formatIndiaDate(x.olderOpen)} first
                  </Link>
                </p>
              ) : closes && ready ? (
                <>
                  {x.later !== 0 ? <p className={`${sky.hint} ${f.beforeForm}`}>Count all the cash there is now, also what came after {on}.</p> : null}
                  <CountCash userId={userId} day={day} shouldBe={Math.round((x.expected + x.later) * 100) / 100} />
                </>
              ) : (
                <p className={`${sky.hint} ${f.inCard}`}>{closes ? "It can't be closed yet." : `${x.name} counts the cash and closes this day.`}</p>
              )}
            </section>
          </div>
          {x.earlier.length > 0 ? (
            <section className={`${sky.card} ${sky.rise} ${f.below}`}>
              <div className={st.head}>
                <h2>Counted before</h2>
              </div>
              <ul className={f.lines}>
                {x.earlier.map((c) => (
                  <li key={c.countId}>
                    <span>
                      {rupees(c.counted)}, {c.difference ? <em className={f.late} style={{ display: "inline" }}>{differenceText(c.difference)}</em> : "no difference"}
                      {c.reason ? <small>{c.reason}</small> : null}
                      <small>
                        Counted by {c.by}, {formatIstDateTime(c.at)}
                      </small>
                      <small>
                        Opened again by {c.openedBy}, {formatIstDateTime(c.openedAt)}: {c.why}
                      </small>
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {papers.length > 0 ? (
            <section className={`${sky.card} ${sky.rise} ${f.below}`}>
              <div className={st.head}>
                <h2>Cheques and drafts for the bank</h2>
              </div>
              <ul className={f.lines}>
                {papers.map((p) => (
                  <li key={p.paymentId}>
                    <span>
                      {p.modeLabel} {p.number ?? "without a number"}
                      <small>{p.name}</small>
                    </span>
                    <b>{rupees(p.amount)}</b>
                  </li>
                ))}
              </ul>
            </section>
          ) : null}
          {x.entries.length > 0 ? (
            <section className={`${sky.card} ${sky.rise} ${f.below}`}>
              <div className={st.head}>
                <h2>Receipts</h2>
              </div>
              <div className={sky.tableWrap}>
                <table className={`${sky.table} ${f.dayEntries}`}>
                  <thead>
                    <tr>
                      <th scope="col">Student</th>
                      <th scope="col">Receipt</th>
                      <th scope="col">Paid by</th>
                      <th scope="col" className={sky.num}>Amount</th>
                    </tr>
                  </thead>
                  <tbody>
                    {x.entries.map((e) => (
                      <tr key={e.paymentId}>
                        <td>{e.name}</td>
                        <td>
                          {e.receiptId ? (
                            <Link href={`/fees/receipts/${e.receiptId}`} className={sky.link}>
                              {e.receiptNo}
                            </Link>
                          ) : (
                            "Money given back"
                          )}
                          {e.cancelled ? <small className={f.late}>Cancelled</small> : null}
                          {e.paidOn.slice(0, 10) !== day ? <small className={f.sub}>Paid {formatIndiaDate(e.paidOn.slice(0, 10))}</small> : null}
                        </td>
                        <td>
                          {e.modeLabel}
                          {e.number ? <small className={f.sub}>{e.number}</small> : null}
                        </td>
                        <td className={sky.num}>
                          <b className={e.cancelled ? f.gone : undefined}>{e.amount < 0 ? minus(-e.amount) : rupees(e.amount)}</b>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          ) : null}
        </SkyPage>
      </div>
      {paper ? <CashDayPaper x={x} institution={await getCollege()} /> : null}
    </div>
  );
}
