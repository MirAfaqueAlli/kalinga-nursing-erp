import Link from "next/link";

import type { StudentClearance } from "@/lib/clinical-health";
import type { RequirementState, RequirementStatus } from "@/lib/clinical-health-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

const STATE_CLS: Record<RequirementState, string> = {
  cleared: "bg-emerald-50 text-emerald-700 ring-emerald-200",
  expiring: "bg-amber-50 text-amber-800 ring-amber-200",
  pending: "bg-sky-50 text-sky-700 ring-sky-200",
  incomplete: "bg-rose-50 text-rose-700 ring-rose-200",
  missing: "bg-rose-50 text-rose-700 ring-rose-200",
  expired: "bg-rose-50 text-rose-700 ring-rose-200",
  unsatisfactory: "bg-rose-50 text-rose-700 ring-rose-200",
};

export function RequirementPill({ item }: { item: RequirementStatus }) {
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-medium ring-1 ring-inset ${STATE_CLS[item.state]}`}>
      {item.text}
    </span>
  );
}

export function ClearanceBadge({ cleared, expiring }: { cleared: boolean; expiring?: boolean }) {
  const cls = !cleared
    ? "bg-rose-50 text-rose-700 ring-rose-200"
    : expiring
      ? "bg-amber-50 text-amber-800 ring-amber-200"
      : "bg-emerald-50 text-emerald-700 ring-emerald-200";
  return (
    <span className={`inline-flex rounded-full px-2 py-0.5 text-xs font-semibold ring-1 ring-inset ${cls}`}>
      {!cleared ? "Not cleared" : expiring ? "Cleared · expiring" : "Cleared"}
    </span>
  );
}

/**
 * A student's clearance, for the student's own page and staff pages. `mode`
 * "student" tells them where to take missing certificates; `detailHref` links
 * staff to the record page.
 */
export function ClearanceSummary({
  data,
  mode,
  detailHref,
}: {
  data: StudentClearance;
  mode: "student" | "staff";
  detailHref?: string;
}) {
  if (data.requirements.length === 0 || data.mode === "off") return null;
  const { clearance, next } = data;
  return (
    <section className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">Health &amp; vaccination clearance</h2>
        <div className="flex items-center gap-3">
          {data.pendingMigration ? null : (
            <ClearanceBadge cleared={clearance.cleared} expiring={clearance.warnings.length > 0} />
          )}
          {detailHref ? (
            <Link href={detailHref} className="text-xs font-semibold text-teal-700 underline">
              Records
            </Link>
          ) : null}
        </div>
      </div>
      {data.pendingMigration ? (
        <p className="text-sm text-slate-500">Clearance will appear here after the next system update.</p>
      ) : (
        <>
          <ul className="grid grid-cols-1 gap-2 sm:grid-cols-2">
            {clearance.items.map((item) => (
              <li key={item.valueId} className="flex items-center justify-between gap-2 rounded-lg bg-slate-50 px-3 py-2 text-sm">
                <span className="text-slate-700">{item.label}</span>
                <RequirementPill item={item} />
              </li>
            ))}
          </ul>
          <p className="mt-3 text-xs text-slate-500">
            {next
              ? `Checked for ${mode === "student" ? "your" : "the"} next posting: ${next.areaName}, ${next.hospitalName} (${formatIndiaDate(next.startDate)} – ${formatIndiaDate(next.endDate)}).`
              : "Checked as of today; no posting is coming up."}
            {mode === "student" && (!clearance.cleared || clearance.warnings.length)
              ? ` Take your vaccination card or certificate to the clinical coordinator or the college office to have it recorded.${data.mode === "block" ? " You cannot be posted to a ward until every item is cleared." : ""}`
              : ""}
          </p>
        </>
      )}
    </section>
  );
}
