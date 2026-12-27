import { notFound } from "next/navigation";

import { AcceptButton, ReopenButton, ReplyBox } from "@/components/grievances/grievance-dialogs";
import { Conversation, Files, NotReady, StatusPill } from "@/components/grievances/grievance-parts";
import g from "@/components/grievances/grievances.module.css";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAuth } from "@/lib/auth";
import { isActiveStatus } from "@/lib/grievance-rules";
import { getGrievanceForRaiser, grievancesReady, MY_PATH } from "@/lib/grievances";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** One grievance, for whoever wrote it. */
export default async function MyGrievancePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requireAuth(), params, searchParams]);
  if (!/^\d{1,9}$/.test(id)) notFound();
  if (!(await grievancesReady())) return <NotReady />;
  const x = await getGrievanceForRaiser(Number(id), user.userId);
  if (!x) notFound();
  return (
    <SkyPage>
      <SkyHero
        badge="Grievances"
        badgeText={x.ticketNo}
        title={x.subject}
        back={{ href: MY_PATH }}
        actions={
          <>
            {x.canReopen ? <ReopenButton id={x.grievanceId} until={x.reopenUntil ? formatIndiaDate(x.reopenUntil) : null} /> : null}
            {x.status === "resolved" ? <AcceptButton id={x.grievanceId} /> : null}
          </>
        }
      />
      <SkyBanner tone="ok" message={sp.notice} />
      <div className={g.stack}>
        <section className={`${sky.card} ${sky.rise}`}>
          <dl className={g.facts}>
            <div>
              <dt>Status</dt>
              <dd>
                <StatusPill status={x.status} />
              </dd>
            </div>
            <div>
              <dt>About</dt>
              <dd>
                {x.category}
                {x.about ? <span className={g.sub}>{x.about}, who can&rsquo;t see this</span> : null}
              </dd>
            </div>
            <div>
              <dt>Sent</dt>
              <dd>
                {formatIndiaDate(x.receivedOn)}
                {x.byLetter ? <span className={g.sub}>By letter</span> : null}
              </dd>
            </div>
            <div>
              <dt>Your name</dt>
              <dd>{x.isAnonymous ? "Hidden" : "Shown to the college"}</dd>
            </div>
          </dl>
          {x.description || x.files.length > 0 ? (
            <div className={g.said}>
              {x.description ? <p className={g.text}>{x.description}</p> : null}
              <Files urls={x.files} />
            </div>
          ) : null}
        </section>
        <section className={`${sky.card} ${sky.rise}`}>
          <div className={st.head}>
            <h2>Conversation</h2>
          </div>
          <Conversation entries={x.thread} />
          {isActiveStatus(x.status) ? <ReplyBox key={x.thread.length} id={x.grievanceId} mode="writer" /> : null}
        </section>
      </div>
    </SkyPage>
  );
}
