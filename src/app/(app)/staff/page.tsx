import { and, asc, count, countDistinct, eq, gte, inArray, lte } from "drizzle-orm";
import {
  BadgeCheck,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  ListChecks,
  type LucideIcon,
  Scale,
  Settings,
  UserCheck,
  Users,
} from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { SkyBand, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { institution, staff, staffLeave } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { deptInScope, getDepartmentScope, PROFILE_EDIT_DEPARTMENT, STAFF_LEAVE_DESK } from "@/lib/department-scope";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getSelfLinks } from "@/lib/self-links";
import { ATTENDANCE_SCOPE, countUnmarked } from "@/lib/staff-attendance";
import { listStaff } from "@/lib/staff-directory";
import { countPendingVerifications } from "@/lib/staff-qualifications";

/** Staff leave still waiting for a decision. */
const LEAVE_WAITING = ["pending", "hod_approved"];

export default async function StaffHomePage() {
  const session = await requireAnyPermission([
    "staff.self.view",
    "staff.profile.view",
    "staff.leave.view",
    "staff.leave_rule.view",
    "staff.designation.view",
    "staff.attendance.view",
  ]);
  const can = (code: string) => hasPermission(session, code);
  const today = todayKolkataIso();

  const canSelf = can("staff.self.view") && (await getSelfLinks(session.userId)).staff;
  const canEdit = can("staff.profile.edit");
  // The figures are for those who run the staff office; others just get their links.
  const canDesk = hasAnyPermission(session, STAFF_LEAVE_DESK);
  const canDecide = can("staff.leave.approve") || can("staff.leave.approve_principal");
  const verifyScope = await getDepartmentScope(session, { any: "staff.profile.edit", own: PROFILE_EDIT_DEPARTMENT });
  const canVerify = verifyScope.all || verifyScope.deptIds.size > 0;

  const markScope = await getDepartmentScope(session, ATTENDANCE_SCOPE);
  const canMark = markScope.all || markScope.deptIds.size > 0;

  const [current, [waiting], [away], verifyN, [inst], toMark] = await Promise.all([
    canEdit ? listStaff().then((rows) => rows.filter((x) => x.status === "active")) : Promise.resolve([]),
    canDecide
      ? db.select({ n: count() }).from(staffLeave).where(inArray(staffLeave.status, LEAVE_WAITING))
      : Promise.resolve([{ n: 0 }]),
    canDecide
      ? db
          .select({ n: countDistinct(staffLeave.staffId) })
          .from(staffLeave)
          .innerJoin(staff, eq(staffLeave.staffId, staff.staffId))
          .where(
            and(
              eq(staffLeave.status, "approved"),
              eq(staff.status, "active"),
              lte(staffLeave.fromDate, today),
              gte(staffLeave.toDate, today),
            ),
          )
      : Promise.resolve([{ n: 0 }]),
    canVerify ? countPendingVerifications(session.userId, verifyScope.all ? undefined : verifyScope.deptIds) : Promise.resolve(0),
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
    canMark ? countUnmarked(today, session, (x) => deptInScope(markScope, x.deptId)) : Promise.resolve(0),
  ]);
  const leaveN = Number(waiting?.n ?? 0);

  // Strength: active staff by designation, in the order the designations were set up.
  const notSet = "Not set";
  const genderOf = (g: string | null) => {
    const v = (g ?? "").trim();
    return v === "Female" || v === "Male" ? v : v ? "Other" : notSet;
  };
  const genderUsed = new Set<string>(current.map((s) => genderOf(s.gender)));
  const genders = ["Female", "Male", "Other", notSet].filter((g) => g === "Female" || g === "Male" || genderUsed.has(g));
  const groups = [...new Map(current.map((s) => [s.designationId, s.designationTitle])).entries()]
    .sort((x, y) => x[0] - y[0])
    .map(([id, title]) => ({ id, title, list: current.filter((s) => s.designationId === id) }));

  const tiles: Array<{ href: string; title: string; line: string; warn?: boolean; icon: LucideIcon; show: boolean }> = [
    { href: "/staff/my-profile", title: "My Profile", line: "Your record", icon: UserCheck, show: canSelf },
    { href: "/staff/my-leave", title: "My Leave", line: "Balances and requests", icon: CalendarClock, show: canSelf },
    { href: "/staff/my-attendance", title: "My Attendance", line: "Month by month", icon: CalendarCheck, show: canSelf },
    {
      href: "/staff/directory",
      title: "Staff Directory",
      line: canEdit ? `${current.length} active` : "Names and contacts",
      icon: Users,
      show: can("staff.profile.view"),
    },
    {
      href: "/staff/verifications",
      title: "Verifications",
      line: verifyN > 0 ? `${verifyN} to check` : "Nothing to check",
      warn: verifyN > 0,
      icon: BadgeCheck,
      show: canVerify,
    },
    {
      href: "/staff/leave",
      title: "Leave Queue",
      line: !canDecide ? "Leave requests" : leaveN > 0 ? `${leaveN} waiting` : "Nothing waiting",
      warn: leaveN > 0,
      icon: ListChecks,
      show: canDesk,
    },
    {
      href: "/staff/calendar",
      title: "Leave Calendar",
      line: "Who is away, by month",
      icon: CalendarDays,
      show: can("staff.leave.calendar.view"),
    },
    {
      href: "/staff/attendance",
      title: "Staff Attendance",
      line: toMark > 0 ? `${toMark} to mark today` : "Daily register",
      warn: toMark > 0,
      icon: CalendarCheck,
      show: canMark,
    },
    {
      href: "/staff/leave-rules",
      title: "Leave Rules",
      line: "Allowances and balances",
      icon: Scale,
      show: can("staff.leave_rule.view"),
    },
    {
      href: "/staff/settings",
      title: "Designations",
      line: "Posts in the college",
      icon: Settings,
      show: can("staff.designation.view"),
    },
  ];

  const cells = (list: typeof current) => (
    <>
      <td className={st.total}>{list.length}</td>
      {genders.map((g) => {
        const n = list.filter((s) => genderOf(s.gender) === g).length;
        return (
          <td key={g} className={n === 0 ? st.zero : undefined}>
            {n}
          </td>
        );
      })}
    </>
  );

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero badge="Staff" title="Staff" />

        {canEdit ? (
          <div className={`${a.bandWrap} ${sky.rise}`}>
            <SkyBand
              label="Staff figures"
              items={[
                { label: "Active staff", value: current.length, href: "/staff/directory" },
                ...(canDecide
                  ? [
                      {
                        label: "On leave today",
                        value: Number(away?.n ?? 0),
                        href: can("staff.leave.calendar.view") ? "/staff/calendar" : undefined,
                      },
                      { label: "Leave waiting", value: leaveN, href: "/staff/leave" },
                    ]
                  : []),
                ...(canVerify ? [{ label: "To verify", value: verifyN, href: "/staff/verifications" }] : []),
                {
                  label: "Without a login",
                  value: current.filter((s) => !s.userId).length,
                  href: "/staff/directory?login=none",
                },
              ]}
            />
          </div>
        ) : null}

        <div className={`${a.tiles} ${sky.rise}`}>
          {tiles
            .filter((t) => t.show)
            .map((t) => {
              const Icon = t.icon;
              return (
                <Link key={t.href} href={t.href} className={a.tile}>
                  <span className={a.tileIcon}>
                    <Icon size={20} strokeWidth={1.9} aria-hidden />
                  </span>
                  <strong>{t.title}</strong>
                  {t.warn ? <span className={a.tileWarn}>{t.line}</span> : <small>{t.line}</small>}
                </Link>
              );
            })}
        </div>
      </div>

      {canEdit && groups.length > 0 ? (
        <section className={`${sky.card} ${sky.rise} ${st.strength}`}>
          <div className={st.head}>
            <div>
              <p className={st.printTitle}>{inst?.name ? `${inst.name} · ` : ""}Staff strength</p>
              <h2 className={st.noPrint}>Staff strength</h2>
              <small>Active staff · as on {formatIndiaDate(today)}</small>
            </div>
            <PrintButton doc="staff" />
          </div>
          <div className={st.scroll}>
            <table className={st.table}>
              <thead>
                <tr>
                  <th>Designation</th>
                  <th>Staff</th>
                  {genders.map((g) => (
                    <th key={g}>{g}</th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {groups.map((g) => (
                  <tr key={g.id}>
                    <td>{g.title}</td>
                    {cells(g.list)}
                  </tr>
                ))}
                {groups.length > 1 ? (
                  <tr className={st.grand}>
                    <td>All staff</td>
                    {cells(current)}
                  </tr>
                ) : null}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </SkyPage>
  );
}
