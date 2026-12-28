import Link from "next/link";
import { notFound } from "next/navigation";
import type { ReactNode } from "react";

import { AskButton, CancelButton, ChangeButton, DecideButton, DismissButton, LetterGivenButton, NoteButton, TakeBackButton, TypeAnswerButton } from "@/components/discipline/case-dialogs";
import { CaseLetter, CaseStatusPill, Facts, letterOf, NotReady, PunishmentCell } from "@/components/discipline/case-parts";
import r from "@/components/fees/receipt.module.css";
import { Files } from "@/components/grievances/grievance-parts";
import g from "@/components/grievances/grievances.module.css";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { requireAuth } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getCollege } from "@/lib/day-close";
import { CASES_PATH, decisionFacts, DISCIPLINE_PATH, disciplineReady, getCaseForDesk, getCaseForReporter, getCaseViewer, getDisciplineLists, REPORTS_PATH } from "@/lib/discipline";
import { canStep, isOpenCase, isPunished, mayStep, wasHeard, type StaffStep } from "@/lib/discipline-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

const HAPPENED: Record<string, string> = {
  asked: "Asked the student to explain",
  asked_again: "Changed the request",
  answered: "The student explained",
  typed: "Typed in what the student said",
  changed: "Changed the case",
  decided: "Decided",
  dismissed: "Closed without a punishment",
  letter: "The letter was given",
  read: "Read the decision",
  cancelled: "Cancelled the decision",
  taken_back: "Took the report back",
};

function Section({ title, side, children }: { title: string; side?: ReactNode; children: ReactNode }) {
  return (
    <section className={`${sky.card} ${sky.rise}`}>
      <div className={st.head}>
        <h2>{title}</h2>
        {side}
      </div>
      {children}
    </section>
  );
}

/** One case: the desk sees the whole story, whoever reported it sees what came of it. */
export default async function CasePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requireAuth(), params, searchParams]);
  if (!/^\d{1,9}$/.test(id)) notFound();
  if (!(await disciplineReady())) return <NotReady />;
  const viewer = getCaseViewer(user);
  const x = await getCaseForDesk(Number(id), viewer);
  if (!x) return <OwnReport caseId={Number(id)} viewer={viewer} notice={sp.notice} />;

  const key = x.caseId;
  const may = (step: StaffStep) => canStep(step, x.status) && mayStep(viewer, step, x);
  const [{ kinds, punishments }, college] = await Promise.all([getDisciplineLists(), getCollege()]);
  // A kind that was switched off stays on its old cases.
  if (x.categoryId && !kinds.some((k) => k.valueId === x.categoryId)) kinds.push({ valueId: x.categoryId, code: "", label: x.kind ?? "Other" });
  const today = todayKolkataIso();
  const heard = wasHeard(x, today);
  const facts = decisionFacts(x);
  const effects = [
    x.fineLineId ? "The fine comes off the bill. Money paid for it already counts for the other fees; what is too much goes to Refunds." : null,
    x.suspensionFrom ? "The suspension ends. Classes marked absent stay as they are." : null,
    x.banFrom ? "Hall tickets are checked again." : null,
  ].filter((t): t is string => t !== null);

  return (
    <SkyPage>
      <div className={r.screen}>
        <SkyHero
          badge="Discipline"
          badgeText={x.caseNo}
          title={x.title}
          back={{ href: CASES_PATH }}
          actions={
            <>
              {letterOf(x.status) ? <PrintButton doc="letter" label="Print letter" /> : null}
              {may("take_back") ? <TakeBackButton id={key} /> : null}
              {may("change") ? <ChangeButton id={key} kinds={kinds} kind={String(x.categoryId ?? "")} title={x.title} happenedOn={x.happenedOn ?? ""} today={today} /> : null}
              {may("dismiss") ? <DismissButton id={key} asked={x.askedOn !== null} /> : null}
              {may("decide") ? <DecideButton id={key} punishments={punishments} heard={heard} today={today} parentEmail={x.parentEmail} main={heard} /> : null}
              {x.status === "reported" && may("ask") ? <AskButton id={key} again={false} value={x.description ?? ""} answerBy="" showFiles={false} today={today} hasFiles={x.reportFiles.length > 0} parentEmail={x.parentEmail} hasLogin={x.studentUserId !== null} /> : null}
              {may("cancel") ? <CancelButton id={key} effects={effects} /> : null}
              {may("letter_given") ? <LetterGivenButton id={key} /> : null}
            </>
          }
        />
        <SkyBanner tone="ok" message={sp.notice} />
        <div className={g.stack}>
          <section className={`${sky.card} ${sky.rise}`}>
            <Facts
              items={[
                { label: "Status", value: <CaseStatusPill status={x.status} /> },
                {
                  label: "Student",
                  value: hasPermission(user, "student.profile.view") ? (
                    <Link href={`/students/directory/${x.studentId}`} className={sky.link}>
                      {x.studentName}
                    </Link>
                  ) : (
                    x.studentName
                  ),
                  sub: x.batchName,
                },
                { label: "About", value: x.kind ?? "Other" },
                { label: "Happened on", value: x.happenedOn ? formatIndiaDate(x.happenedOn) : "–" },
                { label: "Reported by", value: x.reporter, sub: formatIndiaDate(x.reportedOn) },
              ]}
            />
            {x.description || x.reportFiles.length > 0 ? (
              <div className={g.said}>
                {x.description ? <p className={g.text}>{x.description}</p> : null}
                <Files urls={x.reportFiles} pdfName="Paper" />
              </div>
            ) : null}
          </section>

          {x.askedOn || x.answerText || may("type_answer") ? (
            <Section
              title="The student's side"
              side={
                may("type_answer") ? (
                  <span className={g.send}>
                    {x.status === "asked" ? (
                      <AskButton
                        key={`${x.askedText}${x.answerBy}`}
                        id={key}
                        again
                        value={x.askedText ?? ""}
                        answerBy={x.answerBy && x.answerBy >= today ? x.answerBy : ""}
                        showFiles={x.showFiles === 1}
                        today={today}
                        hasFiles={x.reportFiles.length > 0}
                        parentEmail={x.parentEmail}
                        hasLogin={x.studentUserId !== null}
                      />
                    ) : null}
                    <TypeAnswerButton id={key} />
                  </span>
                ) : null
              }
            >
              {x.askedOn ? (
                <div className={g.said}>
                  <p className={g.muted}>
                    Asked on {formatIndiaDate(x.askedOn)}, to explain until {x.answerBy ? formatIndiaDate(x.answerBy) : "–"}
                  </p>
                  <p className={g.text}>{x.askedText}</p>
                </div>
              ) : null}
              {x.answerText ? (
                <div className={g.said}>
                  <p className={g.muted}>
                    Explained on {x.answeredOn ? formatIndiaDate(x.answeredOn) : "–"}
                    {x.typedBy ? `, typed in by ${x.typedBy}` : ""}
                  </p>
                  <p className={g.text}>{x.answerText}</p>
                  <Files urls={x.answerFiles} pdfName="Paper" />
                </div>
              ) : (
                <p className={g.none}>
                  {x.status === "asked" ? (heard ? "The student didn’t explain in time. You can decide now, or give more days." : "No explanation yet.") : x.askedOn ? "The student didn’t explain." : "Not asked yet."}
                </p>
              )}
            </Section>
          ) : null}

          {x.punishment ? (
            <Section title="Decision">
              <Facts items={[{ label: "Punishment", value: x.punishment }, ...facts, { label: "Decided on", value: x.decidedOn ? formatIndiaDate(x.decidedOn) : "–" }]} />
              {x.decisionText ? (
                <div className={g.said}>
                  <p className={g.text}>{x.decisionText}</p>
                </div>
              ) : null}
            </Section>
          ) : null}
          {x.endNote ? (
            <Section title={x.status === "cancelled" ? "Why it was cancelled" : "Why there is no punishment"}>
              <div className={g.said}>
                <p className={g.text}>{x.endNote}</p>
              </div>
            </Section>
          ) : null}

          {x.earlier.length > 0 || isOpenCase(x.status) ? (
            <Section title="Other cases of this student">
              {x.earlier.length === 0 ? (
                <p className={g.none}>None.</p>
              ) : (
                <ul className={g.rows}>
                  {x.earlier.map((e) => (
                    <li key={e.caseId}>
                      <Link href={`${DISCIPLINE_PATH}/${e.caseId}`}>
                        <span>
                          {e.title}
                          <span className={g.sub}>
                            {formatIndiaDate(e.reportedOn)}
                            {e.punishment && isPunished(e.status) ? `, ${e.punishment}` : ""}
                          </span>
                        </span>
                        <CaseStatusPill status={e.status} />
                      </Link>
                    </li>
                  ))}
                </ul>
              )}
            </Section>
          ) : null}

          <Section title="History and notes" side={may("note") ? <NoteButton id={key} /> : null}>
            <ol className={g.thread}>
              <li>
                <div className={g.by}>
                  <b>{x.reporter}</b>
                  <span>{formatIndiaDate(x.reportedOn)}</span>
                </div>
                <p className={g.what}>Reported it</p>
              </li>
              {x.history.map((u) => (
                <li key={u.updateId} className={u.kind === "note" ? g.internal : ["answered", "read"].includes(u.kind) ? g.writer : undefined}>
                  <div className={g.by}>
                    <b>{u.author}</b>
                    <span>{formatIndiaDate(u.day)}</span>
                  </div>
                  {HAPPENED[u.kind] ? <p className={g.what}>{HAPPENED[u.kind]}</p> : null}
                  {u.body && !["dismissed", "cancelled"].includes(u.kind) ? <p className={g.text}>{u.body}</p> : null}
                  <Files urls={u.files} pdfName="Paper" />
                </li>
              ))}
            </ol>
          </Section>
        </div>
      </div>
      <CaseLetter x={x} institution={college} />
    </SkyPage>
  );
}

async function OwnReport({ caseId, viewer, notice }: { caseId: number; viewer: ReturnType<typeof getCaseViewer>; notice?: string }) {
  const x = await getCaseForReporter(caseId, viewer);
  if (!x) notFound();
  return (
    <SkyPage>
      <SkyHero badge="Discipline" badgeText={x.caseNo} title={x.title} back={{ href: REPORTS_PATH }} actions={canStep("take_back", x.status) ? <TakeBackButton id={x.caseId} /> : null} />
      <SkyBanner tone="ok" message={notice} />
      <section className={`${sky.card} ${sky.rise}`}>
        <Facts
          items={[
            { label: "Status", value: <CaseStatusPill status={x.status} /> },
            { label: "Student", value: x.studentName, sub: x.batchName },
            { label: "About", value: x.kind ?? "Other" },
            { label: "Happened on", value: x.happenedOn ? formatIndiaDate(x.happenedOn) : "–" },
            { label: "Reported on", value: formatIndiaDate(x.reportedOn) },
            isPunished(x.status) ? { label: "Punishment", value: <PunishmentCell x={x} /> } : null,
          ]}
        />
        <div className={g.said}>
          <p className={g.text}>{x.description}</p>
          <Files urls={x.reportFiles} pdfName="Paper" />
        </div>
      </section>
    </SkyPage>
  );
}
