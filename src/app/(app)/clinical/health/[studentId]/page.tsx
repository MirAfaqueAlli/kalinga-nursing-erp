import { notFound } from "next/navigation";

import { ClearanceSummary } from "@/components/clinical/health-clearance-view";
import { inputCls, labelCls, primaryBtn, secondaryBtn } from "@/components/clinical/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getStudentClearance } from "@/lib/clinical-health";
import { HEALTH_OUTCOME_LABELS, HEALTH_OUTCOME_SHORT, HEALTH_OUTCOMES, isHealthOutcome } from "@/lib/clinical-health-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

import { recordClearanceAction, setClearanceActiveAction } from "../../health-actions";

export const dynamic = "force-dynamic";

export default async function StudentClearancePage({
  params,
  searchParams,
}: {
  params: Promise<{ studentId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission(["clinical.health.view", "clinical.health.record"]);
  const { studentId: raw } = await params;
  const sp = await searchParams;
  const studentId = Number(raw);
  if (!Number.isInteger(studentId) || studentId <= 0) notFound();
  const data = await getStudentClearance(studentId);
  if (!data) notFound();
  const canRecord = hasPermission(session, "clinical.health.record") && !data.pendingMigration;
  const path = `/clinical/health/${studentId}`;
  const s = data.student;

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <div>
        <PageHeader
          title={s.name}
          description={`Health & vaccination clearance · ${s.admissionNo}${s.programmeName ? ` · ${s.programmeName}` : ""}${s.batchName ? ` · ${s.batchName}` : ""}`}
          backHref="/clinical/health"
        />
        <ErrorBanner message={sp.error} />
        <SuccessBanner message={sp.notice} />
      </div>

      {data.requirements.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
          No checkup type is marked as required for clinical clearance (Masters → Health Checkup Types).
        </div>
      ) : (
        <ClearanceSummary data={{ ...data, mode: data.mode === "off" ? "warn" : data.mode }} mode="staff" />
      )}

      {canRecord && data.requirements.length ? (
        <section className="rounded-xl border border-slate-200 bg-white p-4">
          <h2 className="mb-3 text-sm font-semibold text-slate-900">Record a dose, checkup or certificate</h2>
          <form action={recordClearanceAction} className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input type="hidden" name="studentId" value={studentId} />
            <input type="hidden" name="returnTo" value={path} />
            <div>
              <label htmlFor="checkupTypeId" className={labelCls}>
                What
              </label>
              <select id="checkupTypeId" name="checkupTypeId" required className={inputCls}>
                {data.requirements.map((r) => (
                  <option key={r.valueId} value={r.valueId}>
                    {r.label}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="checkupDate" className={labelCls}>
                Date given / examined
              </label>
              <input id="checkupDate" name="checkupDate" type="date" required max={todayKolkataIso()} className={inputCls} />
            </div>
            <div>
              <label htmlFor="outcome" className={labelCls}>
                Outcome
              </label>
              <select id="outcome" name="outcome" defaultValue="satisfactory" className={inputCls}>
                {HEALTH_OUTCOMES.map((o) => (
                  <option key={o} value={o}>
                    {HEALTH_OUTCOME_LABELS[o]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label htmlFor="validUntil" className={labelCls}>
                Valid until (if the certificate says)
              </label>
              <input id="validUntil" name="validUntil" type="date" className={inputCls} />
            </div>
            <div>
              <label htmlFor="result" className={labelCls}>
                Details (dose no., vaccine batch, doctor)
              </label>
              <input id="result" name="result" maxLength={255} className={inputCls} />
            </div>
            <div>
              <label htmlFor="file" className={labelCls}>
                Certificate (PDF or image)
              </label>
              <input id="file" name="file" type="file" accept="application/pdf,image/*" className="block w-full text-sm" />
            </div>
            <div className="sm:col-span-3">
              <label htmlFor="remarks" className={labelCls}>
                Remarks
              </label>
              <input id="remarks" name="remarks" maxLength={1000} className={inputCls} />
            </div>
            <div className="sm:col-span-3">
              <button type="submit" className={primaryBtn}>
                Save record
              </button>
            </div>
          </form>
          <p className="mt-2 text-xs text-slate-500">
            Record each dose separately. Only records marked satisfactory count; the latest record of a type decides
            (a later “not satisfactory” fitness report undoes an earlier fit one).
          </p>
        </section>
      ) : null}

      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Records</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full text-sm">
            <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
              <tr>
                <th className="px-4 py-3">Type</th>
                <th className="px-3 py-3">Date</th>
                <th className="px-3 py-3">Outcome</th>
                <th className="px-3 py-3">Valid until</th>
                <th className="px-3 py-3">Details</th>
                <th className="px-3 py-3">Recorded by</th>
                <th className="px-3 py-3 text-right">{canRecord ? "Action" : ""}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {data.records.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-6 text-center text-slate-400">
                    {data.pendingMigration ? "Records will appear here after the next system update." : "Nothing recorded yet."}
                  </td>
                </tr>
              ) : (
                [...data.records].reverse().map((r) => (
                  <tr key={r.healthId} className={r.isActive ? "" : "bg-slate-50 text-slate-400"}>
                    <td className="px-4 py-3">
                      {r.checkupTypeLabel}
                      {r.isActive ? null : <div className="text-xs">Entered in error · not counted</div>}
                    </td>
                    <td className="px-3 py-3">{r.checkupDate ? formatIndiaDate(r.checkupDate) : "—"}</td>
                    <td className="px-3 py-3">{isHealthOutcome(r.outcome) ? HEALTH_OUTCOME_SHORT[r.outcome] : r.outcome}</td>
                    <td className="px-3 py-3">{r.validUntil ? formatIndiaDate(r.validUntil) : "—"}</td>
                    <td className="px-3 py-3 text-xs">
                      {[r.result, r.remarks].filter(Boolean).join(" · ") || "—"}
                      {r.fileUrl ? (
                        <>
                          {" · "}
                          <a href={r.fileUrl} target="_blank" rel="noreferrer" className="font-medium text-teal-700 underline">
                            Certificate
                          </a>
                        </>
                      ) : null}
                    </td>
                    <td className="px-3 py-3 text-xs">{r.recordedBy ?? "—"}</td>
                    <td className="px-3 py-3 text-right">
                      {canRecord ? (
                        <form action={setClearanceActiveAction}>
                          <input type="hidden" name="studentId" value={studentId} />
                          <input type="hidden" name="healthId" value={r.healthId} />
                          <input type="hidden" name="active" value={r.isActive ? "0" : "1"} />
                          <input type="hidden" name="returnTo" value={path} />
                          <button type="submit" className={secondaryBtn}>
                            {r.isActive ? "Entered in error" : "Restore"}
                          </button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
