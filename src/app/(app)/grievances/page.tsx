import { MessageSquareWarning } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import { NotReady, PaperLetter, PrivateMark } from "@/components/grievances/grievance-parts";
import g from "@/components/grievances/grievances.module.css";
import { SkyBand, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { daysText } from "@/lib/grievance-rules";
import { countGivenToMe, DESK_VIEW, getGrievanceOverview, getViewer, GRIEVANCES_PATH, grievancesReady, LIST_PATH, MY_PATH } from "@/lib/grievances";

export const dynamic = "force-dynamic";

/** What waits, for how long, and what people write about. */
export default async function GrievancesOverviewPage() {
  const user = await requireAuth();
  if (!(await grievancesReady())) return <NotReady />;
  const viewer = await getViewer(user);
  if (!hasAnyPermission(user, DESK_VIEW)) redirect((await countGivenToMe(viewer)) > 0 ? LIST_PATH : MY_PATH);
  const o = await getGrievanceOverview(viewer);
  const late = o.active.filter((x) => x.late).length;
  const answers = o.active.filter((x) => x.waitsForUs).length;
  const most = Math.max(1, ...o.kinds.map((k) => k.count));

  return (
    <SkyPage>
      <SkyHero badge="Grievances" title="Grievances" actions={<PaperLetter user={user} main />} />
      {o.active.length === 0 && o.kinds.length === 0 ? (
        <section className={`${sky.card} ${sky.rise}`}>
          <SkyEmpty icon={<MessageSquareWarning size={26} />} title="No grievances yet" text="Students and staff write them under My Grievances." />
        </section>
      ) : (
        <>
          <div className={`${a.bandWrap} ${sky.rise}`}>
            <SkyBand
              label="Grievances now"
              items={[
                { label: "Not finished", value: o.active.length, href: `${LIST_PATH}?status=active` },
                { label: "Nobody started", value: o.active.filter((x) => x.status === "open").length, href: `${LIST_PATH}?status=open` },
                { label: "Waiting for our answer", value: answers, href: `${LIST_PATH}?status=answer` },
                ...(o.answerDays === null ? [] : [{ label: "Late", value: late, href: `${LIST_PATH}?status=late` }]),
                { label: "Usual time to decide", value: o.averageDays === null ? "–" : daysText(Math.max(1, o.averageDays)) },
              ]}
            />
          </div>
          <div className={g.columns}>
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>Waiting longest</h2>
              </div>
              {o.active.length === 0 ? (
                <p className={g.none}>Nothing is waiting.</p>
              ) : (
                <ul className={g.rows}>
                  {o.active.slice(0, 6).map((x) => (
                    <li key={x.grievanceId}>
                      <Link href={`${GRIEVANCES_PATH}/${x.grievanceId}`}>
                        <span>
                          {x.subject}
                          <span className={g.sub}>
                            {x.category}, {x.handler ?? (x.status === "open" ? "nobody started" : "no handler")} {x.restricted ? <PrivateMark /> : null}
                          </span>
                        </span>
                        <span className={x.late ? g.late : undefined}>
                          {daysText(x.days)}
                          {x.late ? ", late" : ""}
                        </span>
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
                    <li key={k.categoryId ?? 0}>
                      <Link href={`${LIST_PATH}?kind=${k.categoryId ?? ""}&from=${o.yearAgo}`}>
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
        </>
      )}
    </SkyPage>
  );
}
