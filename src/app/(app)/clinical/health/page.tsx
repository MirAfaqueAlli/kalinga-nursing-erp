import Link from "next/link";

import { ClearanceBadge, RequirementPill } from "@/components/clinical/health-clearance-view";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { listBatchOptions, listSectionOptions } from "@/lib/clinical";
import { EXPIRY_HORIZON_DAYS, getClearanceBoard, getHealthRequirements } from "@/lib/clinical-health";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

const MODE_TEXT = {
  block: "Students who are not cleared cannot be posted to a rotation unless someone with the override permission gives a reason.",
  warn: "Students who are not cleared can still be posted; the coordinator is warned.",
  off: "Clearance is not checked when students are posted (setting clinical.health_clearance_mode is off).",
} as const;

export default async function HealthClearancePage({
  searchParams,
}: {
  searchParams: Promise<{ batchId?: string; sectionId?: string; show?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission(["clinical.health.view", "clinical.health.record"]);
  const sp = await searchParams;
  const batches = (await listBatchOptions()).filter((b) => !b.passedOut);
  const batchId = Number(sp.batchId) || batches[0]?.batchId || null;
  const sectionId = Number(sp.sectionId) || null;
  const onlyUncleared = sp.show === "uncleared";
  const [sections, board, requirements] = await Promise.all([
    batchId ? listSectionOptions(batchId) : Promise.resolve([]),
    batchId ? getClearanceBoard({ batchId, sectionId }) : Promise.resolve(null),
    getHealthRequirements(),
  ]);
  const rows = (board?.rows ?? []).filter((r) => !onlyUncleared || !r.clearance.cleared);
  const clearedCount = (board?.rows ?? []).filter((r) => r.clearance.cleared).length;
  const canRecord = hasPermission(session, "clinical.health.record");

  return (
    <div className="mx-auto max-w-7xl">
      <PageHeader
        title="Health & Vaccination Clearance"
        description="Vaccinations, checkups and fitness certificates students need before a clinical posting."
        backHref="/clinical"
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="mb-4 rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-600">
        {requirements.length === 0 ? (
          <p>
            No checkup type is marked as required. In Masters → Health Checkup Types, set an entry&apos;s extra to e.g.{" "}
            <code className="rounded bg-slate-100 px-1">{`{"clearance_required": true, "doses_required": 3}`}</code>.
          </p>
        ) : (
          <>
            <p>
              <span className="font-medium text-slate-800">Required: </span>
              {requirements
                .map(
                  (r) =>
                    `${r.label}${r.dosesRequired > 1 ? ` (${r.dosesRequired} doses)` : ""}${r.validMonths ? ` — valid ${r.validMonths} months` : ""}`,
                )
                .join(" · ")}
            </p>
            <p className="mt-1 text-xs text-slate-500">
              {MODE_TEXT[board?.mode ?? "block"]} Each student is checked for their next posting, or for the next{" "}
              {EXPIRY_HORIZON_DAYS} days when none is coming up. Requirements are set in Masters → Health Checkup Types.
            </p>
          </>
        )}
      </div>

      <form method="GET" className="mb-4 flex flex-wrap items-center gap-2">
        <select
          name="batchId"
          defaultValue={batchId ?? ""}
          aria-label="Batch"
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          {batches.map((b) => (
            <option key={b.batchId} value={b.batchId}>
              {b.name}
            </option>
          ))}
        </select>
        {sections.length ? (
          <select
            name="sectionId"
            defaultValue={sectionId ?? ""}
            aria-label="Section"
            className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
          >
            <option value="">All sections</option>
            {sections.map((s) => (
              <option key={s.sectionId} value={s.sectionId}>
                {s.name}
              </option>
            ))}
          </select>
        ) : null}
        <label className="flex items-center gap-2 text-sm text-slate-700">
          <input type="checkbox" name="show" value="uncleared" defaultChecked={onlyUncleared} className="h-4 w-4" />
          Only students not cleared
        </label>
        <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
          Show
        </button>
      </form>

      {!board ? (
        <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">No active batches.</p>
      ) : board.pendingMigration ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Health clearance needs database migration 48 (C16c). Ask the administrator to apply it.
        </div>
      ) : (
        <>
          <p className="mb-2 text-xs text-slate-500">
            {clearedCount} of {board.rows.length} student{board.rows.length === 1 ? "" : "s"} cleared.
          </p>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-sm">
              <thead className="bg-slate-50 text-left text-xs uppercase tracking-wide text-slate-500">
                <tr>
                  <th className="px-4 py-3">Student</th>
                  {board.requirements.map((r) => (
                    <th key={r.valueId} className="px-3 py-3">
                      {r.label}
                    </th>
                  ))}
                  <th className="px-3 py-3">Clearance</th>
                  <th className="px-3 py-3">Next posting</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {rows.length === 0 ? (
                  <tr>
                    <td colSpan={board.requirements.length + 3} className="px-4 py-6 text-center text-slate-400">
                      {onlyUncleared ? "Every student is cleared." : "No active students in this class."}
                    </td>
                  </tr>
                ) : (
                  rows.map((r) => (
                    <tr key={r.enrollmentId}>
                      <td className="px-4 py-3">
                        <Link href={`/clinical/health/${r.studentId}`} className="font-medium text-slate-900 underline">
                          {r.name}
                        </Link>
                        <div className="text-xs text-slate-500">
                          {r.rollNo ? `Roll ${r.rollNo} · ` : ""}
                          {r.admissionNo}
                          {r.sectionName ? ` · ${r.sectionName}` : ""}
                        </div>
                      </td>
                      {r.clearance.items.map((item) => (
                        <td key={item.valueId} className="px-3 py-3">
                          <RequirementPill item={item} />
                        </td>
                      ))}
                      <td className="px-3 py-3">
                        <ClearanceBadge cleared={r.clearance.cleared} expiring={r.clearance.warnings.length > 0} />
                      </td>
                      <td className="px-3 py-3 text-xs text-slate-600">
                        {r.next ? (
                          <>
                            {r.next.areaName}, {r.next.hospitalName}
                            <div className="text-slate-500">
                              {formatIndiaDate(r.next.startDate)} – {formatIndiaDate(r.next.endDate)}
                            </div>
                          </>
                        ) : (
                          <span className="text-slate-400">—</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
          {canRecord ? (
            <p className="mt-2 text-xs text-slate-500">Open a student to record a dose, checkup or certificate.</p>
          ) : null}
        </>
      )}
    </div>
  );
}
