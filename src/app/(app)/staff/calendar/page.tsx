import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import { SkyHero, SkyPage, sky } from "@/components/sky/kit";
import s from "@/components/staff/staff.module.css";
import { requirePermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { daysOffBetween } from "@/lib/days-off";
import { STAFF_LEAVE_DESK } from "@/lib/department-scope";
import { getDepartmentLeaveCalendar, todayKolkataIso } from "@/lib/leave";
import { monthName, shiftMonth } from "@/lib/staff-attendance-rules";
import { getIsoDayOfWeek } from "@/lib/timetable-rules";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const MOST_SHOWN = 4;

export default async function LeaveCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string }>;
}) {
  const session = await requirePermission("staff.leave.calendar.view");
  const { month: raw } = await searchParams;
  const today = todayKolkataIso();
  const month = raw && /^20\d{2}-(0[1-9]|1[0-2])$/.test(raw) ? raw : today.slice(0, 7);

  // Colleagues see who is away; the kind of leave and what is still waiting are the office's.
  const isDesk = hasAnyPermission(session, STAFF_LEAVE_DESK);
  const calendar = await getDepartmentLeaveCalendar({ month });
  const holidays = await daysOffBetween(calendar.monthStart, calendar.monthEnd, "staff");
  const entries = calendar.entries.filter((e) => isDesk || e.status === "approved");

  const days = Array.from({ length: calendar.daysInMonth }, (_, i) => {
    const iso = `${month}-${String(i + 1).padStart(2, "0")}`;
    const dow = getIsoDayOfWeek(iso);
    return {
      iso,
      n: i + 1,
      dow,
      off: dow === 7 || holidays.has(iso),
      holiday: holidays.get(iso) ?? null,
      away: entries.filter((e) => e.fromDate <= iso && iso <= e.toDate),
    };
  });
  const blanks = days[0].dow - 1;
  const tail = (7 - ((blanks + days.length) % 7)) % 7;
  const people = new Set(entries.filter((e) => e.status === "approved").map((e) => e.staffId)).size;

  const nav = `${sky.button} ${sky.ghost} ${sky.small}`;
  const monthHref = (m: string) => (m === today.slice(0, 7) ? "/staff/calendar" : `/staff/calendar?month=${m}`);

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/staff" }}
        badge="Staff"
        badgeText={people > 0 ? `${people} away this month` : "Nobody away this month"}
        title="Leave Calendar"
      />

      <div className={s.calBar}>
        <h2>{monthName(month)}</h2>
        <nav aria-label="Month">
          <Link href={monthHref(shiftMonth(month, -1))} className={nav}>
            <ChevronLeft size={16} aria-hidden /> Previous
          </Link>
          {month !== today.slice(0, 7) ? (
            <Link href="/staff/calendar" className={nav}>
              This month
            </Link>
          ) : null}
          <Link href={monthHref(shiftMonth(month, 1))} className={nav}>
            Next <ChevronRight size={16} aria-hidden />
          </Link>
        </nav>
        <ul className={s.calKey}>
          <li className={s.keyApproved}>Approved</li>
          {isDesk ? <li className={s.keyWaiting}>Waiting</li> : null}
          <li className={s.keyHoliday}>Sunday or holiday</li>
        </ul>
      </div>

      <section className={`${sky.card} ${sky.rise} ${s.cal}`}>
        <div className={s.calHead} aria-hidden>
          {WEEKDAYS.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <ol className={s.calGrid}>
          {Array.from({ length: blanks }, (_, i) => (
            <li key={`b${i}`} className={s.calBlank} aria-hidden />
          ))}
          {days.map((d) => (
            <li
              key={d.iso}
              className={`${s.calDay} ${d.off ? s.calOff : ""} ${d.iso === today ? s.calToday : ""} ${
                d.away.length === 0 && !d.holiday ? s.calQuiet : ""
              }`}
            >
              <span className={s.calNum}>
                <b>{d.n}</b> <i>{WEEKDAYS[d.dow - 1]}</i>
              </span>
              {d.holiday ? <span className={s.calHoliday}>{d.holiday}</span> : null}
              {d.away.slice(0, MOST_SHOWN).map((e) => {
                const look = `${s.calChip} ${e.status === "approved" ? "" : s.calWaiting}`;
                const half = e.halfDay ? (e.halfDaySlot === "second_half" ? "second half" : "first half") : null;
                const body = (
                  <>
                    <strong>{e.staffName}</strong>
                    {isDesk || half ? (
                      <small>{[isDesk ? e.leaveTypeName : null, half].filter(Boolean).join(", ")}</small>
                    ) : null}
                  </>
                );
                return isDesk ? (
                  <Link
                    key={e.leaveId}
                    href={`/staff/leave?status=${e.status === "approved" ? "approved" : "waiting"}&q=${encodeURIComponent(e.employeeCode)}`}
                    className={look}
                  >
                    {body}
                  </Link>
                ) : (
                  <span key={e.leaveId} className={look}>
                    {body}
                  </span>
                );
              })}
              {d.away.length > MOST_SHOWN ? (
                <span className={s.calMore} title={d.away.slice(MOST_SHOWN).map((e) => e.staffName).join(", ")}>
                  +{d.away.length - MOST_SHOWN} more
                </span>
              ) : null}
            </li>
          ))}
          {Array.from({ length: tail }, (_, i) => (
            <li key={`t${i}`} className={s.calBlank} aria-hidden />
          ))}
        </ol>
      </section>
    </SkyPage>
  );
}
