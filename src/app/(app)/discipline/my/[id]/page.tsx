import { notFound } from "next/navigation";

import { ExplainButton, ReadButton } from "@/components/discipline/case-dialogs";
import { CaseLetter, CaseStatusPill, Facts, letterOf, NotReady } from "@/components/discipline/case-parts";
import r from "@/components/fees/receipt.module.css";
import { Files } from "@/components/grievances/grievance-parts";
import g from "@/components/grievances/grievances.module.css";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { requirePermission } from "@/lib/auth";
import { getCollege } from "@/lib/day-close";
import { decisionFacts, disciplineReady, getMyCase, MY_DISCIPLINE_PATH } from "@/lib/discipline";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** One case, for the student it is about. */
export default async function MyCasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requirePermission("student.self.view"), params, searchParams]);
  if (!/^\d{1,9}$/.test(id)) notFound();
  if (!(await disciplineReady())) return <NotReady />;
  const [x, college] = await Promise.all([getMyCase(Number(id), user.userId), getCollege()]);
  if (!x) notFound();
  const late = x.status === "asked" && x.answerBy !== null && x.answerBy < todayKolkataIso();
  return (
    <SkyPage>
      <div className={r.screen}>
        <SkyHero
          badge="Discipline"
          badgeText={x.caseNo}
          title={x.title}
          back={{ href: MY_DISCIPLINE_PATH }}
          actions={
            <>
              {letterOf(x.status) ? <PrintButton doc="letter" label="Print letter" /> : null}
              {x.status === "asked" ? <ExplainButton id={x.caseId} /> : null}
              {x.status === "decided" ? <ReadButton id={x.caseId} /> : null}
            </>
          }
        />
        <SkyBanner tone="ok" message={sp.notice} />
        <div className={g.stack}>
          <section className={`${sky.card} ${sky.rise}`}>
            <Facts
              items={[
                { label: "Status", value: <CaseStatusPill status={x.status} student /> },
                { label: "About", value: x.kind ?? "Other" },
                { label: "Happened on", value: x.happenedOn ? formatIndiaDate(x.happenedOn) : "–" },
                x.status === "asked" && x.answerBy ? { label: "Explain until", value: formatIndiaDate(x.answerBy), sub: late ? "The day is over. Write now, before it is decided." : undefined } : null,
              ]}
            />
            {x.askedText ? (
              <div className={g.said}>
                <p className={g.text}>{x.askedText}</p>
                <Files urls={x.shownFiles} pdfName="Paper" />
              </div>
            ) : null}
          </section>
          {x.answerText ? (
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>Your explanation</h2>
                {x.answeredOn ? <span className={g.muted}>{formatIndiaDate(x.answeredOn)}</span> : null}
              </div>
              <div className={g.said}>
                <p className={g.text}>{x.answerText}</p>
                <Files urls={x.answerFiles} pdfName="Paper" />
              </div>
            </section>
          ) : null}
          {x.punishment ? (
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>Decision</h2>
                {x.decidedOn ? <span className={g.muted}>{formatIndiaDate(x.decidedOn)}</span> : null}
              </div>
              {x.status === "cancelled" ? <p className={g.none}>This decision was cancelled. {x.endNote}</p> : null}
              <Facts items={[{ label: "Punishment", value: x.punishment }, ...decisionFacts(x)]} />
              {x.decisionText ? (
                <div className={g.said}>
                  <p className={g.text}>{x.decisionText}</p>
                </div>
              ) : null}
            </section>
          ) : null}
          {x.status === "dismissed" ? (
            <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
              <p className={g.text}>This case is closed. There is no punishment.</p>
            </section>
          ) : null}
        </div>
      </div>
      <CaseLetter x={x} institution={college} />
    </SkyPage>
  );
}
