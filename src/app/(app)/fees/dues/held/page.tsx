import { CheckCircle2 } from "lucide-react";
import Link from "next/link";

import { recheckFeeHoldAction } from "@/app/(app)/fees/dues/actions";
import f from "@/components/fees/fees.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { DUES_HELD, DUES_PATH, DUES_VIEW, loadDues } from "@/lib/dues";
import { duesTabs } from "@/lib/dues-tabs";
import { getExamConfig, listFeeHolds } from "@/lib/exams";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** Hall tickets held back for fees in exams that are not over, and what clears each. */
export default async function DuesHeldPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requireAnyPermission(DUES_HELD)]);
  const opens = hasAnyPermission(session, DUES_VIEW);
  const [rows, config, dues] = await Promise.all([listFeeHolds(), getExamConfig(), opens ? loadDues() : []]);
  const one = (x: unknown) => (typeof x === "string" ? x : undefined);

  return (
    <SkyPage>
      <SkyHero badge="Fees" title="Dues" back={{ href: "/fees" }} tabsLabel="Dues" tabs={duesTabs(session, "held", { list: dues.length, held: rows.length })} />
      <SkyBanner tone="ok" message={one(sp.notice)} />
      <SkyBanner tone="error" message={one(sp.error)} />
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty icon={<CheckCircle2 size={22} aria-hidden />} title="No hall ticket is held for fees" />
        ) : (
          <div className={sky.tableWrap}>
            <table className={`${sky.table} ${f.held}`}>
              <thead>
                <tr>
                  <th scope="col">Student</th>
                  <th scope="col">Exam</th>
                  <th scope="col">To pay for the hall ticket</th>
                  <th scope="col" aria-label="Check again" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => {
                  const toPay = Math.max(0, r.overdue - config.duesTolerance);
                  return (
                    <tr key={r.ticketId}>
                      <td>
                        {opens ? <Link href={`${DUES_PATH}/${r.studentId}`}>{r.name}</Link> : r.name}
                        <small className={f.sub}>
                          {r.rollNo ?? r.admissionNo}, {r.batchName}
                        </small>
                      </td>
                      <td>
                        {r.examName}
                        {r.examStart ? <small className={f.sub}>From {formatIndiaDate(r.examStart)}</small> : null}
                      </td>
                      <td data-label="To pay">
                        <b>{toPay > 0 ? rupees(toPay) : "Paid"}</b>
                        {r.otherReasons.length > 0 ? <small className={f.late}>Also held by the Exam Cell: {r.otherReasons.join("; ")}</small> : null}
                      </td>
                      <td>
                        <form action={recheckFeeHoldAction}>
                          <input type="hidden" name="ticketId" value={r.ticketId} />
                          <SkySubmit pendingLabel="Checking…" className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                            Check again
                          </SkySubmit>
                        </form>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </SkyPage>
  );
}
