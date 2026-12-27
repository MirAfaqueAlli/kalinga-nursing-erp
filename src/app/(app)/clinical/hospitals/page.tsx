import Link from "next/link";

import { ActiveBadge, HospitalFields, MouBadge } from "@/components/clinical/hospital-fields";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { listHospitals } from "@/lib/clinical-setup";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";

import { createHospital, toggleHospitalActive } from "../actions";

const MOU_FILTERS = [
  { value: "", label: "Any MoU status" },
  { value: "active", label: "Active" },
  { value: "expiring", label: "Expiring soon" },
  { value: "expired", label: "Expired" },
  { value: "not_started", label: "Not yet started" },
  { value: "no_mou", label: "No MoU recorded" },
];

export default async function HospitalsPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    type?: string;
    mou?: string;
    show?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("clinical.hospital.view");
  const { q, type, mou, show, error, notice } = await searchParams;
  const term = (q ?? "").trim().toLowerCase();
  const typeFilter = type ? Number(type) : 0;
  const showInactive = show === "all";

  const canAdd = hasPermission(session, "clinical.hospital.add");
  const canDeactivate = hasPermission(session, "clinical.hospital.deactivate");

  const [hospitals, types] = await Promise.all([
    listHospitals({ includeInactive: true }),
    getMaster("hospital_type"),
  ]);

  const filtered = hospitals.filter((h) => {
    if (!showInactive && h.isActive !== 1) return false;
    if (typeFilter && h.hospitalTypeId !== typeFilter) return false;
    if (mou && h.mou.status !== mou) return false;
    if (term) {
      return (
        h.name.toLowerCase().includes(term) ||
        (h.address ?? "").toLowerCase().includes(term) ||
        (h.contactPerson ?? "").toLowerCase().includes(term)
      );
    }
    return true;
  });

  const currentQuery = new URLSearchParams(
    Object.entries({ q, type, mou, show }).filter(([, v]) => v) as [string, string][],
  ).toString();
  const returnTo = `/clinical/hospitals${currentQuery ? `?${currentQuery}` : ""}`;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="Hospitals & Clinical Areas"
        description="Affiliated hospitals and health centres used for clinical postings, with MoU validity."
        backHref="/clinical"
      />

      <ErrorBanner message={error} />
      <SuccessBanner message={notice} />

      {canAdd ? (
        types.length === 0 ? (
          <div className="mb-6 rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
            No hospital types exist yet. Run <code>npm run db:seed</code> or add values to the{" "}
            <code>hospital_type</code> master under Core → Masters.
          </div>
        ) : (
          <details className="mb-6 rounded-xl border border-slate-200 bg-white p-4" open={hospitals.length === 0}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">
              Add hospital
            </summary>
            <form action={createHospital} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-4">
              <input type="hidden" name="returnTo" value={returnTo} />
              <HospitalFields types={types} />
              <div className="flex items-end sm:col-span-4">
                <button
                  type="submit"
                  className="rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
                >
                  Add Hospital
                </button>
              </div>
            </form>
          </details>
        )
      ) : null}

      <form method="GET" className="mb-4 flex flex-wrap gap-2">
        <input
          name="q"
          defaultValue={q ?? ""}
          placeholder="Search name, address, contact…"
          className="w-full max-w-xs rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select
          name="type"
          defaultValue={type ?? ""}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">All types</option>
          {types.map((t) => (
            <option key={t.valueId} value={t.valueId}>
              {t.label}
            </option>
          ))}
        </select>
        <select
          name="mou"
          defaultValue={mou ?? ""}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          {MOU_FILTERS.map((m) => (
            <option key={m.value} value={m.value}>
              {m.label}
            </option>
          ))}
        </select>
        <select
          name="show"
          defaultValue={show ?? ""}
          className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
        >
          <option value="">Active only</option>
          <option value="all">Include inactive</option>
        </select>
        <button
          type="submit"
          className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
        >
          Filter
        </button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[720px] text-sm">
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
              <th className="px-4 py-3">Hospital</th>
              <th className="px-4 py-3">MoU</th>
              <th className="px-4 py-3">Areas &amp; Capacity</th>
              <th className="px-4 py-3">Status</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-400">
                  {hospitals.length === 0
                    ? "No hospitals registered yet. Add the parent hospital and affiliated centres above."
                    : "No hospitals match these filters."}
                </td>
              </tr>
            ) : (
              filtered.map((h) => (
                <tr key={h.hospitalId} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3">
                    <Link
                      href={`/clinical/hospitals/${h.hospitalId}`}
                      className="font-medium text-slate-900 hover:text-teal-700"
                    >
                      {h.name}
                    </Link>
                    <div className="text-xs text-slate-500">
                      {h.hospitalTypeLabel ?? "—"} · {h.bedCount} beds
                      {h.contactPerson ? ` · ${h.contactPerson}` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <MouBadge status={h.mou.status} label={h.mou.label} />
                    <div className="mt-1 text-xs text-slate-500">
                      {h.mouStartDate ? formatIndiaDate(h.mouStartDate) : "—"} →{" "}
                      {h.mouValidTill ? formatIndiaDate(h.mouValidTill) : "—"}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {h.activeAreaCount} active area{h.activeAreaCount === 1 ? "" : "s"}
                    {h.areaCount > h.activeAreaCount
                      ? ` (+${h.areaCount - h.activeAreaCount} inactive)`
                      : ""}
                    <div className="font-medium text-slate-900">
                      {h.totalCapacity} students
                    </div>
                  </td>
                  <td className="px-4 py-3">
                    <ActiveBadge isActive={h.isActive} />
                  </td>
                  <td className="px-4 py-3 text-right">
                    <div className="flex items-center justify-end gap-3">
                      <Link
                        href={`/clinical/hospitals/${h.hospitalId}`}
                        className="text-xs font-medium text-teal-700 hover:text-teal-900"
                      >
                        Manage
                      </Link>
                      {canDeactivate ? (
                        <form action={toggleHospitalActive}>
                          <input type="hidden" name="hospitalId" value={h.hospitalId} />
                          <input type="hidden" name="isActive" value={h.isActive === 1 ? "0" : "1"} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <button
                            type="submit"
                            className="text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            {h.isActive === 1 ? "Deactivate" : "Activate"}
                          </button>
                        </form>
                      ) : null}
                    </div>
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
