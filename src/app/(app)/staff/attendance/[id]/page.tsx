import { notFound } from "next/navigation";

import { SkyHero, SkyPage } from "@/components/sky/kit";
import { AttendanceMonth } from "@/components/staff/attendance-month";
import { requireAnyPermission } from "@/lib/auth";
import { deptInScope, getDepartmentScope } from "@/lib/department-scope";
import { todayKolkataIso } from "@/lib/leave-rules";
import { ATTENDANCE_DESK, ATTENDANCE_SCOPE, loadAttendanceMonth, readMonth } from "@/lib/staff-attendance";

export default async function StaffMemberAttendancePage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ month?: string }>;
}) {
  const session = await requireAnyPermission([...ATTENDANCE_DESK]);
  const staffId = Number((await params).id);
  if (!Number.isInteger(staffId) || staffId <= 0) notFound();
  const today = todayKolkataIso();
  const month = readMonth((await searchParams).month, today);
  const scope = await getDepartmentScope(session, ATTENDANCE_SCOPE);
  const [person] = await loadAttendanceMonth(month, today, { staffId, canSee: (x) => deptInScope(scope, x.deptId) });
  if (!person) notFound();

  return (
    <SkyPage>
      <SkyHero
        back={{
          href: `/staff/attendance/report${month === today.slice(0, 7) ? "" : `?month=${month}`}`
        }}
        badge="Attendance"
        badgeText={`${person.designationTitle} · ${person.employeeCode}`}
        title={person.name}
      />
      <AttendanceMonth person={person} month={month} today={today} path={`/staff/attendance/${staffId}`} />
    </SkyPage>
  );
}
