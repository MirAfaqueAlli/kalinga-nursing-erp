import { ShieldCheck } from "lucide-react";
import Link from "next/link";

import { CaseStatusPill, NotReady, PunishmentCell } from "@/components/discipline/case-parts";
import g from "@/components/grievances/grievances.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { disciplineReady, listMyCases, MY_DISCIPLINE_PATH } from "@/lib/discipline";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** The student's own cases: those to explain, and those decided. */
export default async function MyDisciplinePage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const [user, sp] = await Promise.all([requirePermission("student.self.view"), searchParams]);
  if (!(await disciplineReady())) return <NotReady />;
  const rows = await listMyCases(user.userId);
  return (
    <SkyPage>
      <SkyHero badge="Discipline" title="My record" />
      <SkyBanner tone="ok" message={sp.notice} />
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty icon={<ShieldCheck size={26} />} title="Nothing here" text="There is no discipline case about you." />
        ) : (
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Case</th>
                  <th scope="col">Date</th>
                  <th scope="col">Punishment</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.caseId}>
                    <td>
                      <Link href={`${MY_DISCIPLINE_PATH}/${x.caseId}`} className={sky.link}>
                        <b>{x.title}</b>
                      </Link>
                      <span className={g.sub}>{x.caseNo}</span>
                    </td>
                    <td data-label="Date">{formatIndiaDate(x.askedOn ?? x.decidedOn ?? x.reportedOn)}</td>
                    <td data-label="Punishment">
                      <PunishmentCell x={x} />
                    </td>
                    <td data-label="Status">
                      <div>
                        <CaseStatusPill status={x.status} student />
                        {x.status === "asked" && x.answerBy ? <span className={`${g.sub} ${g.waits}`}>Until {formatIndiaDate(x.answerBy)}</span> : null}
                      </div>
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
