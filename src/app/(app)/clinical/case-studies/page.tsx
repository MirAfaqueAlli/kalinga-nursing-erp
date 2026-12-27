import Link from "next/link";

import { CaseStudyStatusBadge, ScoreText } from "@/components/clinical/assessment-view";
import { dangerBtn, secondaryBtn } from "@/components/clinical/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getStaffIdForUser } from "@/lib/clinical";
import { ASSESSMENT_DEPARTMENT, getDepartmentScope } from "@/lib/department-scope";
import { getWorkTypes, listCaseStudyQueue, type CaseStudyQueueItemDTO } from "@/lib/clinical-assessment";
import { trimNumber } from "@/lib/clinical-assessment-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

import { reviewCaseStudyAction } from "../assessment-actions";

export const dynamic = "force-dynamic";

const TABS = [
  { value: "submitted", label: "Awaiting marks" },
  { value: "returned", label: "Returned for rework" },
  { value: "marked", label: "Marked" },
] as const;

const small = "rounded-lg border border-slate-300 px-2 py-1 text-xs";

export default async function CaseStudiesPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([
    "clinical.assessment.record",
    "clinical.assessment.manage",
    ASSESSMENT_DEPARTMENT,
  ]);
  const sp = await searchParams;
  const status = TABS.find((t) => t.value === sp.status)?.value ?? "submitted";
  const scope = await getDepartmentScope(session, { any: "clinical.assessment.manage", own: ASSESSMENT_DEPARTMENT });
  const canAll = scope.all;
  const deptIds = [...scope.deptIds];
  const staffId = hasPermission(session, "clinical.assessment.record") ? await getStaffIdForUser(session.userId) : null;
  const [queue, types] = await Promise.all([
    canAll || staffId || deptIds.length > 0
      ? listCaseStudyQueue({ supervisorStaffId: canAll ? null : staffId, deptIds, status })
      : Promise.resolve({ items: [] as CaseStudyQueueItemDTO[], pendingMigration: false }),
    getWorkTypes(true),
  ]);
  const typeLabel = (code: string | null) => types.find((t) => t.code === code)?.label ?? code ?? "Work";
  const path = `/clinical/case-studies${status === "submitted" ? "" : `?status=${status}`}`;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Case Studies & Care Plans"
        description={
          canAll
            ? "Clinical work students submitted on any rotation."
            : deptIds.length > 0
              ? "Clinical work submitted by students of departments you head, and on rotations you supervise."
              : "Clinical work submitted by students on rotations you supervise."
        }
        backHref="/clinical"
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <nav className="mb-4 flex flex-wrap gap-2" aria-label="Work status">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={t.value === "submitted" ? "/clinical/case-studies" : `/clinical/case-studies?status=${t.value}`}
            aria-current={t.value === status ? "page" : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
              t.value === status ? "bg-slate-900 text-white" : "border border-slate-300 bg-white text-slate-700"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {queue.pendingMigration ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Case studies need database migration 47 (C16b). Ask the administrator to apply it.
        </div>
      ) : !canAll && !staffId && deptIds.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Your login is not linked to a staff record, so no rotations can be assigned to you.
        </div>
      ) : queue.items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          {status === "submitted" ? "Nothing is waiting to be marked." : "Nothing here yet."}
        </div>
      ) : (
        <ul className="space-y-3">
          {queue.items.map((c) => (
            <li key={c.caseId} className="rounded-xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-semibold text-slate-900">{c.title}</div>
                  <div className="text-xs text-slate-500">
                    {typeLabel(c.workType)} · submitted {formatIndiaDate(c.submittedOn)}
                    {c.fileUrl ? (
                      <>
                        {" · "}
                        <a href={c.fileUrl} target="_blank" rel="noreferrer" className="font-medium text-teal-700 underline">
                          Open file
                        </a>
                      </>
                    ) : (
                      " · no file"
                    )}
                  </div>
                  <div className="mt-1 text-sm text-slate-700">
                    <Link href={`/clinical/logbook/${c.studentId}`} className="font-medium underline">
                      {c.studentName}
                    </Link>{" "}
                    <span className="text-xs text-slate-500">
                      {c.rollNo ? `Roll ${c.rollNo} · ` : ""}
                      {c.admissionNo} · {c.areaName}, {c.hospitalName} ({formatIndiaDate(c.postingStart)} –{" "}
                      {formatIndiaDate(c.postingEnd)})
                    </span>
                  </div>
                  {c.studentNote ? <p className="mt-1 text-xs text-slate-600">Student&apos;s note: “{c.studentNote}”</p> : null}
                  {c.feedback && c.status !== "submitted" ? (
                    <p className="mt-1 text-xs text-slate-600">Feedback: “{c.feedback}”</p>
                  ) : null}
                </div>
                <div className="text-right">
                  <CaseStudyStatusBadge status={c.status} />
                  {c.status === "marked" ? (
                    <div className="mt-1 text-sm">
                      <ScoreText score={c.marks} max={c.maxMarks} />
                    </div>
                  ) : null}
                  {c.postingStatus === "completed" ? (
                    <div className="mt-1 text-xs text-slate-500">Posting signed off · locked</div>
                  ) : null}
                </div>
              </div>

              {c.postingStatus !== "completed" && (c.status === "submitted" || c.status === "marked") ? (
                <div className="mt-3 flex flex-wrap items-start gap-4 border-t border-slate-100 pt-3">
                  <form action={reviewCaseStudyAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="caseId" value={c.caseId} />
                    <input type="hidden" name="decision" value="mark" />
                    <input type="hidden" name="returnTo" value={path} />
                    <label className="text-xs text-slate-600">
                      Marks
                      <input
                        name="marks"
                        type="number"
                        min="0"
                        step="0.01"
                        required
                        defaultValue={c.marks ?? ""}
                        className={`${small} ml-1 w-20`}
                      />
                    </label>
                    <label className="text-xs text-slate-600">
                      out of
                      <input
                        name="maxMarks"
                        type="number"
                        min="1"
                        max="999"
                        step="0.01"
                        required
                        defaultValue={c.maxMarks != null ? trimNumber(c.maxMarks) : ""}
                        className={`${small} ml-1 w-20`}
                      />
                    </label>
                    <input
                      name="feedback"
                      maxLength={1000}
                      defaultValue={c.status === "marked" ? (c.feedback ?? "") : ""}
                      placeholder="Feedback (optional)"
                      aria-label={`Feedback for ${c.title}`}
                      className={`${small} w-64`}
                    />
                    <button type="submit" className={secondaryBtn}>
                      {c.status === "marked" ? "Revise marks" : "Save marks"}
                    </button>
                  </form>
                  {c.status === "submitted" ? (
                    <details>
                      <summary className="cursor-pointer text-xs font-semibold text-slate-600">Return for rework</summary>
                      <form action={reviewCaseStudyAction} className="mt-2 flex gap-2">
                        <input type="hidden" name="caseId" value={c.caseId} />
                        <input type="hidden" name="decision" value="return" />
                        <input type="hidden" name="returnTo" value={path} />
                        <input
                          name="feedback"
                          required
                          minLength={5}
                          maxLength={1000}
                          placeholder="What should the student rework?"
                          aria-label={`Rework note for ${c.title}`}
                          className={`${small} w-72`}
                        />
                        <button type="submit" className={dangerBtn}>
                          Return
                        </button>
                      </form>
                    </details>
                  ) : null}
                </div>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
