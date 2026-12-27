import { FileText } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import x from "@/components/exams/exams.module.css";
import { OutcomePill } from "@/components/exams/outcome";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import { requirePermission } from "@/lib/auth";
import { markText } from "@/lib/exam-marks-rules";
import { getStudentExamOverview, type ReevaluationTypeOption, type StudentExamPaperLine } from "@/lib/exams";
import { formatIndiaDate } from "@/lib/leave-rules";
import { formatRupees } from "@/lib/library-rules";

import { requestReevaluationAction } from "../../actions";

export const dynamic = "force-dynamic";

const num = (n: number) => String(Number(n.toFixed(2)));
const REQUEST: Record<string, [string, string]> = {
  pending: ["Being checked", "pillAmber"],
  changed: ["Marks changed", "pillGreen"],
  unchanged: ["Marks stay", "pillGrey"],
  rejected: ["Rejected", "pillGrey"],
};

/** A student's own result of one exam. */
export default async function MyResultPage({ params, searchParams }: { params: Promise<{ examId: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const session = await requirePermission("student.self.view");
  const [{ examId }, sp, overview] = await Promise.all([params, searchParams, getStudentExamOverview(session.userId)]);
  const r = overview?.results.find((e) => e.header.examId === Number(examId));
  if (!overview || !r) notFound();
  const held = r.status === "withheld";
  const kept = r.status === "not_permitted";
  const several = new Set(r.papers.map((p) => p.examTypeId)).size > 1;
  const canAsk = r.reevaluation.open && overview.reevaluationTypes.length > 0;
  const requests = canAsk || r.papers.some((p) => p.request);
  const path = `/exams/my/${r.header.examId}`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/exams/my?show=results" }}
        badge="Result"
        title={r.header.name}
        actions={
          r.marksheetId ? (
            <Link href={`/exams/marksheet/${r.marksheetId}`} prefetch={false} className={`${sky.button} ${sky.ghost}`}>
              <FileText size={15} aria-hidden /> Marksheet
            </Link>
          ) : null
        }
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      <div className={sky.stack}>
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          {held ? (
            <p className={x.plain}>Your result is on hold. Ask the exam office.</p>
          ) : kept ? (
            <p className={x.plain}>You could not write this exam because your hall ticket was held back.</p>
          ) : (
            <dl className={x.facts}>
              {r.examRoll ? (
                <div>
                  <dt>Exam roll no.</dt>
                  <dd>{r.examRoll}</dd>
                </div>
              ) : null}
              <div>
                <dt>Result</dt>
                <dd>
                  <OutcomePill outcome={r.status} />
                </dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd>
                  {num(r.total)} of {num(r.max)}
                </dd>
              </div>
              <div>
                <dt>Percentage</dt>
                <dd>{num(r.pct)}%</dd>
              </div>
              {r.grade ? (
                <div>
                  <dt>Grade</dt>
                  <dd>{r.grade}</dd>
                </div>
              ) : null}
              {r.header.publishedOn ? (
                <div>
                  <dt>Published</dt>
                  <dd>{formatIndiaDate(r.header.publishedOn)}</dd>
                </div>
              ) : null}
            </dl>
          )}
        </section>
        {r.papers.length > 0 && !kept ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={sky.tableWrap}>
              <table className={sky.table}>
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th className={sky.num}>Marks</th>
                    <th className={sky.num}>Pass marks</th>
                    <th>Result</th>
                    {requests ? <th>Check again</th> : null}
                  </tr>
                </thead>
                <tbody>
                  {r.papers.map((p) => {
                    const waiting = p.request?.status === "pending";
                    return (
                      <tr key={p.scheduleId}>
                        <td className={x.subject}>
                          <strong>{p.courseTitle}</strong>
                          <small>{several ? `${p.courseCode} · ${p.componentLabel}` : p.courseCode}</small>
                        </td>
                        <td className={sky.num} data-label="Marks">
                          {p.absent ? "Absent" : `${markText(p) || "–"} of ${p.maxMarks}`}
                        </td>
                        <td className={sky.num} data-label="Pass marks">
                          {p.passMarks}
                        </td>
                        <td data-label="Result">
                          <OutcomePill outcome={p.outcome} />
                        </td>
                        {requests ? (
                          <td>
                            <div className={x.asked}>
                              {p.request ? (
                                <span>
                                  <span className={`${sky.pill} ${sky[REQUEST[p.request.status]?.[1] ?? "pillGrey"]}`}>{REQUEST[p.request.status]?.[0] ?? p.request.status}</span>
                                  <small>{p.request.typeLabel}</small>
                                </span>
                              ) : null}
                              {canAsk && p.markId && !p.absent && !waiting ? <Ask p={p} types={overview.reevaluationTypes} path={path} /> : null}
                            </div>
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            {canAsk && r.reevaluation.closesOn ? <p className={x.note}>You can ask for marks to be checked again until {formatIndiaDate(r.reevaluation.closesOn)}.</p> : null}
          </section>
        ) : null}
      </div>
    </SkyPage>
  );
}

function Ask({ p, types, path }: { p: StudentExamPaperLine; types: ReevaluationTypeOption[]; path: string }) {
  return (
    <SkyDialogButton label="Ask to check" className={`${sky.button} ${sky.ghost} ${sky.small}`} title={`${p.courseTitle}: check the marks again`}>
      <form action={requestReevaluationAction}>
        <input type="hidden" name="markId" value={p.markId ?? ""} />
        <input type="hidden" name="returnTo" value={path} />
        <ul className={x.pickPapers}>
          {types.map((t, i) => (
            <li key={t.valueId}>
              <label>
                <input type="radio" name="typeId" value={t.valueId} defaultChecked={i === 0} required />
                <span>
                  <strong>{t.label}</strong>
                  <small>{t.fee ? `${formatRupees(t.fee)}, added to your fees` : "No fee"}</small>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <label className={x.field}>
          <span className={sky.label}>
            Reason <span className={sky.optional}>(optional)</span>
          </span>
          <input name="reason" className={sky.input} maxLength={255} />
        </label>
        <div className={sky.dialogActions}>
          <SkyCancel />
          <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Sending…">
            Send request
          </SkySubmit>
        </div>
      </form>
    </SkyDialogButton>
  );
}
