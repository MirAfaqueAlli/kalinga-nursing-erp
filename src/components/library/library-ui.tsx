import {
  COPY_STATUS_LABELS,
  FINE_STATUS_LABELS,
  RESERVATION_STATUS_LABELS,
  isCopyStatus,
} from "@/lib/library-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

export const inputCls = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
export const labelCls = "block text-xs font-medium text-slate-600";
export const primaryBtn = "rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white hover:bg-teal-700";
export const secondaryBtn =
  "rounded-lg border border-slate-300 bg-white px-3 py-1.5 text-xs font-semibold text-slate-700 hover:bg-slate-50";
export const dangerBtn =
  "rounded-lg border border-red-200 bg-white px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50";
export const thCls = "px-4 py-3";
export const theadRow =
  "border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500";

const tone: Record<string, string> = {
  green: "bg-emerald-50 text-emerald-700 border-emerald-200",
  amber: "bg-amber-50 text-amber-800 border-amber-200",
  red: "bg-red-50 text-red-700 border-red-200",
  sky: "bg-sky-50 text-sky-700 border-sky-200",
  slate: "bg-slate-100 text-slate-600 border-slate-200",
};

export function Badge({ color, children }: { color: keyof typeof tone; children: React.ReactNode }) {
  return (
    <span className={`inline-flex rounded-full border px-2 py-0.5 text-xs font-medium ${tone[color]}`}>{children}</span>
  );
}

const COPY_COLORS: Record<string, keyof typeof tone> = {
  available: "green",
  issued: "sky",
  on_hold: "amber",
  damaged: "red",
  lost: "red",
  withdrawn: "slate",
};

export function CopyStatusBadge({ status }: { status: string }) {
  return <Badge color={COPY_COLORS[status] ?? "slate"}>{isCopyStatus(status) ? COPY_STATUS_LABELS[status] : status}</Badge>;
}

export function ReservationBadge({ status }: { status: string }) {
  const color = status === "ready" ? "green" : status === "pending" ? "amber" : "slate";
  return (
    <Badge color={color}>
      {RESERVATION_STATUS_LABELS[status as keyof typeof RESERVATION_STATUS_LABELS] ?? status}
    </Badge>
  );
}

export function FineBadge({ status }: { status: string }) {
  const color = status === "pending" ? "amber" : status === "invoiced" ? "sky" : "slate";
  return <Badge color={color}>{FINE_STATUS_LABELS[status] ?? status}</Badge>;
}

/** Due date with an overdue / due-soon marker. */
export function DueDate({ dueOn, daysOverdue, today }: { dueOn: string | null; daysOverdue: number; today: string }) {
  if (!dueOn) return <span>—</span>;
  if (daysOverdue > 0) {
    return (
      <span className="font-medium text-red-700">
        {formatIndiaDate(dueOn)} · {daysOverdue} day{daysOverdue === 1 ? "" : "s"} overdue
      </span>
    );
  }
  return (
    <span className={dueOn === today ? "font-medium text-amber-700" : "text-slate-700"}>
      {formatIndiaDate(dueOn)}
      {dueOn === today ? " · due today" : ""}
    </span>
  );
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
