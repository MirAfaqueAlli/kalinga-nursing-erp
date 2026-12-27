import { ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { SkyBand, sky } from "@/components/sky/kit";
import { dayResult, markLabel, monthName, shiftMonth } from "@/lib/staff-attendance-rules";
import type { PersonMonth } from "@/lib/staff-attendance";
import { getIsoDayOfWeek } from "@/lib/timetable-rules";

import s from "./attendance.module.css";
import c from "./staff.module.css";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const PILL: Record<string, string> = {
  present: sky.pillGreen,
  half_day: sky.pillSky,
  on_duty: sky.pillSky,
  leave: sky.pillAmber,
  absent: sky.pillRed,
};

/** One person's month: figures, then a Monday-first calendar (a list on phones). */
export function AttendanceMonth({
  person,
  month,
  today,
  path,
}: {
  person: PersonMonth;
  month: string;
  today: string;
  path: string;
}) {
  const thisMonth = today.slice(0, 7);
  const nav = `${sky.button} ${sky.ghost} ${sky.small}`;
  const href = (m: string) => (m === thisMonth ? path : `${path}?month=${m}`);
  const x = person.summary;
  const blanks = getIsoDayOfWeek(person.days[0].date) - 1;
  const tail = (7 - ((blanks + person.days.length) % 7)) % 7;

  return (
    <>
      <div className={s.dateBar}>
        <h2>{monthName(month)}</h2>
        <Link href={href(shiftMonth(month, -1))} className={nav}>
          <ChevronLeft size={16} aria-hidden /> Previous
        </Link>
        {month < thisMonth ? (
          <>
            <Link href={href(shiftMonth(month, 1))} className={nav}>
              Next <ChevronRight size={16} aria-hidden />
            </Link>
            <Link href={path} className={nav}>
              This month
            </Link>
          </>
        ) : null}
      </div>

      <div className={`${a.bandWrap} ${s.figures} ${sky.rise}`}>
        <SkyBand
          label="Figures for the month"
          items={[
            { label: "Working days", value: x.workingDays },
            { label: "Days worked", value: x.worked },
            { label: "Leave", value: x.leave },
            { label: "Absent", value: x.absent },
            ...(x.extra > 0 ? [{ label: "Holidays worked", value: x.extra }] : []),
            ...(x.unmarked > 0 ? [{ label: "Not marked", value: x.unmarked }] : []),
          ]}
        />
      </div>

      <section className={`${sky.card} ${sky.rise} ${c.cal}`}>
        <div className={c.calHead} aria-hidden>
          {WEEKDAYS.map((d) => (
            <span key={d}>{d}</span>
          ))}
        </div>
        <ol className={c.calGrid}>
          {Array.from({ length: blanks }, (_, i) => (
            <li key={`b${i}`} className={c.calBlank} aria-hidden />
          ))}
          {person.days.map((d) => {
            const res = dayResult(d);
            // Approved leave still to come shows; nothing else does.
            const shown = d.outside ? (d.leave === "full" && !d.dayOff ? "leave" : null) : res;
            const times = d.inTime ? `${d.inTime}${d.outTime ? ` to ${d.outTime}` : ""}` : null;
            const pill = shown && shown !== "off" && shown !== "unmarked" ? shown : null;
            return (
              <li
                key={d.date}
                className={`${c.calDay} ${d.dayOff ? c.calOff : ""} ${d.date === today ? c.calToday : ""} ${
                  d.outside && !pill ? s.ahead : ""
                } ${!pill && d.offName !== null && d.offName === "Sunday" ? c.calQuiet : ""} ${
                  d.outside && !pill && !d.offName ? c.calQuiet : ""
                }`}
              >
                <span className={c.calNum}>
                  <b>{Number(d.date.slice(8))}</b> <i>{WEEKDAYS[getIsoDayOfWeek(d.date) - 1]}</i>
                </span>
                {d.offName && d.offName !== "Sunday" ? <span className={c.calHoliday}>{d.offName}</span> : null}
                {pill ? <span className={`${sky.pill} ${PILL[pill]} ${s.dayMark}`}>{markLabel(pill)}</span> : null}
                {shown === "unmarked" ? <span className={s.dayNote}>Not marked</span> : null}
                {times ? <span className={s.dayNote}>{times}</span> : null}
                {d.leaveName && pill ? (
                  <span className={s.dayNote}>{d.leaveName}</span>
                ) : null}
                {pill === "leave" && !d.leaveName ? <span className={s.dayNote}>Not approved</span> : null}
              </li>
            );
          })}
          {Array.from({ length: tail }, (_, i) => (
            <li key={`t${i}`} className={c.calBlank} aria-hidden />
          ))}
        </ol>
      </section>
    </>
  );
}
