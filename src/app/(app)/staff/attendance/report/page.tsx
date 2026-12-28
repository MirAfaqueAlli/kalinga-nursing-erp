import { ChevronLeft, ChevronRight, Download, Users } from "lucide-react";
import Link from "next/link";
import { asc } from "drizzle-orm";

import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import s from "@/components/staff/attendance.module.css";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { institution } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { deptInScope, getDepartmentScope } from "@/lib/department-scope";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import {
  ATTENDANCE_DESK,
  ATTENDANCE_SCOPE,
  loadAttendanceMonth,
  monthName,
  readMonth,
  shiftMonth,
} from "@/lib/staff-attendance";

const PATH = "/staff/attendance/report";

export default async function StaffAttendanceReportPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const session = await requireAnyPermission([...ATTENDANCE_DESK]);
  const today = todayKolkataIso();
  const month = readMonth((await searchParams).month, today);
  const thisMonth = today.slice(0, 7);
  const scope = await getDepartmentScope(session, ATTENDANCE_SCOPE);
  const [people, [inst]] = await Promise.all([
    loadAttendanceMonth(month, today, { canSee: (x) => deptInScope(scope, x.deptId) }),
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
  ]);

  const nav = `${sky.button} ${sky.ghost} ${sky.small}`;
  const q = month === thisMonth ? "" : `?month=${month}`;
  const monthHref = (m: string) => (m === thisMonth ? PATH : `${PATH}?month=${m}`);
  const num = (n: number, warn = false) => (
    <td className={n === 0 ? st.zero : warn ? st.short : undefined}>{n}</td>
  );

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero
          back={{ href: "/staff" }}
          badge="Staff"
          badgeText={monthName(month)}
          title="Staff Attendance"
          tabs={[
            {
              label: "Daily",
              value: `${today.slice(8)}/${today.slice(5, 7)}`,
              href: "/staff/attendance",
              active: false,
            },
            { label: "Monthly report", value: monthName(month).split(" ")[0], href: monthHref(month), active: true },
          ]}
          tabsLabel="Staff attendance"
        />
        <div className={s.dateBar}>
          <h2>{monthName(month)}</h2>
          <Link href={monthHref(shiftMonth(month, -1))} className={nav}>
            <ChevronLeft size={16} aria-hidden /> Previous
          </Link>
          {month < thisMonth ? (
            <>
              <Link href={monthHref(shiftMonth(month, 1))} className={nav}>
                Next <ChevronRight size={16} aria-hidden />
              </Link>
              <Link href={PATH} className={nav}>
                This month
              </Link>
            </>
          ) : null}
          <span className={s.push} />
          {people.length > 0 ? (
            <>
              <PrintButton doc="staff" />
              <a href={`/staff/attendance/export?month=${month}`} className={nav}>
                <Download size={15} aria-hidden /> Download
              </a>
            </>
          ) : null}
        </div>
      </div>

      {people.length === 0 ? (
        <SkyEmpty icon={<Users size={22} />} title="Nobody to show for this month" />
      ) : (
        <section className={`${sky.card} ${sky.rise} ${st.strength} ${s.report}`}>
          <p className={st.printTitle}>
            {inst?.name ? `${inst.name} · ` : ""}Staff attendance, {monthName(month)}
            {month === thisMonth ? ` (up to ${formatIndiaDate(today)})` : ""}
          </p>
          <div className={st.scroll}>
            <table className={st.table}>
              <thead>
                <tr>
                  <th scope="col">Staff</th>
                  <th scope="col">Working days</th>
                  <th scope="col">Present</th>
                  <th scope="col">Half day</th>
                  <th scope="col">On duty</th>
                  <th scope="col">Leave</th>
                  <th scope="col">Absent</th>
                  <th scope="col">Not marked</th>
                  <th scope="col">Holidays worked</th>
                  <th scope="col">Days worked</th>
                </tr>
              </thead>
              <tbody>
                {people.map((p) => (
                  <tr key={p.staffId}>
                    <td>
                      <Link href={`/staff/attendance/${p.staffId}${q}`}>{p.name}</Link>
                      <small>
                        {p.designationTitle} · {p.employeeCode}
                      </small>
                    </td>
                    {num(p.summary.workingDays)}
                    {num(p.summary.present)}
                    {num(p.summary.halfDay)}
                    {num(p.summary.onDuty)}
                    <td className={p.summary.leave === 0 ? st.zero : undefined}>
                      {p.summary.leave}
                      {p.summary.noRequest > 0 ? (
                        <small className={s.warn}>{p.summary.noRequest} not approved</small>
                      ) : null}
                    </td>
                    {num(p.summary.absent, true)}
                    {num(p.summary.unmarked)}
                    {num(p.summary.extra)}
                    <td className={st.total}>{p.summary.worked}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </SkyPage>
  );
}
