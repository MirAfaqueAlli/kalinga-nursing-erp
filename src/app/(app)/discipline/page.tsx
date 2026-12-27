import { Gavel } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import { NotReady, ReportStudent } from "@/components/discipline/case-parts";
import g from "@/components/grievances/grievances.module.css";
import { SkyBand, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { CASES_PATH, DISCIPLINE_DESK, DISCIPLINE_PATH, DISCIPLINE_REPORT, disciplineReady, getDisciplineOverview, MY_DISCIPLINE_PATH, REPORTS_PATH } from "@/lib/discipline";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** What waits for the Principal, and who is kept out now. */
export default async function DisciplineOverviewPage() {
  const user = await requireAuth();
  if (!(await disciplineReady())) return <NotReady />;
  if (!hasAnyPermission(user, DISCIPLINE_DESK)) redirect(hasAnyPermission(user, DISCIPLINE_REPORT) ? REPORTS_PATH : MY_DISCIPLINE_PATH);
  const o = await getDisciplineOverview();
  const most = Math.max(1, ...o.kinds.map((k) => k.count));

  return (
    <SkyPage>
      <SkyHero badge="Discipline" title="Discipline" actions={<ReportStudent user={user} />} />
      {o.total === 0 ? (
        <section className={`${sky.card} ${sky.rise}`}>
          <SkyEmpty icon={<Gavel size={26} />} title="No cases yet" text="Teachers and the office report a student here." />
        </section>
      ) : (
        <>
          <div className={`${a.bandWrap} ${sky.rise}`}>
            <SkyBand
              label="Cases now"
              items={[
                { label: "New reports", value: o.reported, href: `${CASES_PATH}?status=reported` },
                { label: "Waiting for the student", value: o.asked, href: `${CASES_PATH}?status=asked` },
                { label: "Ready to decide", value: o.ready, href: `${CASES_PATH}?status=ready` },
                { label: "Suspended today", value: o.suspended.length, href: `${CASES_PATH}?status=suspended` },
              ]}
            />
          </div>
          <div className={g.columns}>
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>Waiting for you</h2>
                {o.waiting.length > 8 ? (
                  <Link href={`${CASES_PATH}?status=waiting`} className={sky.link}>
                    All {o.waiting.length}
                  </Link>
                ) : null}
              </div>
              {o.waiting.length === 0 ? (
                <p className={g.none}>Nothing is waiting.</p>
              ) : (
                <ul className={g.rows}>
                  {o.waiting.slice(0, 8).map((x) => (
                    <li key={x.caseId}>
                      <Link href={`${DISCIPLINE_PATH}/${x.caseId}`}>
                        <span>
                          {x.studentName}
                          <span className={g.sub}>{x.title}</span>
                        </span>
                        <span className={g.muted}>{x.status === "reported" ? `New, ${formatIndiaDate(x.reportedOn)}` : x.status === "answered" ? "Explained" : "Didn’t explain in time"}</span>
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            <div className={g.stack}>
              {o.toRemove.length > 0 ? (
                <section className={`${sky.card} ${sky.rise}`}>
                  <div className={st.head}>
                    <h2>Expelled, still on the student list</h2>
                  </div>
                  <ul className={g.rows}>
                    {o.toRemove.map((x) => (
                      <li key={x.caseId}>
                        <Link href={`${DISCIPLINE_PATH}/${x.caseId}`}>
                          <span>{x.studentName}</span>
                          <span className={g.late}>{formatIndiaDate(x.removalOn!)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : null}
              <section className={`${sky.card} ${sky.rise}`}>
                <div className={st.head}>
                  <h2>Suspended today</h2>
                </div>
                {o.suspended.length === 0 ? (
                  <p className={g.none}>Nobody.</p>
                ) : (
                  <ul className={g.rows}>
                    {o.suspended.map((x) => (
                      <li key={x.caseId}>
                        <Link href={`${DISCIPLINE_PATH}/${x.caseId}`}>
                          <span>
                            {x.studentName}
                            <span className={g.sub}>{x.batchName}</span>
                          </span>
                          <span className={g.muted}>till {formatIndiaDate(x.suspensionTo!)}</span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
              <section className={`${sky.card} ${sky.rise}`}>
                <div className={st.head}>
                  <h2>What they are about</h2>
                  <span className={g.muted}>Last 12 months</span>
                </div>
                {o.kinds.length === 0 ? (
                  <p className={g.none}>None in the last 12 months.</p>
                ) : (
                  <ul className={g.rows}>
                    {o.kinds.map((k) => (
                      <li key={k.kindId ?? 0}>
                        <Link href={`${CASES_PATH}?kind=${k.kindId ?? ""}&from=${o.yearAgo}`}>
                          <span>{k.label}</span>
                          <span className={g.meter}>
                            <span className={g.track} aria-hidden>
                              <i style={{ width: `${(k.count / most) * 100}%` }} />
                            </span>
                            <b>{k.count}</b>
                          </span>
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            </div>
          </div>
        </>
      )}
    </SkyPage>
  );
}
