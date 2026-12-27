import Link from "next/link";

import { primaryBtn } from "@/components/clinical/training-ui";
import { PageHeader } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getStaffIdForUser, listRotationsOnDate } from "@/lib/clinical";
import { CLINICAL_ATTENDANCE_DEPARTMENT, getDepartmentScope } from "@/lib/department-scope";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

export default async function ClinicalAttendanceHomePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  const session = await requireAnyPermission([
    "clinical.attendance.mark",
    "clinical.attendance.manage",
    CLINICAL_ATTENDANCE_DEPARTMENT,
  ]);
  const sp = await searchParams;
  const today = todayKolkataIso();
  const scope = await getDepartmentScope(session, {
    any: "clinical.attendance.manage",
    own: CLINICAL_ATTENDANCE_DEPARTMENT,
  });
  const canAll = scope.all;
  const deptIds = [...scope.deptIds];
  const staffId = hasPermission(session, "clinical.attendance.mark") ? await getStaffIdForUser(session.userId) : null;

  const rotations =
    canAll || staffId || deptIds.length > 0
      ? await listRotationsOnDate({ dateIso: today, supervisorStaffId: canAll ? null : staffId, deptIds })
      : [];
  const whose = canAll
    ? "All rotations"
    : deptIds.length > 0
      ? staffId
        ? "Rotations you supervise or of departments you head"
        : "Rotations of departments you head"
      : "Rotations you supervise";

  return (
    <div className="mx-auto max-w-5xl">
      <PageHeader
        title="Clinical Duty Today"
        description={`${whose} running on ${formatIndiaDate(today)}.`}
        backHref="/clinical"
      />
      {sp.error ? (
        <div className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{sp.error}</div>
      ) : null}

      {!canAll && !staffId && deptIds.length === 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          Your login is not linked to a staff record, so no rotations can be assigned to you.
        </div>
      ) : rotations.length === 0 ? (
        <div className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">
          No rotations {canAll || deptIds.length > 0 ? "are" : "you supervise are"} running today.
        </div>
      ) : (
        <ul className="space-y-3">
          {rotations.map((r) => (
            <li
              key={r.rotationId}
              className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-4"
            >
              <div>
                <Link
                  href={`/clinical/rotations/${r.rotationId}`}
                  className="font-semibold text-slate-900 hover:text-teal-700"
                >
                  {r.areaName} · {r.hospitalName}
                </Link>
                <div className="text-xs text-slate-600">
                  {r.batchName}
                  {r.sectionName ? ` · Section ${r.sectionName}` : ""} · {r.studentCount} students ·{" "}
                  {r.hoursPerDay} h/day · until {formatIndiaDate(r.endDate)}
                  {(canAll || deptIds.length > 0) && r.supervisorName ? ` · ${r.supervisorName}` : ""}
                </div>
              </div>
              <Link href={`/clinical/rotations/${r.rotationId}/attendance?date=${today}`} className={primaryBtn}>
                Mark attendance
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
