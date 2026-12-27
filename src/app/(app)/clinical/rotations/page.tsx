import Link from "next/link";

import { BatchOptions } from "@/components/batch-options";
import { PhaseBadge, primaryBtn } from "@/components/clinical/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getStaffIdForUser, listBatchOptions, listRotations, type RotationFilters } from "@/lib/clinical";
import { listHospitals } from "@/lib/clinical-setup";
import { canPlanForBatch, POSTING_DEPARTMENT, POSTING_MANAGE } from "@/lib/clinical-training-rules";
import { deptInScope, getDepartmentScope } from "@/lib/department-scope";
import { formatIndiaDate } from "@/lib/leave-rules";
import { listApprovedLeave } from "@/lib/staff-leave";

export const dynamic = "force-dynamic";

const PHASES: Array<{ value: NonNullable<RotationFilters["phase"]>; label: string }> = [
  { value: "current", label: "Ongoing & upcoming" },
  { value: "ongoing", label: "Ongoing" },
  { value: "upcoming", label: "Upcoming" },
  { value: "completed", label: "Completed" },
  { value: "cancelled", label: "Cancelled" },
  { value: "all", label: "All" },
];

export default async function RotationsPage({
  searchParams,
}: {
  searchParams: Promise<{
    phase?: string;
    batchId?: string;
    hospitalId?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("clinical.posting.view");
  const sp = await searchParams;
  const phase = PHASES.find((p) => p.value === sp.phase)?.value ?? "current";
  const batchId = Number(sp.batchId) || null;
  const hospitalId = Number(sp.hospitalId) || null;
  const hasOwn = hasPermission(session, "clinical.posting.coordinate");

  const [rotations, batches, hospitals, staffId, manageScope] = await Promise.all([
    listRotations({ phase, batchId, hospitalId }),
    listBatchOptions(),
    listHospitals({ includeInactive: true }),
    hasOwn ? getStaffIdForUser(session.userId) : Promise.resolve(null),
    getDepartmentScope(session, { any: POSTING_MANAGE, own: POSTING_DEPARTMENT }),
  ]);
  const canCreate =
    manageScope.all ||
    batches.some((b) =>
      !b.passedOut &&
      canPlanForBatch({
        hasAny: deptInScope(manageScope, b.deptId),
        hasOwn,
        staffId,
        coordinatorStaffId: b.coordinatorStaffId,
      }),
    );

  // Supervisors on approved leave during a rotation that still runs.
  const running = rotations.filter((r) => r.supervisorStaffId && (r.phase === "ongoing" || r.phase === "upcoming"));
  const away =
    running.length > 0
      ? await listApprovedLeave(
          running.map((r) => r.supervisorStaffId!),
          running.reduce((m, r) => (r.startDate < m ? r.startDate : m), running[0].startDate),
          running.reduce((m, r) => (r.endDate > m ? r.endDate : m), running[0].endDate),
        )
      : [];
  const awayIn = (r: (typeof rotations)[number]) =>
    running.includes(r)
      ? away.filter((l) => l.staffId === r.supervisorStaffId && l.fromDate <= r.endDate && l.toDate >= r.startDate)
      : [];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Clinical Rotations"
        description="Classes posted to hospital wards for a period, with their supervisor, shift and hours."
        backHref="/clinical"
        action={
          canCreate ? (
            <Link href="/clinical/rotations/new" className={primaryBtn}>
              New rotation
            </Link>
          ) : null
        }
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <form method="GET" className="mb-4 flex flex-wrap gap-2">
        <select name="phase" defaultValue={phase} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" aria-label="Status">
          {PHASES.map((p) => (
            <option key={p.value} value={p.value}>
              {p.label}
            </option>
          ))}
        </select>
        <select name="batchId" defaultValue={batchId ?? ""} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" aria-label="Batch">
          <option value="">All batches</option>
          <BatchOptions batches={batches} />
        </select>
        <select name="hospitalId" defaultValue={hospitalId ?? ""} className="rounded-lg border border-slate-300 px-3 py-2 text-sm" aria-label="Hospital">
          <option value="">All hospitals</option>
          {hospitals.map((h) => (
            <option key={h.hospitalId} value={h.hospitalId}>
              {h.name}
            </option>
          ))}
        </select>
        <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
          Filter
        </button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3">Ward / Hospital</th>
              <th className="px-4 py-3">Class</th>
              <th className="px-4 py-3">Dates</th>
              <th className="px-4 py-3">Supervisor</th>
              <th className="px-4 py-3 text-right">Students</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody>
            {rotations.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  No rotations match these filters.
                  {canCreate ? " Use “New rotation” to post a class to a ward." : ""}
                </td>
              </tr>
            ) : (
              rotations.map((r) => (
                <tr key={r.rotationId} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3">
                    <Link
                      href={`/clinical/rotations/${r.rotationId}`}
                      className="font-medium text-slate-900 hover:text-teal-700"
                    >
                      {r.areaName}
                    </Link>
                    <div className="text-xs text-slate-500">{r.hospitalName}</div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    <div className="font-medium text-slate-900">{r.batchName}</div>
                    {r.sectionName ? `Section ${r.sectionName}` : "Whole batch"}
                    {r.courseCode ? ` · ${r.courseCode}` : ""}
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {formatIndiaDate(r.startDate)} – {formatIndiaDate(r.endDate)}
                    <div>
                      {r.hoursPerDay} h/day · {r.hoursRequired} h required
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {r.supervisorName ?? "—"}
                    {awayIn(r).map((l) => (
                      <div key={l.fromDate} className="font-medium text-amber-700">
                        On leave {formatIndiaDate(l.fromDate)}
                        {l.toDate !== l.fromDate ? ` – ${formatIndiaDate(l.toDate)}` : ""}
                      </div>
                    ))}
                  </td>
                  <td className="px-4 py-3 text-right font-medium text-slate-900">{r.studentCount}</td>
                  <td className="px-4 py-3">
                    <PhaseBadge phase={r.phase} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
