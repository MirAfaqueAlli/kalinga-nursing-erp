import { notFound } from "next/navigation";

import { ActiveBadge, HospitalFields, MouBadge } from "@/components/clinical/hospital-fields";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getHospitalWithAreas, listSpecialtySuggestions } from "@/lib/clinical-setup";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";

import {
  createClinicalArea,
  toggleClinicalAreaActive,
  toggleHospitalActive,
  updateClinicalArea,
  updateHospital,
} from "../../actions";

export default async function HospitalDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requirePermission("clinical.hospital.view");
  const { id } = await params;
  const { error, notice } = await searchParams;
  const hospitalId = Number(id);
  if (!Number.isInteger(hospitalId) || hospitalId <= 0) notFound();

  const [data, types, specialties] = await Promise.all([
    getHospitalWithAreas(hospitalId),
    getMaster("hospital_type", { includeInactive: true }),
    listSpecialtySuggestions(),
  ]);
  if (!data) notFound();
  const { hospital: h, areas } = data;

  const canEdit = hasPermission(session, "clinical.hospital.edit");
  const canDeactivate = hasPermission(session, "clinical.hospital.deactivate");
  const canAddArea = hasPermission(session, "clinical.area.add");
  const canEditArea = hasPermission(session, "clinical.area.edit");
  const canToggleArea = hasPermission(session, "clinical.area.deactivate");
  const self = `/clinical/hospitals/${hospitalId}`;
  // Keep inactive types selectable only when this hospital already uses one.
  const typeOptions = types.filter((t) => t.isActive || t.valueId === h.hospitalTypeId);

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title={h.name}
        description={`${h.hospitalTypeLabel ?? "Hospital"} · ${h.bedCount} beds · ${h.activeAreaCount} active areas · capacity ${h.totalCapacity} students`}
        backHref="/clinical/hospitals"
        action={
          <div className="flex items-center gap-3">
            <MouBadge status={h.mou.status} label={h.mou.label} />
            <ActiveBadge isActive={h.isActive} />
          </div>
        }
      />

      <ErrorBanner message={error} />
      <SuccessBanner message={notice} />

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">Hospital details &amp; MoU</h2>
          <span className="text-xs text-slate-500">
            MoU: {h.mouStartDate ? formatIndiaDate(h.mouStartDate) : "—"} →{" "}
            {h.mouValidTill ? formatIndiaDate(h.mouValidTill) : "—"}
          </span>
        </div>
        {canEdit ? (
          <form action={updateHospital} className="grid grid-cols-1 gap-3 sm:grid-cols-4">
            <input type="hidden" name="hospitalId" value={h.hospitalId} />
            <input type="hidden" name="returnTo" value={self} />
            <HospitalFields
              types={typeOptions}
              defaults={{
                name: h.name,
                hospitalTypeId: h.hospitalTypeId,
                address: h.address,
                bedCount: h.bedCount,
                mouStartDate: h.mouStartDate,
                mouValidTill: h.mouValidTill,
                contactPerson: h.contactPerson,
                phone: h.phone,
                email: h.email,
              }}
            />
            <div className="flex items-end gap-3 sm:col-span-4">
              <button
                type="submit"
                className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white"
              >
                Save Hospital
              </button>
            </div>
          </form>
        ) : (
          <dl className="grid grid-cols-1 gap-2 text-sm sm:grid-cols-2">
            <Info label="Address" value={h.address} />
            <Info label="Contact" value={h.contactPerson} />
            <Info label="Phone" value={h.phone} />
            <Info label="Email" value={h.email} />
          </dl>
        )}
        {canDeactivate ? (
          <form action={toggleHospitalActive} className="mt-3 border-t border-slate-100 pt-3">
            <input type="hidden" name="hospitalId" value={h.hospitalId} />
            <input type="hidden" name="isActive" value={h.isActive === 1 ? "0" : "1"} />
            <input type="hidden" name="returnTo" value={self} />
            <button type="submit" className="text-xs font-medium text-slate-600 hover:text-slate-900">
              {h.isActive === 1 ? "Deactivate hospital" : "Activate hospital"}
            </button>
            {h.isActive === 1 ? (
              <span className="ml-2 text-xs text-slate-400">
                (deactivate its active areas first)
              </span>
            ) : null}
          </form>
        ) : null}
      </section>

      <section className="rounded-xl border border-slate-200 bg-white">
        <div className="border-b border-slate-200 p-4">
          <h2 className="text-sm font-semibold text-slate-900">Clinical areas / wards</h2>
          <p className="mt-0.5 text-xs text-slate-500">
            Student capacity is the most students that can be posted to the area at one time.
          </p>
        </div>

        <datalist id="specialty-suggestions">
          {specialties.map((s) => (
            <option key={s} value={s} />
          ))}
        </datalist>

        {canAddArea && h.isActive === 1 ? (
          <form
            action={createClinicalArea}
            className="grid grid-cols-1 gap-3 border-b border-slate-100 p-4 sm:grid-cols-5"
          >
            <input type="hidden" name="hospitalId" value={h.hospitalId} />
            <input type="hidden" name="returnTo" value={self} />
            <div className="sm:col-span-2">
              <label className="mb-1 block text-xs font-medium text-slate-700">Area / Ward <span className="req">*</span></label>
              <input
                name="name"
                required
                minLength={2}
                maxLength={150}
                placeholder="e.g. Labour Room, Medical Ward, NICU"
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">Specialty</label>
              <input
                name="specialty"
                list="specialty-suggestions"
                maxLength={150}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-slate-700">
                Student Capacity *
              </label>
              <input
                name="studentCapacity"
                type="number"
                min={1}
                required
                defaultValue={10}
                className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
              />
            </div>
            <div className="flex items-end">
              <button
                type="submit"
                className="w-full rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700"
              >
                Add Area
              </button>
            </div>
          </form>
        ) : null}

        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Area</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3 text-right">Action</th>
              </tr>
            </thead>
            <tbody>
              {areas.length === 0 ? (
                <tr>
                  <td colSpan={3} className="px-4 py-8 text-center text-slate-400">
                    No clinical areas yet.
                  </td>
                </tr>
              ) : (
                areas.map((a) => (
                  <tr key={a.areaId} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3">
                      {canEditArea ? (
                        <form action={updateClinicalArea} className="flex flex-wrap items-center gap-2">
                          <input type="hidden" name="areaId" value={a.areaId} />
                          <input type="hidden" name="returnTo" value={self} />
                          <input
                            name="name"
                            required
                            minLength={2}
                            maxLength={150}
                            defaultValue={a.name}
                            aria-label="Area name"
                            className="w-44 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                          <input
                            name="specialty"
                            list="specialty-suggestions"
                            maxLength={150}
                            defaultValue={a.specialty ?? ""}
                            placeholder="Specialty"
                            aria-label="Specialty"
                            className="w-44 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                          <input
                            name="studentCapacity"
                            type="number"
                            min={1}
                            required
                            defaultValue={a.studentCapacity}
                            aria-label="Student capacity"
                            className="w-20 rounded border border-slate-300 px-2 py-1 text-xs"
                          />
                          <button
                            type="submit"
                            className="rounded bg-slate-900 px-2.5 py-1 text-xs font-medium text-white"
                          >
                            Save
                          </button>
                        </form>
                      ) : (
                        <div>
                          <div className="font-medium text-slate-900">{a.name}</div>
                          <div className="text-xs text-slate-500">
                            {a.specialty ?? "—"} · capacity {a.studentCapacity}
                          </div>
                        </div>
                      )}
                    </td>
                    <td className="px-4 py-3">
                      <ActiveBadge isActive={a.isActive} />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canToggleArea ? (
                        <form action={toggleClinicalAreaActive}>
                          <input type="hidden" name="areaId" value={a.areaId} />
                          <input type="hidden" name="isActive" value={a.isActive === 1 ? "0" : "1"} />
                          <input type="hidden" name="returnTo" value={self} />
                          <button
                            type="submit"
                            className="text-xs font-medium text-slate-600 hover:text-slate-900"
                          >
                            {a.isActive === 1 ? "Deactivate" : "Activate"}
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

function Info({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <dt className="text-xs text-slate-500">{label}</dt>
      <dd className="text-slate-900">{value ?? "—"}</dd>
    </div>
  );
}
