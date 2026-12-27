import type { RotationPhase } from "@/lib/clinical-training-rules";
import { LOG_STATUS_LABELS, ROTATION_PHASE_LABELS, isLogStatus } from "@/lib/clinical-training-rules";

export const inputCls = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
export const labelCls = "block text-xs font-medium text-slate-600";
export const primaryBtn =
  "rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700";
export const secondaryBtn =
  "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50";
export const dangerBtn =
  "rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50";

const PHASE_STYLES: Record<RotationPhase, string> = {
  upcoming: "bg-sky-50 text-sky-700 border-sky-200",
  ongoing: "bg-emerald-50 text-emerald-700 border-emerald-200",
  completed: "bg-slate-100 text-slate-600 border-slate-200",
  cancelled: "bg-red-50 text-red-700 border-red-200",
};

export function PhaseBadge({ phase, label }: { phase: RotationPhase; label?: string }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${PHASE_STYLES[phase]}`}
    >
      {label ?? ROTATION_PHASE_LABELS[phase]}
    </span>
  );
}

const LOG_STYLES: Record<string, string> = {
  pending: "bg-amber-50 text-amber-800 border-amber-200",
  verified: "bg-emerald-50 text-emerald-700 border-emerald-200",
  rejected: "bg-red-50 text-red-700 border-red-200",
  cancelled: "bg-slate-100 text-slate-500 border-slate-200",
};

export function LogStatusBadge({ status }: { status: string }) {
  return (
    <span
      className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${LOG_STYLES[status] ?? LOG_STYLES.cancelled}`}
    >
      {isLogStatus(status) ? LOG_STATUS_LABELS[status] : status}
    </span>
  );
}

/** A labelled bar: `value` of `max`, with the numbers as text for screen readers. */
export function HoursBar({ value, max, unit = "h" }: { value: number; max: number; unit?: string }) {
  const pct = max > 0 ? Math.min(100, Math.round((value / max) * 100)) : value > 0 ? 100 : 0;
  return (
    <div className="min-w-[8rem]">
      <div className="flex justify-between text-xs text-slate-600">
        <span className="font-medium text-slate-900">
          {formatHours(value)}
          {unit} / {formatHours(max)}
          {unit}
        </span>
        <span>{max > 0 ? `${pct}%` : "—"}</span>
      </div>
      <div
        className="mt-1 h-1.5 rounded-full bg-slate-100"
        role="progressbar"
        aria-valuemin={0}
        aria-valuemax={max}
        aria-valuenow={value}
      >
        <div
          className={`h-1.5 rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-teal-500"}`}
          style={{ width: `${pct}%` }}
        />
      </div>
    </div>
  );
}

export function formatHours(n: number): string {
  return Number.isInteger(n) ? String(n) : n.toFixed(1);
}

export function Stat({ label, value, hint }: { label: string; value: string | number; hint?: string }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-1 text-2xl font-bold text-slate-900">{value}</div>
      {hint ? <div className="mt-1 text-xs text-slate-500">{hint}</div> : null}
    </div>
  );
}
