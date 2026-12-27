import { MessageSquareWarning } from "lucide-react";
import Link from "next/link";

import { WriteButton } from "@/components/grievances/grievance-dialogs";
import { loadChoices, NotReady, PaperLetter, StatusPill } from "@/components/grievances/grievance-parts";
import g from "@/components/grievances/grievances.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAuth } from "@/lib/auth";
import { countGivenToMe, getViewer, grievancesReady, LIST_PATH, listMyGrievances, MY_PATH, raiserKindForUser } from "@/lib/grievances";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** What a student or staff member wrote, and the answers. */
export default async function MyGrievancesPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const [user, sp] = await Promise.all([requireAuth(), searchParams]);
  if (!(await grievancesReady())) return <NotReady />;
  const [kind, rows, given] = await Promise.all([raiserKindForUser(user.userId), listMyGrievances(user.userId), getViewer(user).then(countGivenToMe)]);
  const choices = kind ? await loadChoices(user.userId) : null;
  return (
    <SkyPage>
      <SkyHero
        badge="Grievances"
        title="My grievances"
        actions={
          <>
            {given > 0 ? (
              <Link href={`${LIST_PATH}?handler=me&status=active`} className={`${sky.button} ${sky.ghost}`}>
                Given to me ({given})
              </Link>
            ) : null}
            <PaperLetter user={user} main={!choices} />
            {choices ? <WriteButton {...choices} /> : null}
          </>
        }
      />
      <SkyBanner tone="ok" message={sp.notice} />
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty icon={<MessageSquareWarning size={26} />} title={choices ? "You have written no grievance" : "Nothing here"} text={choices ? "Tell the college when something is wrong. You can hide your name." : "Only students and staff write grievances."} />
        ) : (
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Grievance</th>
                  <th scope="col">Sent</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.grievanceId}>
                    <td>
                      <Link href={`${MY_PATH}/${x.grievanceId}`} className={sky.link}>
                        <b>{x.subject}</b>
                      </Link>
                      <span className={g.sub}>
                        {x.ticketNo}, {x.category}
                        {x.isAnonymous ? ", name hidden" : ""}
                      </span>
                      {x.unseen ? <span className={`${g.sub} ${g.waits}`}>New answer</span> : null}
                    </td>
                    <td data-label="Sent">{formatIndiaDate(x.receivedOn)}</td>
                    <td data-label="Status">
                      <StatusPill status={x.status} />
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
