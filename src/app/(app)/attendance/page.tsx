import { BellRing, BookOpenCheck, CalendarCheck, CalendarDays, ClipboardCheck, ListChecks, TriangleAlert, Users, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import c from "@/components/academics/academics.module.css";
import a from "@/components/admissions/admissions.module.css";
import t from "@/components/attendance/attendance.module.css";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { RefreshIn } from "@/components/sky/refresh-in";
import r from "@/components/sky/rows.module.css";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { minutesToChange } from "@/lib/academics-overview-rules";
import { getShortageList, listAttendanceFilterOptions, summarizeBatches } from "@/lib/attendance";
import {
  ATTENDANCE_REPORT,
  attendanceViewer,
  CLASSES_PATH,
  dayPath,
  getAbsentDaysAlert,
  listLongAbsent,
  listNotTaken,
  listTeachersToRemind,
  loadAttendanceDay,
  longDate,
  studentPath,
  type DayClass,
} from "@/lib/attendance-day";
import { countAbsentAllDay } from "@/lib/attendance-day-rules";
import { RECORDS_PATH } from "@/lib/attendance-records";
import { requireAnyPermission } from "@/lib/auth";
import { getReportScope } from "@/lib/low-attendance";
import { hasPermission } from "@/lib/auth/can";
import { nowIndia } from "@/lib/class-cover";
import { TAKEN_PATH } from "@/lib/classes-taken";
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";
import { ATTENDANCE_TAKE_ANY } from "@/lib/teaching-access";

import { remindTeachersAction } from "./day-actions";

/** Earlier days shown before "more". */
const MOST_DAYS = 6;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const classesText = (n: number) => plural(n, "class", "classes");
const held = (list: readonly DayClass[]) => list.filter((x) => x.state !== "not_held");
const taken = (list: readonly DayClass[]) => list.filter((x) => x.state === "taken");
const waiting = (list: readonly DayClass[]) => list.filter((x) => x.state === "not_taken");

/** Attendance today, how each batch stands, what was forgotten and who stays away. */
export default async function AttendanceOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([
    "attendance.session.view",
    "attendance.session.take",
    ...ATTENDANCE_REPORT,
    "student.self.view",
  ]);
  const can = (code: string) => hasPermission(session, code);
  const canReport = ATTENDANCE_REPORT.some(can);
  if (!canReport && !can("attendance.session.view") && !can("attendance.session.take")) redirect("/attendance/my");
  const sp = await searchParams;
  // The day used to be here.
  if (sp.date && isValidIsoDate(sp.date)) redirect(dayPath(sp.date));

  const now = nowIndia();
  const { date: today } = now;
  const [viewer, report] = await Promise.all([attendanceViewer(session), canReport ? getReportScope(session) : null]);
  // A teacher's own classes, and below them the batches they teach.
  const mine = !viewer.seesAll || viewer.teaches;
  const only = (x: { offeringId: number; staffIds: ReadonlyArray<number | null> }) => !mine || viewer.isOwn(x);

  const [day, notTaken, absentDays, options, everyone] = await Promise.all([
    loadAttendanceDay(today, now),
    listNotTaken(now, only),
    getAbsentDaysAlert(),
    canReport ? listAttendanceFilterOptions() : null,
    report ? getShortageList({ includeAll: true, batchIds: report.batchIds }) : null,
  ]);
  const [remind, longAbsent] = await Promise.all([
    !mine && can(ATTENDANCE_TAKE_ANY) && notTaken.length > 0 ? listTeachersToRemind(notTaken) : null,
    report ? listLongAbsent(today, absentDays, report.batchIds) : null,
  ]);

  const classes = day.classes.filter(only);
  const earlier = notTaken.filter((x) => x.date < today);
  const missed = [...new Set(earlier.map((x) => x.date))].map((date) => ({
    date,
    classes: earlier.filter((x) => x.date === date).length,
  }));
  const standing = new Map(summarizeBatches(everyone?.students ?? []).map((b) => [b.batchId, b]));
  const batches = (options?.batches ?? []).filter(
    (b) => report?.sees(b.batchId) && (!b.passedOut || standing.has(b.batchId)),
  );
  const low = [...standing.values()].reduce((n, b) => n + b.low, 0);

  const tiles: Array<{ href: string; title: string; line: string; warn?: boolean; icon: LucideIcon; show: boolean }> = [
    { href: CLASSES_PATH, title: "Class Attendance", line: "The classes of a day", icon: ClipboardCheck, show: true },
    { href: TAKEN_PATH, title: "Classes Taken", line: "Teachers and what they taught", icon: BookOpenCheck, show: true },
    {
      href: RECORDS_PATH,
      title: "Attendance Records",
      line: "Every student, all classes",
      icon: ListChecks,
      show: canReport,
    },
    {
      href: "/attendance/shortage",
      title: "Low Attendance",
      line: low > 0 ? plural(low, "student") : "Nobody is low",
      warn: low > 0,
      icon: TriangleAlert,
      show: canReport,
    },
    {
      href: "/attendance/register",
      title: "Monthly Register",
      line: "One batch, one month",
      icon: CalendarDays,
      show: canReport,
    },
  ];

  const todayOf = (batchId: number) => {
    if (day.holiday) return "Holiday";
    const list = day.classes.filter((x) => x.batchId === batchId);
    if (list.length === 0) return day.batchesOff.find((x) => x.batchId === batchId)?.title ?? "No classes";
    return (
      <Link
        href={`${CLASSES_PATH}?${new URLSearchParams({ ...(viewer.teaches ? { view: "all" } : {}), batchId: String(batchId) })}`}
        className={waiting(list).length > 0 ? c.fix : c.fine}
      >
        {held(list).length === 0 ? "Not held" : `${taken(list).length} of ${held(list).length} taken`}
      </Link>
    );
  };
  const dayLine = (x: (typeof missed)[number]) => (
    <li key={x.date}>
      <Link href={dayPath(x.date)}>
        <span>{longDate(x.date)}</span>
        <b>{classesText(x.classes)}</b>
      </Link>
    </li>
  );

  const absentToday = taken(classes).length > 0 ? countAbsentAllDay(taken(classes)) : null;

  return (
    <SkyPage>
      <SkyHero badge="Attendance" badgeText={longDate(today)} title="Attendance" />
      <SkyBanner tone="ok" message={sp.notice} />

      <div className={`${a.bandWrap} ${sky.rise}`}>
        <SkyBand
          label="Today"
          items={[
            { label: mine ? "My classes today" : "Classes today", value: held(classes).length, href: CLASSES_PATH },
            { label: "Taken", value: taken(classes).length, href: CLASSES_PATH },
            { label: "Not taken", value: waiting(classes).length, href: CLASSES_PATH },
            {
              label: absentToday === 1 ? "Student absent" : "Students absent",
              value: absentToday ?? "–",
              href: CLASSES_PATH,
            },
          ]}
        />
        <RefreshIn
          minutes={minutesToChange(
            classes.flatMap((x) => (x.startTime && x.endTime ? [{ startTime: x.startTime, endTime: x.endTime }] : [])),
            now.time,
          )}
          at={`${today} ${now.time}`}
        />
      </div>

      <div className={`${a.tiles} ${t.tiles} ${sky.rise}`}>
        {tiles
          .filter((x) => x.show)
          .map((x) => {
            const Icon = x.icon;
            return (
              <Link key={x.href} href={x.href} className={a.tile}>
                <span className={a.tileIcon}>
                  <Icon size={20} strokeWidth={1.9} aria-hidden />
                </span>
                <strong>{x.title}</strong>
                {x.warn ? <span className={a.tileWarn}>{x.line}</span> : <small>{x.line}</small>}
              </Link>
            );
          })}
      </div>

      {canReport ? (
        <section className={`${sky.card} ${sky.rise} ${c.batches}`}>
          <div className={`${st.head} ${t.batchesHead}`}>
            <h2>Batches</h2>
            {batches.length > 0 ? <LeaveFilter action={RECORDS_PATH} hidden={{}} q="" searchPlaceholder="Find a student" selects={[]} clearHref={null} /> : null}
          </div>
          {batches.length === 0 ? (
            <SkyEmpty icon={<Users size={22} aria-hidden />} title="No batch yet" />
          ) : (
            <div className={sky.tableWrap}>
              <table className={`${sky.table} ${c.batchTable}`}>
                <thead>
                  <tr>
                    <th>Batch</th>
                    <th>Students</th>
                    <th>Today</th>
                    <th>Average</th>
                    <th>Low</th>
                  </tr>
                </thead>
                <tbody>
                  {batches.map((b) => {
                    const own = standing.get(b.batchId);
                    return (
                      <tr key={b.batchId}>
                        <td>
                          <strong>{b.name}</strong>
                          <small>{b.programmeName}</small>
                        </td>
                        <td data-label="Students">
                          {own ? (
                            <Link href={`${RECORDS_PATH}?batchId=${b.batchId}`} className={c.fine}>
                              {own.students}
                            </Link>
                          ) : (
                            "None yet"
                          )}
                        </td>
                        <td data-label="Today">{todayOf(b.batchId)}</td>
                        <td data-label="Average">
                          {own && own.average !== null ? (
                            <Link href={`${RECORDS_PATH}?batchId=${b.batchId}`} className={c.fine}>
                              {own.average}%
                            </Link>
                          ) : (
                            "–"
                          )}
                        </td>
                        <td data-label="Low">
                          {own && own.average !== null ? (
                            <Link href={`/attendance/shortage?batchId=${b.batchId}`} className={own.low > 0 ? c.fix : c.fine}>
                              {own.low}
                            </Link>
                          ) : (
                            "–"
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </section>
      ) : null}

      <div className={t.two}>
        <section className={`${sky.card} ${sky.rise}`}>
          <div className={st.head}>
            <h2>Not taken on earlier days</h2>
            {remind && remind.teachers.length > 0 ? (
              <SkyDialogButton
                label="Remind teachers"
                icon={<BellRing size={15} aria-hidden />}
                className={`${sky.button} ${sky.ghost} ${sky.small}`}
                title="Remind teachers"
              >
                <KeepForm action={remindTeachersAction} className={r.dialogForm} submitLabel="Send reminder" pendingLabel="Sending…">
                  <ul className={t.away}>
                    {remind.teachers.map((x) => (
                      <li key={x.staffId}>
                        <label className={sky.check}>
                          <input
                            type="checkbox"
                            name="staffId"
                            value={x.staffId}
                            defaultChecked={x.userId !== null}
                            disabled={x.userId === null}
                          />
                          <span>
                            {x.name}
                            <small>{x.userId === null ? "Has no login" : `Since ${formatIndiaDate(x.oldest)}`}</small>
                          </span>
                        </label>
                        <b>{classesText(x.classes)}</b>
                      </li>
                    ))}
                  </ul>
                  {remind.withoutTeacher > 0 ? (
                    <p className={r.note}>{classesText(remind.withoutTeacher)} without a teacher, so nobody can be reminded.</p>
                  ) : null}
                </KeepForm>
              </SkyDialogButton>
            ) : null}
          </div>
          {missed.length === 0 ? (
            <p className={c.nothing}>
              <CalendarCheck size={18} aria-hidden /> Nothing is missing
            </p>
          ) : (
            <>
              <ul className={t.short}>{missed.slice(0, MOST_DAYS).map(dayLine)}</ul>
              {missed.length > MOST_DAYS ? (
                <details className={t.more}>
                  <summary>{plural(missed.length - MOST_DAYS, "more day")}</summary>
                  <ul className={t.short}>{missed.slice(MOST_DAYS).map(dayLine)}</ul>
                </details>
              ) : null}
            </>
          )}
        </section>

        {longAbsent ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={st.head}>
              <h2>Absent {absentDays === 1 ? "on the last day" : `${absentDays} days in a row or more`}</h2>
              {can("core.setting.edit") ? (
                <Link href="/core/settings?group=attendance" className={st.link}>
                  Change days
                </Link>
              ) : null}
            </div>
            {longAbsent.length === 0 ? (
              <p className={c.nothing}>Nobody</p>
            ) : (
              <ul className={`${t.short} ${t.scrolls}`}>
                {longAbsent.map((x) => (
                  <li key={x.enrollmentId}>
                    <Link href={studentPath(x.enrollmentId)}>
                      <span>
                        {x.name}
                        <small>
                          {x.batchName} · since {formatIndiaDate(x.since)}
                        </small>
                      </span>
                      <b>{plural(x.days, "day")}</b>
                    </Link>
                  </li>
                ))}
              </ul>
            )}
          </section>
        ) : null}
      </div>
    </SkyPage>
  );
}
