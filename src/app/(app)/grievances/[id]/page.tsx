import { notFound, redirect } from "next/navigation";

import { ChangeButton, GiveBackButton, GiveButton, OpenAgainButton, RejectButton, ReplyBox, ResolveButton, StartButton } from "@/components/grievances/grievance-dialogs";
import { Conversation, Files, loadChoices, NotReady, PrivateMark, StatusPill } from "@/components/grievances/grievance-parts";
import g from "@/components/grievances/grievances.module.css";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAuth } from "@/lib/auth";
import { daysText, isActiveStatus } from "@/lib/grievance-rules";
import { getGrievanceForStaff, getViewer, grievancesReady, LIST_PATH, listHandlerChoices, MY_PATH } from "@/lib/grievances";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** One grievance, for the college's side. */
export default async function GrievancePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requireAuth(), params, searchParams]);
  if (!/^\d{1,9}$/.test(id)) notFound();
  if (!(await grievancesReady())) return <NotReady />;
  const x = await getGrievanceForStaff(Number(id), await getViewer(user));
  if (!x) notFound();
  if (x.own) redirect(`${MY_PATH}/${id}`);
  const key = x.grievanceId;
  const active = isActiveStatus(x.status);
  const manages = x.access === "manage";
  const handles = manages || x.access === "handle";
  const [choices, people] = manages && active ? await Promise.all([loadChoices(null), listHandlerChoices(key)]) : [null, []];
  // A kind that was switched off stays on its old grievances.
  if (choices && x.categoryId && !choices.kinds.some((k) => k.valueId === x.categoryId)) choices.kinds.push({ valueId: x.categoryId, label: x.category, restricted: x.restricted });
  if (choices && x.about && !choices.abouts.some((p) => p.value === x.about)) choices.abouts.push({ value: x.about, label: "Same person as now" });

  return (
    <SkyPage>
      <SkyHero
        badge="Grievances"
        badgeText={x.ticketNo}
        title={x.subject}
        back={{ href: LIST_PATH }}
        actions={
          x.access === "own" ? (
            <GiveBackButton id={key} main />
          ) : active ? (
            <>
              {x.access === "handle" ? <GiveBackButton id={key} /> : null}
              {choices ? <ChangeButton id={key} {...choices} kind={String(x.categoryId ?? "")} about={x.about} /> : null}
              {manages ? <GiveButton id={key} people={people} current={x.handlerStaffId} hiddenName={x.isAnonymous && !x.byLetter} /> : null}
              {handles && x.status === "open" ? <StartButton id={key} /> : null}
              {manages ? <RejectButton id={key} reachable={x.reachable} /> : null}
              {handles ? <ResolveButton id={key} reachable={x.reachable} /> : null}
            </>
          ) : manages ? (
            <OpenAgainButton id={key} reachable={x.reachable} />
          ) : null
        }
      />
      <SkyBanner tone="ok" message={sp.notice} />
      <div className={g.stack}>
        {x.access === "own" ? (
          <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
            <p className={g.text}>You wrote this grievance yourself, so you can&rsquo;t handle it. Give it back. Nobody is told why.</p>
          </section>
        ) : (
          <>
            <section className={`${sky.card} ${sky.rise}`}>
              <dl className={g.facts}>
                <div>
                  <dt>Status</dt>
                  <dd>
                    <StatusPill status={x.status} />
                  </dd>
                </div>
                <div>
                  <dt>From</dt>
                  <dd>
                    {x.from}
                    {x.byLetter ? <span className={g.sub}>By letter</span> : null}
                  </dd>
                </div>
                <div>
                  <dt>Kind</dt>
                  <dd>
                    {x.category} {x.restricted ? <PrivateMark /> : null}
                  </dd>
                </div>
                {x.aboutName ? (
                  <div>
                    <dt>About</dt>
                    <dd>
                      {x.aboutName}
                      <span className={g.sub}>Can&rsquo;t see this</span>
                    </dd>
                  </div>
                ) : null}
                <div>
                  <dt>Handler</dt>
                  <dd>{x.handler ?? "Nobody yet"}</dd>
                </div>
                <div>
                  <dt>Came on</dt>
                  <dd>
                    {formatIndiaDate(x.receivedOn)}
                    <span className={x.late ? `${g.sub} ${g.late}` : g.sub}>
                      {active
                        ? x.late
                          ? `Late, should be decided by ${formatIndiaDate(x.answerBy!)}`
                          : x.answerBy
                            ? `Decide by ${formatIndiaDate(x.answerBy)}`
                            : `Waiting: ${daysText(x.days).toLowerCase()}`
                        : `Decided on ${x.decidedOn ? formatIndiaDate(x.decidedOn) : "–"}`}
                    </span>
                  </dd>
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
                {x.canReopen && x.reachable && x.reopenUntil ? <span className={g.muted}>The writer can reopen it until {formatIndiaDate(x.reopenUntil)}</span> : null}
              </div>
              {!x.reachable && active && handles ? <p className={g.none}>{x.from === "No name given" ? "The letter had no name, so nobody can be answered." : "This person has no login. Tell them yourself, and note it here."}</p> : null}
              {x.thread.length > 0 || x.reachable ? <Conversation entries={x.thread} /> : null}
              {handles ? <ReplyBox key={x.thread.length} id={key} mode={active && x.reachable ? "staff" : "note"} /> : null}
            </section>
          </>
        )}
      </div>
    </SkyPage>
  );
}
