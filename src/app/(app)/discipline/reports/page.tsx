import { Gavel } from "lucide-react";
import Link from "next/link";

import { CaseStatusPill, NotReady, PunishmentCell, ReportStudent } from "@/components/discipline/case-parts";
import g from "@/components/grievances/grievances.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { DISCIPLINE_PATH, DISCIPLINE_REPORT, disciplineReady, listMyReports } from "@/lib/discipline";
import { isPunished } from "@/lib/discipline-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** What a teacher or the office reported, and what came of it. */
export default async function MyReportsPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const [user, sp] = await Promise.all([requireAnyPermission(DISCIPLINE_REPORT), searchParams]);
  if (!(await disciplineReady())) return <NotReady />;
  const rows = await listMyReports(user.userId);
  return (
    <SkyPage>
      <SkyHero badge="Discipline" title="My reports" actions={<ReportStudent user={user} />} />
      <SkyBanner tone="ok" message={sp.notice} />
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty icon={<Gavel size={26} />} title="You have reported nobody" text="Report a student to the Principal, who decides what happens." />
        ) : (
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Case</th>
                  <th scope="col">Student</th>
                  <th scope="col">Reported</th>
                  <th scope="col">Punishment</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.caseId}>
                    <td>
                      <Link href={`${DISCIPLINE_PATH}/${x.caseId}`} className={sky.link}>
                        <b>{x.title}</b>
                      </Link>
                      <span className={g.sub}>
                        {x.caseNo}, {x.kind ?? "Other"}
                      </span>
                    </td>
                    <td data-label="Student">
                      <div>
                        {x.studentName}
                        <span className={g.sub}>{x.batchName}</span>
                      </div>
                    </td>
                    <td data-label="Reported">{formatIndiaDate(x.reportedOn)}</td>
                    <td data-label="Punishment">{isPunished(x.status) ? <PunishmentCell x={x} /> : <span className={g.muted}>–</span>}</td>
                    <td data-label="Status">
                      <CaseStatusPill status={x.status} />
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
