import { ChevronLeft, ChevronRight, Users } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { AttendanceRegister } from "@/components/staff/attendance-register";
import s from "@/components/staff/attendance.module.css";
import { DateField } from "@/components/staff/date-field";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { deptInScope, getDepartmentScope } from "@/lib/department-scope";
import { todayKolkataIso } from "@/lib/leave-rules";
import {
  ATTENDANCE_DESK,
  ATTENDANCE_SCOPE,
  isOwnMark,
  loadRegister,
  monthName,
  shiftDate,
  startingMark,
  workDateError,
} from "@/lib/staff-attendance";

import { saveStaffAttendance } from "../attendance-actions";

const PATH = "/staff/attendance";

const longDate = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", {
    weekday: "long",
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(`${iso}T00:00:00Z`));

export default async function StaffAttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission(["staff.attendance.view", "staff.self.view", ...ATTENDANCE_DESK]);
  // Others see their own days only.
  if (!hasAnyPermission(session, ATTENDANCE_DESK)) redirect("/staff/my-attendance");
  const sp = await searchParams;
  const today = todayKolkataIso();
  const date = sp.date && workDateError(sp.date, today) === null ? sp.date : today;

  const scope = await getDepartmentScope(session, ATTENDANCE_SCOPE);
  const { rows, dayOff } = await loadRegister(date, (x) => deptInScope(scope, x.deptId));
  const month = date.slice(0, 7);
  const nav = `${sky.button} ${sky.ghost} ${sky.small}`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/staff" }}
        badge="Staff"
        badgeText={longDate(date)}
        title="Staff Attendance"
        tabs={[
          { label: "Daily", value: `${date.slice(8)}/${date.slice(5, 7)}`, href: PATH, active: true },
          {
            label: "Monthly report",
            value: monthName(month).split(" ")[0],
            href: `${PATH}/report${month === today.slice(0, 7) ? "" : `?month=${month}`}`,
            active: false,
          },
        ]}
        tabsLabel="Staff attendance"
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      <div className={s.dateBar}>
        <DateField key={date} value={date} max={today} path={PATH} />
        <Link href={`${PATH}?date=${shiftDate(date, -1)}`} className={nav}>
          <ChevronLeft size={16} aria-hidden /> Previous
        </Link>
        {date < today ? (
          <>
            <Link href={`${PATH}?date=${shiftDate(date, 1)}`} className={nav}>
              Next <ChevronRight size={16} aria-hidden />
            </Link>
            <Link href={PATH} className={nav}>
              Today
            </Link>
          </>
        ) : null}
        {dayOff ? <span className={`${s.dayOff} ${s.push}`}>{dayOff}: mark only those who worked</span> : null}
      </div>

      {rows.length === 0 ? (
        <SkyEmpty icon={<Users size={22} />} title="Nobody to mark on this day" />
      ) : (
        <AttendanceRegister
          // A new day, or a save, starts the marks again from what is stored.
          key={`${date}|${rows.map((x) => `${x.staffId}${x.saved}${x.inTime}${x.outTime}`).join()}`}
          workDate={date}
          action={saveStaffAttendance}
          rows={rows.map((x) => ({
            staffId: x.staffId,
            name: x.name,
            photoUrl: x.photoUrl,
            sub: `${x.designationTitle} · ${x.employeeCode}${x.status === "active" ? "" : " · Inactive"}`,
            saved: x.saved,
            own: isOwnMark(session, x.userId),
            start: startingMark({ leave: x.leave, dayOff: dayOff !== null }),
            inTime: x.inTime,
            outTime: x.outTime,
            leave: x.leave,
            leaveName: x.leaveName,
            leaveWaiting: x.leaveWaiting,
          }))}
        />
      )}
    </SkyPage>
  );
}
