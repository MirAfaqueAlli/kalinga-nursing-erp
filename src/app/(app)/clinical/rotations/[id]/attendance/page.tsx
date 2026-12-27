import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import { inputCls, labelCls, primaryBtn, secondaryBtn } from "@/components/clinical/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getDutySheet, getDutyStatuses, getRotation, getStaffIdForUser } from "@/lib/clinical";
import { batchDeptId, CLINICAL_ATTENDANCE_DEPARTMENT, coversDepartment } from "@/lib/department-scope";
import { isIsoDate } from "@/lib/clinical-rules";
import { addDaysIso, canActOnRotation, dutyDateError, isSundayIso } from "@/lib/clinical-training-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

import { saveDutyAttendanceAction } from "../../../training-actions";

export const dynamic = "force-dynamic";

export default async function DutyAttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ date?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([
    "clinical.attendance.mark",
    "clinical.attendance.manage",
    CLINICAL_ATTENDANCE_DEPARTMENT,
  ]);
  const { id } = await params;
  const sp = await searchParams;
  const rotationId = Number(id);
  if (!Number.isInteger(rotationId) || rotationId <= 0) notFound();
  const rotation = await getRotation(rotationId);
  if (!rotation) notFound();

  const staffId = await getStaffIdForUser(session.userId);
  const allowed = canActOnRotation({
    hasAny: await coversDepartment(
      session,
      { any: "clinical.attendance.manage", own: CLINICAL_ATTENDANCE_DEPARTMENT },
      await batchDeptId(rotation.batchId),
    ),
    hasOwn: hasPermission(session, "clinical.attendance.mark"),
    staffId,
    supervisorStaffId: rotation.supervisorStaffId,
  });
  // Same answer as a missing rotation, so supervisors cannot probe other rotations.
  if (!allowed) notFound();

  const today = todayKolkataIso();
  const fallback = today > rotation.endDate ? rotation.endDate : today;
  const date = sp.date && isIsoDate(sp.date) ? sp.date : fallback;
  if (date !== sp.date) redirect(`/clinical/rotations/${rotationId}/attendance?date=${date}`);

  const dateProblem =
    rotation.status !== "active"
      ? "This rotation is cancelled; attendance can no longer be marked."
      : dutyDateError(date, rotation, today);
  const [sheet, statuses] = await Promise.all([getDutySheet(rotationId, date), getDutyStatuses()]);
  const activeStatuses = statuses.filter((s) => s.isActive);
  const prev = addDaysIso(date, -1);
  const next = addDaysIso(date, 1);
  const base = `/clinical/rotations/${rotationId}/attendance`;
  const markedCount = sheet.filter((r) => r.status).length;

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <PageHeader
        title="Clinical Duty Attendance"
        description={`${rotation.areaName}, ${rotation.hospitalName} · ${rotation.batchName}${rotation.sectionName ? ` · Section ${rotation.sectionName}` : ""}`}
        backHref={`/clinical/rotations/${rotationId}`}
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-4">
        {prev >= rotation.startDate ? (
          <Link href={`${base}?date=${prev}`} className={secondaryBtn}>
            ← {formatIndiaDate(prev)}
          </Link>
        ) : null}
        <form method="GET" className="flex items-end gap-2">
          <div>
            <label htmlFor="date" className={labelCls}>
              Duty date
            </label>
            <input
              id="date"
              name="date"
              type="date"
              defaultValue={date}
              min={rotation.startDate}
              max={rotation.endDate < today ? rotation.endDate : today}
              className={inputCls}
            />
          </div>
          <button type="submit" className={secondaryBtn}>
            Go
          </button>
        </form>
        {next <= rotation.endDate && next <= today ? (
          <Link href={`${base}?date=${next}`} className={secondaryBtn}>
            {formatIndiaDate(next)} →
          </Link>
        ) : null}
        <div className="ml-auto text-right text-xs text-slate-600">
          <div className="font-semibold text-slate-900">
            {formatIndiaDate(date)}
            {isSundayIso(date) ? " (Sunday)" : ""}
          </div>
          {markedCount} of {sheet.length} marked · default {rotation.hoursPerDay} h for present
        </div>
      </div>

      {dateProblem ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">{dateProblem}</div>
      ) : sheet.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          No students are posted to this rotation.
        </div>
      ) : (
        <form action={saveDutyAttendanceAction} className="space-y-3">
          <input type="hidden" name="rotationId" value={rotationId} />
          <input type="hidden" name="dutyDate" value={date} />
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[720px] text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                  <th className="px-4 py-3">Student</th>
                  <th className="px-4 py-3">Status</th>
                  <th className="px-4 py-3">Hours</th>
                  <th className="px-4 py-3">Remarks</th>
                </tr>
              </thead>
              <tbody>
                {sheet.map((r) => (
                  <tr key={r.postingId} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3">
                      <input type="hidden" name="postingId" value={r.postingId} />
                      <div className="font-medium text-slate-900">{r.name}</div>
                      <div className="text-xs text-slate-500">
                        {r.rollNo ? `Roll ${r.rollNo} · ` : ""}
                        {r.admissionNo}
                        {r.status ? "" : " · not yet saved"}
                      </div>
                    </td>
                    <td className="px-4 py-3">
                      <select
                        name={`status_${r.postingId}`}
                        defaultValue={r.status ?? "present"}
                        aria-label={`Status for ${r.name}`}
                        className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                      >
                        {activeStatuses.map((s) => (
                          <option key={s.code} value={s.code}>
                            {s.label}
                          </option>
                        ))}
                      </select>
                    </td>
                    <td className="px-4 py-3">
                      <input
                        name={`hours_${r.postingId}`}
                        type="number"
                        min="0"
                        max="24"
                        step="0.25"
                        defaultValue={r.hours ?? ""}
                        placeholder={String(rotation.hoursPerDay)}
                        aria-label={`Hours for ${r.name}`}
                        className="w-24 rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                      />
                    </td>
                    <td className="px-4 py-3">
                      <input
                        name={`remarks_${r.postingId}`}
                        maxLength={255}
                        defaultValue={r.remarks ?? ""}
                        aria-label={`Remarks for ${r.name}`}
                        className="w-full rounded-lg border border-slate-300 px-2 py-1.5 text-sm"
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="flex items-center gap-3">
            <button type="submit" className={primaryBtn}>
              Save attendance
            </button>
            <p className="text-xs text-slate-500">
              Blank hours use {rotation.hoursPerDay} h for present-type statuses; absent and leave count 0 h.
            </p>
          </div>
        </form>
      )}
    </div>
  );
}
