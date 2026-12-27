import type { MouStatus } from "@/lib/clinical-rules";

const inputCls = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
const labelCls = "mb-1 block text-xs font-medium text-slate-700";

export type HospitalFieldDefaults = {
  name?: string;
  hospitalTypeId?: number | null;
  address?: string | null;
  bedCount?: number;
  mouStartDate?: string | null;
  mouValidTill?: string | null;
  contactPerson?: string | null;
  phone?: string | null;
  email?: string | null;
};

/** Shared hospital form fields for the add and edit forms (server-rendered). */
export function HospitalFields({
  types,
  defaults = {},
}: {
  types: Array<{ valueId: number; label: string }>;
  defaults?: HospitalFieldDefaults;
}) {
  return (
    <>
      <div className="sm:col-span-2">
        <label className={labelCls}>Hospital Name <span className="req">*</span></label>
        <input
          name="name"
          required
          minLength={2}
          maxLength={255}
          defaultValue={defaults.name ?? ""}
          placeholder="e.g. District Headquarters Hospital"
          className={inputCls}
        />
      </div>
      <div>
        <label className={labelCls}>Type <span className="req">*</span></label>
        <select
          name="hospitalTypeId"
          required
          defaultValue={defaults.hospitalTypeId ?? ""}
          className={inputCls}
        >
          <option value="" disabled>
            Select type…
          </option>
          {types.map((t) => (
            <option key={t.valueId} value={t.valueId}>
              {t.label}
            </option>
          ))}
        </select>
      </div>
      <div>
        <label className={labelCls}>Bed Count</label>
        <input
          name="bedCount"
          type="number"
          min={0}
          defaultValue={defaults.bedCount ?? 0}
          className={inputCls}
        />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>Address</label>
        <input
          name="address"
          maxLength={500}
          defaultValue={defaults.address ?? ""}
          className={inputCls}
        />
      </div>
      <div>
        <label className={labelCls}>MoU Start Date</label>
        <input
          name="mouStartDate"
          type="date"
          defaultValue={defaults.mouStartDate ?? ""}
          className={inputCls}
        />
      </div>
      <div>
        <label className={labelCls}>MoU Valid Till</label>
        <input
          name="mouValidTill"
          type="date"
          defaultValue={defaults.mouValidTill ?? ""}
          className={inputCls}
        />
      </div>
      <div>
        <label className={labelCls}>Contact Person</label>
        <input
          name="contactPerson"
          maxLength={255}
          defaultValue={defaults.contactPerson ?? ""}
          placeholder="e.g. Nursing Superintendent"
          className={inputCls}
        />
      </div>
      <div>
        <label className={labelCls}>Phone</label>
        <input
          name="phone"
          type="tel"
          maxLength={20}
          defaultValue={defaults.phone ?? ""}
          placeholder="10 digits, optional +91"
          className={inputCls}
        />
      </div>
      <div className="sm:col-span-2">
        <label className={labelCls}>Email</label>
        <input
          name="email"
          type="email"
          maxLength={255}
          defaultValue={defaults.email ?? ""}
          className={inputCls}
        />
      </div>
    </>
  );
}

const MOU_STYLES: Record<MouStatus, string> = {
  active: "bg-emerald-50 text-emerald-700",
  expiring: "bg-amber-50 text-amber-700",
  expired: "bg-red-50 text-red-700",
  not_started: "bg-sky-50 text-sky-700",
  no_mou: "bg-slate-100 text-slate-500",
};

export function MouBadge({ status, label }: { status: MouStatus; label: string }) {
  return (
    <span className={`rounded-full px-2 py-0.5 text-xs font-medium ${MOU_STYLES[status]}`}>
      {label}
    </span>
  );
}

export function ActiveBadge({ isActive }: { isActive: number }) {
  return (
    <span
      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
        isActive === 1 ? "bg-emerald-50 text-emerald-700" : "bg-slate-100 text-slate-500"
      }`}
    >
      {isActive === 1 ? "active" : "inactive"}
    </span>
  );
}
