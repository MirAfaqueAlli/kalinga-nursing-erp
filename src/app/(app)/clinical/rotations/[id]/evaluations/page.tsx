import { notFound } from "next/navigation";

import { ScoreText } from "@/components/clinical/assessment-view";
import { primaryBtn } from "@/components/clinical/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getRotation, getStaffIdForUser } from "@/lib/clinical";
import { ASSESSMENT_DEPARTMENT, batchDeptId, coversDepartment } from "@/lib/department-scope";
import { getAssessmentConfig, getEvaluationSheet } from "@/lib/clinical-assessment";
import { trimNumber } from "@/lib/clinical-assessment-rules";
import { canActOnRotation } from "@/lib/clinical-training-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

import { saveEvaluationsAction } from "../../../assessment-actions";

export const dynamic = "force-dynamic";

const cell = "rounded-lg border border-slate-300 px-2 py-1.5 text-sm";

export default async function EvaluationSheetPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([
    "clinical.assessment.record",
    "clinical.assessment.manage",
    ASSESSMENT_DEPARTMENT,
  ]);
  const { id } = await params;
  const sp = await searchParams;
  const rotationId = Number(id);
  if (!Number.isInteger(rotationId) || rotationId <= 0) notFound();
  const rotation = await getRotation(rotationId);
  if (!rotation) notFound();
  const staffId = await getStaffIdForUser(session.userId);
  const allowed = canActOnRotation({
    hasAny: await coversDepartment(
      session,
      { any: "clinical.assessment.manage", own: ASSESSMENT_DEPARTMENT },
      await batchDeptId(rotation.batchId),
    ),
    hasOwn: hasPermission(session, "clinical.assessment.record"),
    staffId,
    supervisorStaffId: rotation.supervisorStaffId,
  });
  // Same answer as a missing rotation, so supervisors cannot probe other rotations.
  if (!allowed) notFound();

  const [sheet, config] = await Promise.all([getEvaluationSheet(rotationId), getAssessmentConfig()]);
  const today = todayKolkataIso();
  const defaultDate = today > rotation.endDate ? rotation.endDate : today;
  const editable = sheet.rows.filter((r) => r.postingStatus === "active" && (r.postingStart ?? "") <= today);
  const recorded = sheet.rows.filter((r) => r.score != null).length;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <PageHeader
        title="Clinical Evaluations"
        description={`${rotation.areaName}, ${rotation.hospitalName} · ${rotation.batchName} · ${formatIndiaDate(rotation.startDate)} – ${formatIndiaDate(rotation.endDate)}`}
        backHref={`/clinical/rotations/${rotationId}`}
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      {sheet.pendingMigration ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Evaluations need database migration 47 (C16b). Ask the administrator to apply it.
        </div>
      ) : sheet.rows.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          No students are posted to this rotation.
        </div>
      ) : (
        <form action={saveEvaluationsAction} className="space-y-3">
          <input type="hidden" name="rotationId" value={rotationId} />
          <p className="text-xs text-slate-600">
            {recorded} of {sheet.rows.length} evaluated. Leave the score blank to skip a student. Signed-off postings are
            locked; reopen the posting to change its evaluation.
          </p>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Score</th>
                  <th className="px-4 py-3">Out of</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Comments</th>
                </tr>
              </thead>
              <tbody>
                {sheet.rows.map((r) => {
                  const canEdit = editable.includes(r);
                  return (
                    <tr key={r.postingId} className="border-b border-slate-100 align-top last:border-0">
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{r.name}</div>
                        <div className="text-xs text-slate-500">
                          {r.rollNo ? `Roll ${r.rollNo} · ` : ""}
                          {r.admissionNo}
                          {r.postingStatus === "completed" ? " · signed off" : ""}
                          {r.evaluatorName ? ` · by ${r.evaluatorName}` : ""}
                        </div>
                      </td>
                      {canEdit ? (
                        <>
                          <td className="px-4 py-3">
                            <input type="hidden" name="postingId" value={r.postingId} />
                            <input
                              name={`score_${r.postingId}`}
                              type="number"
                              min="0"
                              step="0.01"
                              defaultValue={r.score ?? ""}
                              aria-label={`Score for ${r.name}`}
                              className={`${cell} w-24`}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <input
                              name={`max_${r.postingId}`}
                              type="number"
                              min="1"
                              max="1000"
                              step="0.01"
                              defaultValue={trimNumber(r.maxScore ?? config.evaluationMaxScore)}
                              aria-label={`Maximum score for ${r.name}`}
                              className={`${cell} w-24`}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <input
                              name={`date_${r.postingId}`}
                              type="date"
                              min={rotation.startDate}
                              max={today}
                              defaultValue={r.evalDate ?? defaultDate}
                              aria-label={`Evaluation date for ${r.name}`}
                              className={cell}
                            />
                          </td>
                          <td className="px-4 py-3">
                            <textarea
                              name={`comments_${r.postingId}`}
                              maxLength={2000}
                              rows={2}
                              defaultValue={r.comments ?? ""}
                              aria-label={`Comments for ${r.name}`}
                              className={`${cell} w-full`}
                            />
                          </td>
                        </>
                      ) : (
                        <>
                          <td className="px-4 py-3" colSpan={2}>
                            <ScoreText score={r.score} max={r.maxScore} />
                          </td>
                          <td className="px-4 py-3 text-xs text-slate-600">{formatIndiaDate(r.evalDate)}</td>
                          <td className="px-4 py-3 text-xs whitespace-pre-line text-slate-700">
                            {r.comments ?? (r.postingStatus === "active" ? "Posting has not started" : "—")}
                          </td>
                        </>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {editable.length ? (
            <button type="submit" className={primaryBtn}>
              Save evaluations
            </button>
          ) : null}
        </form>
      )}
    </div>
  );
}
