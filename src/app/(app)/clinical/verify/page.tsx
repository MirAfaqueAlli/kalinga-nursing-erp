import Link from "next/link";

import { LogStatusBadge, dangerBtn } from "@/components/clinical/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getProcedureLevels, getStaffIdForUser, listReviewQueue } from "@/lib/clinical";
import { getDepartmentScope, LOGBOOK_DEPARTMENT } from "@/lib/department-scope";
import { formatIndiaDate } from "@/lib/leave-rules";

import { reviewLogEntryAction } from "../training-actions";

export const dynamic = "force-dynamic";

const TABS = [
  { value: "pending", label: "Awaiting verification" },
  { value: "verified", label: "Verified" },
  { value: "rejected", label: "Rejected" },
] as const;

export default async function VerifyLogbookPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission(["clinical.logbook.verify", "clinical.logbook.manage", LOGBOOK_DEPARTMENT]);
  const sp = await searchParams;
  const status = TABS.find((t) => t.value === sp.status)?.value ?? "pending";
  const scope = await getDepartmentScope(session, { any: "clinical.logbook.manage", own: LOGBOOK_DEPARTMENT });
  const canAll = scope.all;
  const deptIds = [...scope.deptIds];
  const staffId = hasPermission(session, "clinical.logbook.verify") ? await getStaffIdForUser(session.userId) : null;
  const canLogbook = hasPermission(session, "clinical.logbook.view") || canAll;

  const [items, levels] = await Promise.all([
    canAll || staffId || deptIds.length > 0
      ? listReviewQueue({ supervisorStaffId: canAll ? null : staffId, deptIds, status })
      : Promise.resolve([]),
    getProcedureLevels(),
  ]);
  const levelLabel = (code: string | null) => levels.find((l) => l.code === code)?.label ?? code ?? "—";
  const path = `/clinical/verify${status === "pending" ? "" : `?status=${status}`}`;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Verify Procedure Log Entries"
        description={
          canAll
            ? "Entries students logged on any rotation."
            : deptIds.length > 0
              ? "Entries logged by students of departments you head, and on rotations you supervise."
              : "Entries logged by students on rotations you supervise."
        }
        backHref="/clinical"
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <nav className="mb-4 flex gap-2" aria-label="Entry status">
        {TABS.map((t) => (
          <Link
            key={t.value}
            href={t.value === "pending" ? "/clinical/verify" : `/clinical/verify?status=${t.value}`}
            aria-current={t.value === status ? "page" : undefined}
            className={`rounded-lg px-3 py-1.5 text-sm font-medium ${
              t.value === status ? "bg-slate-900 text-white" : "border border-slate-300 bg-white text-slate-700"
            }`}
          >
            {t.label}
          </Link>
        ))}
      </nav>

      {!canAll && !staffId && deptIds.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Your login is not linked to a staff record, so no rotations can be assigned to you.
        </div>
      ) : items.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          {status === "pending" ? "Nothing is waiting for verification." : "No entries here yet."}
        </div>
      ) : (
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[900px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Procedure</th>
                <th className="px-4 py-3">Done on</th>
                <th className="px-4 py-3">Ward</th>
                <th className="px-4 py-3">{status === "pending" ? "Decision" : "Review"}</th>
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.logId} className="border-b border-slate-100 align-top last:border-0">
                  <td className="px-4 py-3">
                    {canLogbook ? (
                      <Link
                        href={`/clinical/logbook/${i.studentId}`}
                        className="font-medium text-slate-900 hover:text-teal-700"
                      >
                        {i.studentName}
                      </Link>
                    ) : (
                      <span className="font-medium text-slate-900">{i.studentName}</span>
                    )}
                    <div className="text-xs text-slate-500">{i.admissionNo}</div>
                  </td>
                  <td className="px-4 py-3">
                    <div className="font-medium text-slate-900">{i.procedureName}</div>
                    <div className="text-xs text-slate-500">
                      {i.courseCode} · {levelLabel(i.performanceLevel)}
                      {i.patientRef ? ` · ${i.patientRef}` : ""}
                    </div>
                    {i.remarks ? <div className="mt-1 text-xs text-slate-600">“{i.remarks}”</div> : null}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">{formatIndiaDate(i.performedOn)}</td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {i.areaName}
                    <div>{i.hospitalName}</div>
                  </td>
                  <td className="px-4 py-3">
                    {status === "pending" ? (
                      <form action={reviewLogEntryAction} className="flex flex-col gap-2">
                        <input type="hidden" name="logId" value={i.logId} />
                        <input type="hidden" name="returnTo" value={path} />
                        <input
                          name="remark"
                          maxLength={255}
                          placeholder="Remark (needed to reject)"
                          aria-label={`Remark for ${i.studentName}'s ${i.procedureName}`}
                          className="w-56 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                        />
                        <div className="flex gap-2">
                          <button
                            type="submit"
                            name="decision"
                            value="verified"
                            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-emerald-700"
                          >
                            Verify
                          </button>
                          <button type="submit" name="decision" value="rejected" className={dangerBtn}>
                            Reject
                          </button>
                        </div>
                      </form>
                    ) : (
                      <div className="text-xs text-slate-600">
                        <LogStatusBadge status={i.status} />
                        <div className="mt-1">
                          {i.verifiedByName ?? "—"}
                          {i.reviewRemark ? ` · “${i.reviewRemark}”` : ""}
                        </div>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
