import { FileSpreadsheet, MessageSquareText } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import { FormHead, Meter, percent, QuestionResults, Stars, targetWord, tooFew, whenText } from "@/components/feedback/feedback-parts";
import f from "@/components/feedback/feedback.module.css";
import r from "@/components/fees/receipt.module.css";
import { PaperTable, ReportPaper } from "@/components/fees/report-paper";
import { SkyBand, SkyBanner, SkyEmpty, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { requirePermission } from "@/lib/auth";
import { getCollege } from "@/lib/day-close";
import { formHref, getFormHeader, getFormProgress, getFormResults } from "@/lib/feedback";
import { isFinished, overallAverage, stars } from "@/lib/feedback-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** The results of a closed form: one row per teacher or subject, and the details of one. */
export default async function FormResultsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ of?: string; notice?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requirePermission("feedback.result.view"), params, searchParams]);
  const form = /^\d{1,9}$/.test(id) ? await getFormHeader(Number(id)) : null;
  if (!form) notFound();
  if (form.phase === "draft") redirect(formHref(form.formId));
  const finished = isFinished(form.phase);
  const [{ counts }, results, college] = await Promise.all([getFormProgress(form), getFormResults(form), getCollege()]);
  const { blocks, minResponses } = results;
  const whole = form.formType === "general";
  const chosen = whole ? blocks[0] : blocks.find((b) => b.key === sp.of);
  const average = overallAverage(blocks);
  const word = targetWord(form);
  const second = form.formType === "course" ? "Batch" : "Subjects";
  const path = formHref(form.formId, "results");
  const any = blocks.some((b) => b.answered > 0);

  return (
    <div>
      <div className={r.screen}>
        <SkyPage>
          <FormHead
            form={form}
            user={user}
            active="results"
            answered={counts.answered}
            extra={
              finished && any ? (
                <>
                  {/* A file, not a page: a plain link. */}
                  <a href={`${path}/export`} className={`${sky.button} ${sky.ghost}`}>
                    <FileSpreadsheet size={16} aria-hidden />
                    Excel
                  </a>
                  <PrintButton doc="report" primary />
                </>
              ) : null
            }
          />
          <SkyBanner tone="ok" message={sp.notice} />
          {!finished ? (
            <section className={`${sky.card} ${sky.rise}`}>
              <SkyEmpty icon={<MessageSquareText size={26} />} title="Results open when the form closes" text={form.closesOn ? `The last day to answer is ${formatIndiaDate(form.closesOn)}.` : undefined} />
            </section>
          ) : !any ? (
            <section className={`${sky.card} ${sky.rise}`}>
              <SkyEmpty icon={<MessageSquareText size={26} />} title="Nobody answered this form" />
            </section>
          ) : (
            <>
              <div className={`${a.bandWrap} ${sky.rise}`}>
                <SkyBand
                  label="Results"
                  items={[
                    { label: "Average stars", value: average === null ? "–" : `${stars(average)} of 5` },
                    { label: "Answered", value: `${percent(counts.answered, counts.asked)}%` },
                    { label: "Students finished", value: `${counts.finished} of ${counts.students}` },
                  ]}
                />
              </div>
              <div className={f.stack}>
                {whole ? null : (
                  <section className={`${sky.card} ${sky.rise}`}>
                    <div className={sky.tableWrap}>
                      <table className={sky.table}>
                        <thead>
                          <tr>
                            <th scope="col">{word}</th>
                            <th scope="col">{second}</th>
                            <th scope="col">Answered</th>
                            <th scope="col">Average stars</th>
                          </tr>
                        </thead>
                        <tbody>
                          {blocks.map((b) => (
                            <tr key={b.key} className={b.key === chosen?.key ? f.chosen : undefined}>
                              <td>
                                {b.shown ? (
                                  <Link href={`${path}?of=${b.key}#details`} className={sky.link} aria-current={b.key === chosen?.key ? "true" : undefined}>
                                    <b>{b.label}</b>
                                  </Link>
                                ) : (
                                  <b>{b.label}</b>
                                )}
                              </td>
                              <td data-label={second}>{b.detail ?? "–"}</td>
                              <td data-label="Answered">
                                <Meter value={percent(b.answered, b.asked)} label={`${b.answered} of ${b.asked}`} wide />
                              </td>
                              <td data-label="Average stars">{b.shown ? <Stars average={b.average} /> : <span className={f.muted}>Too few answers</span>}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </section>
                )}
                {chosen ? (
                  <section id="details" className={`${sky.card} ${sky.rise}`}>
                    <div className={st.head}>
                      <h2>{whole ? "Question by question" : chosen.label}</h2>
                      {whole ? null : (
                        <Link href={path} scroll={false} className={sky.link}>
                          Close
                        </Link>
                      )}
                    </div>
                    {chosen.shown ? <QuestionResults questions={chosen.questions} /> : <p className={f.none}>{tooFew(chosen, minResponses)}</p>}
                  </section>
                ) : blocks.some((b) => !b.shown) ? (
                  <p className={f.muted}>Stars show from {minResponses} answers, so nobody can be recognised.</p>
                ) : null}
              </div>
            </>
          )}
        </SkyPage>
      </div>
      {finished && any ? (
        <ReportPaper title={`Feedback: ${form.title}`} period={`${form.ayLabel}, ${whenText(form)}`} only={form.batchName} today={todayKolkataIso()} institution={college} signs={["Signature of the Principal"]}>
          {whole ? null : (
            <PaperTable
              title={`${word}s`}
              head={[word, "Asked", "Answered", "Average stars"]}
              rows={blocks.map((b) => ({ key: b.key, cells: [b.detail ? `${b.label} (${b.detail})` : b.label, b.asked, b.answered, b.shown ? stars(b.average) : "Too few"] }))}
              foot={null}
            />
          )}
          {chosen?.shown ? (
            <PaperTable
              title={whole ? "Question by question" : chosen.label}
              head={["Question", "Answers", "Average stars"]}
              rows={chosen.questions.filter((q) => q.rating).map((q) => ({ key: String(q.questionId), cells: [q.questionText, q.rating!.count, stars(q.rating!.average)] }))}
              foot={null}
            />
          ) : null}
          {chosen?.questions
            .filter((q) => q.comments.length > 0)
            .map((q) => (
              <section key={q.questionId} className={r.report}>
                <h3>{q.questionText}</h3>
                <ul className={f.paperComments}>
                  {q.comments.map((c, i) => (
                    <li key={i}>
                      {c.text}
                      {c.name ? ` (${c.name})` : ""}
                    </li>
                  ))}
                </ul>
              </section>
            ))}
        </ReportPaper>
      ) : null}
    </div>
  );
}
