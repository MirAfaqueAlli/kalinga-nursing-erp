import { ChevronRight, ClipboardList, FileText, Plus, Send } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { examTabs, RESULT_VIEW } from "@/components/exams/exam-tabs";
import x from "@/components/exams/exams.module.css";
import { PrintMenu } from "@/components/exams/print-menu";
import { RemindMarks } from "@/components/exams/remind-marks";
import { ResultsTable, type ResultPaper } from "@/components/exams/results-table";
import { STAGE_PILL } from "@/components/exams/stage";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { categoryPassList } from "@/lib/exam-pass";
import { categoryPassNote, examStarted, resultGetsMarksheet } from "@/lib/exam-rules";
import { examStage, STAGE_LABEL } from "@/lib/exam-schedule-rules";
import { listMissingMarks } from "@/lib/exam-tell";
import { lastMarks } from "@/lib/exam-paper-rules";
import { boardResultDate } from "@/lib/exam-rolls";
import { getExamConfig, getExamHeader, getExamPapers, getExamResults, listExams, listSupplementaryCandidates, previewResults } from "@/lib/exams";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { formatRupees } from "@/lib/library-rules";

import { createSupplementaryAction, issueMarksheetsAction, publishExamAction, registerSupplementaryAction } from "../../actions";

export const dynamic = "force-dynamic";

const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

export default async function ExamResultsPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission(RESULT_VIEW);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const examId = Number(id);
  const header = Number.isInteger(examId) && examId > 0 ? await getExamHeader(examId) : null;
  if (!header || header.status === "draft") notFound();
  const canPublish = hasPermission(session, "exams.result.publish");
  // The exam office prepares: reminders, marksheets, the supplementary exam.
  const prepares = canPublish || hasPermission(session, "exams.exam.manage");
  const canSee = canPublish || hasPermission(session, "exams.result.view");
  const canRegister = hasPermission(session, "exams.reevaluation.manage");
  const open = header.status === "scheduled" || header.status === "ongoing";
  const published = header.status === "published";
  const again = header.kind === "supplementary";
  const today = todayKolkataIso();
  // Before they are published, only those who prepare the results see them.
  const early = open && hasAnyPermission(session, ["exams.result.publish", "exams.exam.manage", "exams.mark.manage"]);

  const [papers, results, candidates, supps, missing, config, resultDate, categories] = await Promise.all([
    getExamPapers(examId),
    published ? getExamResults(examId) : early ? previewResults(examId) : [],
    again ? listSupplementaryCandidates(examId) : [],
    header.kind === "final" && published ? listExams({ drafts: true }).then((all) => all.filter((e) => e.parentExamId === examId)) : [],
    early ? listMissingMarks(header) : [],
    getExamConfig(),
    boardResultDate(examId),
    categoryPassList(),
  ]);
  const path = `/exams/${examId}/results`;
  // A supplementary paper nobody registered for holds nothing up.
  const written = papers.filter((p) => !again || p.entered > 0 || p.lockedAt || candidates.some((c) => c.scheduleId === p.scheduleId && c.registered));
  const waiting = written.filter((p) => !p.lockedAt);
  const several = new Set(papers.map((p) => p.examTypeId)).size > 1;
  const columns = papers.map(
    (p): ResultPaper => ({
      scheduleId: p.scheduleId,
      code: p.courseCode,
      title: p.courseTitle,
      type: several ? p.componentLabel : null,
      max: p.maxMarks,
      pass: p.passMarks,
      note: published || p.lockedAt || !p.examDate || p.examDate > today || !written.includes(p) ? null : "Not submitted",
    }),
  );
  const tally = (status: string) => results.filter((r) => r.status === status).length;
  const held = results.filter((r) => r.withheldAt !== null).length;
  const withoutSheet = header.kind === "internal" ? 0 : results.filter((r) => !r.marksheetId && resultGetsMarksheet(r.status, r.withheldAt !== null)).length;
  const failing = tally("fail") + tally("absent") + tally("not_permitted");
  const openSupp = supps.some((e) => e.status !== "published" && e.status !== "cancelled");
  const wrote = results.filter((r) => r.status === "pass" || r.status === "fail");
  const average = wrote.length ? (wrote.reduce((sum, r) => sum + r.pct, 0) / wrote.length).toFixed(1) : null;
  const outcome = [`${tally("pass")} passed`, `${tally("fail")} not passed`, ...(tally("absent") ? [`${tally("absent")} absent`] : []), ...(tally("not_permitted") ? [`${tally("not_permitted")} not permitted`] : [])].join(", ");
  const registering = header.status === "scheduled" && !examStarted(header, today);
  const canRegisterNow = canRegister && registering;
  // While students can register: everybody who may, a student's papers together. Later: only who did.
  const listed = (registering ? candidates : candidates.filter((c) => c.registered)).toSorted(
    (p, q) => (p.rollNo ?? p.admissionNo).localeCompare(q.rollNo ?? q.admissionNo, "en", { numeric: true }) || p.scheduleId - q.scheduleId,
  );

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/exams" }}
        badge="Exams"
        badgeText={header.batchName}
        title={header.name}
        actions={
          <>
            {results.length > 0 ? (
              <PrintMenu
                items={[
                  { label: "Results", href: `/exams/${examId}/print?doc=results` },
                  { label: "Results in Excel", href: `/exams/${examId}/export?doc=results`, excel: true },
                  ...(published && canSee && results.some((r) => r.marksheetId && !r.withheldAt) ? [{ label: "All marksheets", href: `/exams/${examId}/print?doc=marksheets` }] : []),
                ]}
              />
            ) : null}
            {prepares && early && header.marksBy === "teachers" ? <RemindMarks examId={examId} missing={missing} returnTo={path} /> : null}
            {canPublish && early && waiting.length === 0 && results.length > 0 ? (
              <SkyDialogButton label="Publish results" icon={<Send size={15} aria-hidden />} className={`${sky.button} ${sky.primary}`} title="Publish the results?">
                <form action={publishExamAction}>
                  <input type="hidden" name="examId" value={examId} />
                  <input type="hidden" name="returnTo" value={path} />
                  <p>{outcome}. Each student gets a message with their own result.</p>
                  <div className={sky.dialogActions}>
                    <SkyCancel label="Back" />
                    <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Publishing…">
                      Publish
                    </SkySubmit>
                  </div>
                </form>
              </SkyDialogButton>
            ) : null}
            {prepares && published && withoutSheet > 0 ? (
              <form action={issueMarksheetsAction}>
                <input type="hidden" name="examId" value={examId} />
                <input type="hidden" name="returnTo" value={path} />
                <SkySubmit className={`${sky.button} ${sky.ghost}`} pendingLabel="Making…">
                  <FileText size={15} aria-hidden /> Make {count(withoutSheet, "marksheet")}
                </SkySubmit>
              </form>
            ) : null}
            {prepares && published && header.kind === "final" && !openSupp && failing > 0 ? (
              <SkyDialogButton label="Supplementary exam" icon={<Plus size={15} aria-hidden />} className={`${sky.button} ${sky.ghost}`} title="Make a supplementary exam?">
                <form action={createSupplementaryAction}>
                  <input type="hidden" name="parentExamId" value={examId} />
                  <input type="hidden" name="returnTo" value={path} />
                  <p>
                    It has every paper somebody failed or missed. You set the dates next.{" "}
                    {config.supplementaryFeePerPaper > 0 ? `Students pay ${formatRupees(config.supplementaryFeePerPaper)} for each paper they register for.` : ""}
                  </p>
                  <label style={{ display: "block", marginTop: 14 }}>
                    <span className={sky.label}>Name</span>
                    <input name="name" className={sky.input} defaultValue={`${header.name}, supplementary`} maxLength={255} />
                  </label>
                  <div className={sky.dialogActions}>
                    <SkyCancel label="Back" />
                    <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Making…">
                      Make it
                    </SkySubmit>
                  </div>
                </form>
              </SkyDialogButton>
            ) : null}
          </>
        }
        tabs={examTabs(session, header, "results")}
        tabsLabel="Exam"
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      <div className={sky.stack}>
        {early && written.length > 0 ? (
          <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
            <h2 className={x.progress}>
              {written.length - waiting.length} of {count(written.length, "paper")} submitted
            </h2>
            {waiting.length === 0 && prepares && !canPublish ? <p>The Principal can publish the results now.</p> : null}
            {waiting.length > 0 ? (
              <ul className={x.missing}>
                {waiting.map((p) => {
                  const late = missing.find((m) => m.scheduleId === p.scheduleId);
                  return (
                    <li key={p.scheduleId}>
                      <strong>{several ? `${p.courseTitle} (${p.componentLabel})` : p.courseTitle}</strong>
                      <span className={late ? x.look : undefined}>
                        {late
                          ? [p.entered > 0 ? `${p.entered} entered, not submitted` : "No marks yet", ...(header.marksBy === "teachers" && late.teachers.length === 0 ? ["no teacher"] : [])].join(", ")
                          : `Paper on ${formatIndiaDate(p.examDate)}`}
                      </span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </section>
        ) : null}

        {published ? (
          <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
            <dl className={x.facts}>
              {resultDate ? <Fact label="Result date" value={formatIndiaDate(resultDate)} /> : null}
              <Fact label="Published" value={formatIndiaDate(header.publishedOn)} />
              <Fact label="Passed" value={`${tally("pass")} of ${results.length}`} />
              <Fact label="Not passed" value={tally("fail")} />
              {tally("absent") ? <Fact label="Absent" value={tally("absent")} /> : null}
              {tally("not_permitted") ? <Fact label="Not permitted" value={tally("not_permitted")} /> : null}
              {held ? <Fact label="On hold" value={held} /> : null}
              {average ? <Fact label="Average" value={`${average}%`} /> : null}
            </dl>
          </section>
        ) : null}

        {results.length > 0 ? (
          <ResultsTable papers={columns} rows={results} canWithhold={canPublish && published} returnTo={path} passNote={categoryPassNote(categories)} />
        ) : again && open ? null : (
          <SkyEmpty
            icon={<ClipboardList size={22} aria-hidden />}
            title={header.status === "cancelled" ? "This exam is cancelled" : early ? "No students in this exam" : "The results are not published yet"}
          />
        )}

        {supps.length > 0 ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <h2 className={x.typeName}>Supplementary exams</h2>
            <ul className={x.exams}>
              {supps.map((e) => {
                const stage = examStage(e, today);
                return (
                  <li key={e.examId}>
                    <Link href={`/exams/${e.examId}`} className={x.supp}>
                      <strong>{e.name}</strong>
                      <span className={`${sky.pill} ${sky[STAGE_PILL[stage]]}`}>{STAGE_LABEL[stage]}</span>
                      <ChevronRight size={18} aria-hidden />
                    </Link>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}

        {again ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <h2 className={x.typeName}>Registrations</h2>
            {listed.length === 0 ? (
              <p className={x.note}>{candidates.length === 0 ? "Nobody has a paper to write again." : "Nobody registered."}</p>
            ) : (
              <div className={`${sky.tableWrap} ${x.flat}`}>
                <table className={sky.table}>
                  <thead>
                    <tr>
                      <th>Student</th>
                      <th>Paper</th>
                      <th>Last marks</th>
                      <th>Registered</th>
                    </tr>
                  </thead>
                  <tbody>
                    {listed.map((c) => (
                      <tr key={`${c.enrollmentId}-${c.scheduleId}`}>
                        <td className={x.subject}>
                          <strong>{c.name}</strong>
                          <small>{c.rollNo ?? c.admissionNo}</small>
                        </td>
                        <td className={x.subject}>
                          {papers.find((p) => p.scheduleId === c.scheduleId)?.courseTitle ?? c.courseCode}
                          {several ? <small>{c.componentLabel}</small> : null}
                        </td>
                        <td data-label="Last marks">{lastMarks(c.lastMarks, c.lastAbsent, c.lastNotPermitted)}</td>
                        <td data-label="Registered">
                          {c.registered ? (
                            <span className={`${sky.pill} ${sky.pillGreen}`}>Registered</span>
                          ) : c.withheld ? (
                            <span className={`${sky.pill} ${sky.pillAmber}`}>Result on hold</span>
                          ) : canRegisterNow ? (
                            <form action={registerSupplementaryAction}>
                              <input type="hidden" name="scheduleId" value={c.scheduleId} />
                              <input type="hidden" name="enrollmentId" value={c.enrollmentId} />
                              <input type="hidden" name="returnTo" value={path} />
                              <SkySubmit className={`${sky.button} ${sky.ghost} ${sky.small}`} pendingLabel="Registering…">
                                Register
                              </SkySubmit>
                            </form>
                          ) : (
                            "No"
                          )}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>
        ) : null}
      </div>
    </SkyPage>
  );
}

function Fact({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
