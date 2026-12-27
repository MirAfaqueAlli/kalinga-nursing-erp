import { dangerBtn, inputCls, labelCls, primaryBtn, secondaryBtn } from "@/components/clinical/training-ui";
import type { StudentPostingDTO } from "@/lib/clinical";
import type { CaseStudyDTO, StudentAssessmentDTO } from "@/lib/clinical-assessment";
import {
  CASE_STUDY_STATUS_LABELS,
  canResubmitCaseStudy,
  canWithdrawCaseStudy,
  caseStudySubmitError,
  isCaseStudyStatus,
  scorePercent,
  trimNumber,
} from "@/lib/clinical-assessment-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

import {
  resubmitCaseStudyAction,
  submitCaseStudyAction,
  withdrawCaseStudyAction,
} from "@/app/(app)/clinical/assessment-actions";

const STATUS_STYLES: Record<string, string> = {
  submitted: "bg-amber-50 text-amber-800 border-amber-200",
  returned: "bg-sky-50 text-sky-800 border-sky-200",
  marked: "bg-emerald-50 text-emerald-700 border-emerald-200",
  withdrawn: "bg-slate-100 text-slate-500 border-slate-200",
};

export function CaseStudyStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status] ?? STATUS_STYLES.withdrawn}`}
    >
      {isCaseStudyStatus(status) ? CASE_STUDY_STATUS_LABELS[status] : status}
    </span>
  );
}

export function ScoreText({ score, max }: { score: number | null; max: number | null }) {
  if (score == null || max == null) return <span className="text-slate-400">—</span>;
  return (
    <span>
      <span className="font-semibold text-slate-900">
        {trimNumber(score)} / {trimNumber(max)}
      </span>{" "}
      <span className="text-xs text-slate-500">({scorePercent(score, max)}%)</span>
    </span>
  );
}

const ACCEPT = "application/pdf,image/png,image/jpeg,image/webp";

/** A student's clinical evaluations and case studies; students also submit, withdraw and resubmit here. */
export function AssessmentView({
  data,
  postings,
  mode,
}: {
  data: StudentAssessmentDTO;
  postings: StudentPostingDTO[];
  mode: "student" | "staff";
}) {
  if (data.pendingMigration) {
    return (
      <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
        Clinical evaluations and case studies will appear here after the next system update.
      </div>
    );
  }
  const today = todayKolkataIso();
  const typeLabel = (code: string | null) => data.workTypes.find((t) => t.code === code)?.label ?? code ?? "Work";
  const activeTypes = data.workTypes.filter((t) => t.isActive);
  const submittable = postings.filter((p) => caseStudySubmitError(p, today, data.config.submitWindowDays) === null);
  const visible = mode === "student" ? data.caseStudies : data.caseStudies.filter((c) => c.status !== "withdrawn");

  return (
    <div className="space-y-6">
      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Clinical evaluations</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Ward</th>
                <th className="px-4 py-3">Score</th>
                <th className="px-4 py-3">Evaluated</th>
                <th className="px-4 py-3">Comments</th>
              </tr>
            </thead>
            <tbody>
              {data.evaluations.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-slate-400">
                    No evaluations recorded yet.
                  </td>
                </tr>
              ) : (
                data.evaluations.map((e) => (
                  <tr key={e.evalId} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{e.areaName}</div>
                      <div className="text-xs text-slate-500">
                        {e.hospitalName} · {formatIndiaDate(e.postingStart)} – {formatIndiaDate(e.postingEnd)}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <ScoreText score={e.score} max={e.maxScore} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {formatIndiaDate(e.evalDate)}
                      {e.evaluatorName ? <div>{e.evaluatorName}</div> : null}
                    </td>
                    <td className="px-4 py-3 text-xs whitespace-pre-line text-slate-700">{e.comments ?? "—"}</td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-semibold text-slate-900">Case studies &amp; care plans</h2>

        {mode === "student" ? (
          submittable.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
              You can submit work for a posting from its first day until {data.config.submitWindowDays} days after it
              ends.
            </p>
          ) : (
            <details className="rounded-xl border border-slate-200 bg-white p-4">
              <summary className="cursor-pointer text-sm font-semibold text-slate-900">Submit work</summary>
              <form action={submitCaseStudyAction} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <div>
                  <label htmlFor="cs-posting" className={labelCls}>
                    Posting
                  </label>
                  <select id="cs-posting" name="postingId" required className={inputCls}>
                    {submittable.map((p) => (
                      <option key={p.postingId} value={p.postingId}>
                        {p.areaName}, {p.hospitalName} ({formatIndiaDate(p.startDate)} – {formatIndiaDate(p.endDate)})
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label htmlFor="cs-type" className={labelCls}>
                    Kind of work
                  </label>
                  <select id="cs-type" name="workType" required defaultValue="" className={inputCls}>
                    <option value="" disabled>
                      Choose…
                    </option>
                    {activeTypes.map((t) => (
                      <option key={t.code} value={t.code}>
                        {t.label}
                        {t.requiresFile ? "" : " (file optional)"}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label htmlFor="cs-title" className={labelCls}>
                    Title
                  </label>
                  <input
                    id="cs-title"
                    name="title"
                    required
                    minLength={3}
                    maxLength={255}
                    placeholder="e.g. Care plan for a patient with pre-eclampsia (Bed 7)"
                    className={inputCls}
                  />
                </div>
                <div>
                  <label htmlFor="cs-file" className={labelCls}>
                    File (PDF or image, up to 5 MB)
                  </label>
                  <input id="cs-file" name="file" type="file" accept={ACCEPT} className={inputCls} />
                </div>
                <div>
                  <label htmlFor="cs-note" className={labelCls}>
                    Note to your instructor (optional)
                  </label>
                  <input id="cs-note" name="note" maxLength={1000} className={inputCls} />
                </div>
                <p className="text-xs text-slate-500 sm:col-span-2">
                  Do not include the patient&apos;s name, phone or ID number. Use the bed number or initials.
                </p>
                <div className="sm:col-span-2">
                  <button type="submit" className={primaryBtn}>
                    Submit
                  </button>
                </div>
              </form>
            </details>
          )
        ) : null}

        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Work</th>
                <th className="px-4 py-3">Ward</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Marks</th>
                <th className="px-4 py-3">Feedback</th>
                {mode === "student" ? <th className="px-4 py-3 text-right" /> : null}
              </tr>
            </thead>
            <tbody>
              {visible.length === 0 ? (
                <tr>
                  <td colSpan={mode === "student" ? 6 : 5} className="px-4 py-8 text-center text-slate-400">
                    No work submitted yet.
                  </td>
                </tr>
              ) : (
                visible.map((c) => (
                  <CaseStudyRow key={c.caseId} c={c} typeLabel={typeLabel(c.workType)} mode={mode} />
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function CaseStudyRow({ c, typeLabel, mode }: { c: CaseStudyDTO; typeLabel: string; mode: "student" | "staff" }) {
  return (
    <tr className="border-b border-slate-100 align-top last:border-0">
      <td className="px-4 py-3">
        <div className="font-medium text-slate-900">{c.title}</div>
        <div className="text-xs text-slate-500">
          {typeLabel} · submitted {formatIndiaDate(c.submittedOn)}
          {c.fileUrl ? (
            <>
              {" · "}
              <a href={c.fileUrl} target="_blank" rel="noreferrer" className="underline">
                Open file
              </a>
            </>
          ) : null}
        </div>
        {c.studentNote ? <div className="mt-1 text-xs text-slate-600">“{c.studentNote}”</div> : null}
      </td>
      <td className="px-4 py-3 text-xs text-slate-600">
        {c.areaName}
        <div>{c.hospitalName}</div>
      </td>
      <td className="px-4 py-3">
        <CaseStudyStatusBadge status={c.status} />
      </td>
      <td className="px-4 py-3">
        {c.status === "marked" ? <ScoreText score={c.marks} max={c.maxMarks} /> : <span className="text-slate-400">—</span>}
      </td>
      <td className="px-4 py-3 text-xs text-slate-700">
        {c.feedback ? <div className="whitespace-pre-line">{c.feedback}</div> : "—"}
        {c.evaluatorName && c.status !== "submitted" ? <div className="mt-1 text-slate-500">{c.evaluatorName}</div> : null}
      </td>
      {mode === "student" ? (
        <td className="px-4 py-3 text-right">
          <div className="flex flex-col items-end gap-2">
            {canResubmitCaseStudy(c.status) ? (
              <details className="text-left">
                <summary className="cursor-pointer text-xs font-semibold text-sky-800">Resubmit</summary>
                <form action={resubmitCaseStudyAction} className="mt-2 w-60 space-y-2">
                  <input type="hidden" name="caseId" value={c.caseId} />
                  <input
                    name="file"
                    type="file"
                    accept={ACCEPT}
                    aria-label={`Revised file for ${c.title}`}
                    className="w-full text-xs"
                  />
                  <input
                    name="note"
                    maxLength={1000}
                    placeholder="What you changed (optional)"
                    aria-label={`Note for ${c.title}`}
                    className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs"
                  />
                  <button type="submit" className={secondaryBtn}>
                    Send revised version
                  </button>
                </form>
              </details>
            ) : null}
            {canWithdrawCaseStudy(c.status) ? (
              <form action={withdrawCaseStudyAction}>
                <input type="hidden" name="caseId" value={c.caseId} />
                <button type="submit" className={dangerBtn}>
                  Withdraw
                </button>
              </form>
            ) : null}
          </div>
        </td>
      ) : null}
    </tr>
  );
}
