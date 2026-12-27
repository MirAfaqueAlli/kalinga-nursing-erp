import {
  BookOpen,
  CalendarCheck,
  CalendarClock,
  CalendarDays,
  CalendarPlus,
  ChevronRight,
  FolderOpen,
  ListChecks,
  type LucideIcon,
  PartyPopper,
  Plus,
  Table2,
  UserPlus,
} from "lucide-react";
import Link from "next/link";

import c from "@/components/academics/academics.module.css";
import a from "@/components/admissions/admissions.module.css";
import { SkyBand, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { RefreshIn } from "@/components/sky/refresh-in";
import r from "@/components/sky/rows.module.css";
import st from "@/components/students/students.module.css";
import { listCalendar } from "@/lib/academic-calendar";
import { addDaysIso, formatTimeShort, getIsoDayOfWeek, weekdayLabel } from "@/lib/academics";
import { countTeachersAway, loadAcademicsOverview, type OverviewBatch, type OverviewCourse } from "@/lib/academics-overview";
import { batchDays, minutesToChange, whenIs } from "@/lib/academics-overview-rules";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { ordinalYear } from "@/lib/batch-rules";
import { countCoversToAnswer, countCoversToArrange, COVER_PATH, coverScope, followDuties, nowIndia } from "@/lib/class-cover";
import { formatIndiaDate } from "@/lib/leave-rules";
import { PLANS_PATH } from "@/lib/lesson-plans";
import { MATERIALS_PATH, MY_MATERIALS_PATH } from "@/lib/materials";
import { getSelfLinks } from "@/lib/self-links";
import { getStudentAccess, isTeacherView } from "@/lib/student-access";
import { getStudentEnrollmentForUser } from "@/lib/student-leave";
import { getCurrentAcademicYear } from "@/lib/structure";
import { syncSubjects } from "@/lib/subjects";

const MOST_ENTRIES = 5;
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const classesText = (n: number) => plural(n, "class", "classes");

/** How every batch stands, what is on today and what is coming up. */
export default async function AcademicsHomePage() {
  const session = await requireAnyPermission([
    "academics.offering.view",
    "academics.timetable.view",
    "academics.calendar.view",
    "academics.substitution.view",
    "assignments.lesson.view",
    "student.self.view",
  ]);
  const can = (code: string) => hasPermission(session, code);
  const { date: today, time } = nowIndia();
  const [ay, self] = await Promise.all([getCurrentAcademicYear(), getSelfLinks(session.userId)]);

  const canOfferings = can("academics.offering.view");
  const canTimetable = can("academics.timetable.view");
  const canCover = can("academics.substitution.view");
  const canAttendance = ["attendance.session.view", "attendance.session.take", "attendance.report.view"].some(can);
  const cover = canCover ? await coverScope(session) : null;
  if (ay && canOfferings) await syncSubjects(ay, session.userId, today);
  // Hospital and exam duty of the coming weeks get their substitute requests here.
  if (cover?.arranges) await followDuties(session.userId);
  const isStudent = can("student.self.view") && self.student;
  const canCalendar = can("academics.calendar.view") || isStudent;
  const isOver = !!ay?.endDate && ay.endDate < today;

  const ownBatch = isStudent && !can("academics.calendar.view") ? await getStudentEnrollmentForUser(session.userId) : null;
  const [view, toArrange, toAnswer, ofYear] = await Promise.all([
    ay && (canOfferings || canTimetable) ? loadAcademicsOverview(ay, today) : Promise.resolve(null),
    cover?.arranges ? countCoversToArrange(cover.batchIds) : Promise.resolve(0),
    canCover && self.staff ? countCoversToAnswer(session.userId) : Promise.resolve(0),
    ay && canCalendar
      ? listCalendar({ from: ay.startDate ?? today, to: ay.endDate ?? today, batchId: ownBatch?.batchId })
      : Promise.resolve([]),
  ]);
  const entries = ofYear.filter((e) => e.endDate >= today);
  const noHolidays = !ofYear.some((e) => e.tone === "holiday");
  const canAddHolidays = !!ay && !isOver && can("academics.calendar.edit");

  const courses = view?.courses ?? [];
  const batches = courses.flatMap((p) => p.batches.map((b) => ({ ...b, course: p.name })));
  // What a batch still misses is for who can put it right: a teacher sees it for the batch they coordinate.
  const own = isTeacherView(session) ? (await getStudentAccess(session)).full : null;
  const mayFix = own !== null || ["academics.offering.edit", "academics.offering.department", "academics.timetable.edit"].some(can);
  const listed = !mayFix ? [] : own ? courses.map((p) => ({ ...p, batches: p.batches.filter((b) => own.has(b.batchId)) })).filter((p) => p.batches.length > 0) : courses;
  const offToday = (batchId: number) => view?.batchesOff.find((x) => x.batchId === batchId && x.sectionName === null && x.wholeDay);
  const days = batchDays(view?.classes ?? [], batches.map((b) => b.batchId), time);
  const mayArrange = (batchId: number) => !!cover?.arranges && (!cover.batchIds || cover.batchIds.includes(batchId));
  const toCover = days.reduce((n, d) => n + (mayArrange(d.batchId) ? d.toCover : 0), 0);
  const away = view && cover?.arranges ? await countTeachersAway(view.classes, today) : 0;
  // The strip has those of today; the box says what else is waiting.
  const later = Math.max(0, toArrange - toCover);

  const tiles: Array<{ href: string; title: string; line: string; warn?: boolean; icon: LucideIcon; show: boolean }> = [
    {
      href: "/academics/my-classes",
      title: "My Classes",
      line: "Your week",
      icon: CalendarCheck,
      show: canTimetable && can("staff.self.view") && self.teaches,
    },
    {
      href: "/academics/student-timetable",
      title: "My Timetable",
      line: "Your week",
      icon: CalendarClock,
      show: isStudent,
    },
    {
      href: "/academics/offerings",
      title: "Subjects & Teachers",
      line: "Who teaches what",
      icon: BookOpen,
      show: canOfferings,
    },
    {
      href: "/academics/timetable",
      title: "Timetable",
      line: "Weekly classes",
      icon: Table2,
      show: canTimetable,
    },
    {
      href: PLANS_PATH,
      title: "Lesson Plans",
      line: "What is taught and when",
      icon: ListChecks,
      show: can("assignments.lesson.view"),
    },
    {
      href: isStudent ? MY_MATERIALS_PATH : MATERIALS_PATH,
      title: "Study Materials",
      line: "Notes, slides and links",
      icon: FolderOpen,
      show: isStudent || can("assignments.material.view"),
    },
    {
      href: COVER_PATH,
      title: "Substitute Teachers",
      line:
        toAnswer > 0 ? `${toAnswer} to answer` : later > 0 ? `${later} to arrange for later` : "When a teacher is away",
      warn: toAnswer > 0 || later > 0,
      icon: UserPlus,
      show: canCover,
    },
    {
      href: "/academics/calendar",
      title: "Academic Calendar",
      line: "Holidays, exams and events",
      icon: CalendarDays,
      show: canCalendar,
    },
  ];

  const subjectsHref = (b: OverviewBatch) => `/academics/offerings?batchId=${b.batchId}`;
  const timetableHref = (b: OverviewBatch) => `/academics/timetable?view=batch&batchId=${b.batchId}`;

  /** What is wrong in amber, or `fine` when nothing is; both open the batch on the page where it is put right. */
  const cell = (href: string, problems: Array<string | null>, fine: string) => {
    const list = problems.filter((x) => x !== null);
    return (
      <Link href={href} className={list.length > 0 ? c.fix : c.fine}>
        {list.length > 0 ? list.map((x) => <span key={x}>{x}</span>) : fine}
      </Link>
    );
  };
  const batchRow = (course: string, b: OverviewBatch) => {
    const day = days.find((d) => d.batchId === b.batchId);
    return (
      <tr key={b.batchId}>
        <td>
          <strong>
            {course}
            {b.yearNo ? `, ${ordinalYear(b.yearNo)}` : ""}
          </strong>
          <small>{b.name}</small>
        </td>
        {canOfferings ? (
          <>
            <td data-label="Subjects">
              {b.subjects > 0 ? b.subjects : cell(subjectsHref(b), ["None yet"], "")}
            </td>
            <td data-label="Teachers">
              {b.subjects > 0
                ? cell(subjectsHref(b), [b.teachersMissing > 0 ? `Missing in ${b.teachersMissing}` : null], "All assigned")
                : "–"}
            </td>
          </>
        ) : null}
        {canTimetable ? (
          <>
            <td data-label="Timetable">
              {b.subjects === 0 && b.weekly === 0
                ? "–"
                : cell(
                    timetableHref(b),
                    [
                      b.noTimetable ? "Not made yet" : null,
                      b.withoutClasses > 0 && !b.noTimetable
                        ? `${plural(b.withoutClasses, "subject has", "subjects have")} no classes`
                        : null,
                      b.withoutTeacher > 0 ? `${classesText(b.withoutTeacher)} without a teacher` : null,
                    ],
                    `${classesText(b.weekly)} a week`,
                  )}
            </td>
            <td data-label="Today">{view?.holiday || offToday(b.batchId) ? (view?.holiday ? "Holiday" : "No classes") : day ? classesText(day.held) : "No classes"}</td>
          </>
        ) : null}
      </tr>
    );
  };
  const columns = (canOfferings ? 2 : 0) + (canTimetable ? 2 : 0);
  const courseRows = (p: OverviewCourse) =>
    p.batches.length > 0 ? (
      p.batches.map((b) => batchRow(p.name, b))
    ) : (
      <tr key={`p${p.programmeId}`}>
        <td>
          <strong>{p.name}</strong>
        </td>
        <td colSpan={columns} className={c.noBatchYet}>
          <span>{isOver ? "No batch" : "No batch yet"}</span>
          {!isOver && can("student.batch.add") ? (
            <Link href="/admissions/batches" className={c.fine}>
              <Plus size={14} aria-hidden /> Create a batch
            </Link>
          ) : null}
        </td>
      </tr>
    );

  type Today = (typeof days)[number];
  const classRow = (x: Today["classes"][number]) => {
    const when = whenIs(x, time);
    return (
      <li key={x.slotId} className={`${r.row} ${c.classRow} ${when === "over" ? c.isOver : ""}`}>
        <div className={r.who}>
          <span className={c.time}>
            {formatTimeShort(x.startTime)}–{formatTimeShort(x.endTime)}
          </span>
          <div className={st.cellText}>
            <span className={r.name}>{x.courseTitle}</span>
            {x.sectionName ? <span className={r.sub}>Section {x.sectionName}</span> : null}
          </div>
        </div>
        <div className={`${r.mid} ${a.mid}`}>
          {x.isNotHeld ? (
            <span className={`${sky.pill} ${sky.pillRed}`}>Not held</span>
          ) : x.needsCover ? (
            <>
              <span>{x.originalStaffName}</span>
              <span className={`${sky.pill} ${sky.pillAmber}`}>Away, needs a substitute</span>
            </>
          ) : x.effectiveStaffId === null ? (
            <span className={`${sky.pill} ${sky.pillAmber}`}>No teacher</span>
          ) : (
            <>
              <span>{x.effectiveStaffName}</span>
              {x.teacherLeft ? <span className={`${sky.pill} ${sky.pillAmber}`}>Left the college</span> : null}
              {x.covered ? <span className={`${sky.pill} ${sky.pillSky}`}>Substitute</span> : null}
            </>
          )}
          {when === "now" && !x.isNotHeld ? <span className={`${sky.pill} ${sky.pillGreen}`}>On now</span> : null}
          {canAttendance && !x.isNotHeld && (x.attendanceTaken || when === "over") ? (
            <Link href="/attendance/classes" className={`${sky.pill} ${c.still} ${x.attendanceTaken ? sky.pillGreen : sky.pillAmber}`}>
              {x.attendanceTaken ? "Attendance taken" : "Attendance not taken"}
            </Link>
          ) : null}
        </div>
      </li>
    );
  };
  const titles = (list: Today["classes"]) => [...new Set(list.map((x) => x.courseTitle))].join(", ");
  const batchDay = (d: Today) => {
    const b = batches.find((x) => x.batchId === d.batchId);
    return (
      <details key={d.batchId} className={c.batchDay} open={days.length === 1}>
        <summary>
          <ChevronRight size={17} aria-hidden />
          <span>
            <strong>{b ? `${b.course}${b.yearNo ? `, ${ordinalYear(b.yearNo)}` : ""}` : d.classes[0].batchName}</strong>
            <small>
              {classesText(d.held)}
              {d.notHeld > 0 ? `, ${d.notHeld} not held` : ""}
            </small>
          </span>
          <span className={c.batchNow}>
            {d.now.length > 0 ? (
              <span>
                <b>On now:</b> {titles(d.now)}
              </span>
            ) : d.next.length > 0 ? (
              <span>
                Next at {formatTimeShort(d.next[0].startTime)}: {titles(d.next)}
              </span>
            ) : d.held > 0 ? (
              <span>Over for today</span>
            ) : null}
            {d.toCover > 0 ? (
              <span className={`${sky.pill} ${sky.pillAmber}`}>
                {d.toCover} {d.toCover === 1 ? "needs" : "need"} a substitute
              </span>
            ) : null}
            {canAttendance && d.withoutAttendance > 0 ? (
              <span className={`${sky.pill} ${sky.pillAmber}`}>{d.withoutAttendance} without attendance</span>
            ) : null}
            {d.withoutTeacher > 0 ? (
              <span className={`${sky.pill} ${sky.pillAmber}`}>{d.withoutTeacher} without a teacher</span>
            ) : null}
          </span>
        </summary>
        <ul className={r.list}>{d.classes.map(classRow)}</ul>
      </details>
    );
  };

  return (
    <SkyPage>
      <SkyHero badge="Academics" badgeText={ay?.label ?? "No academic year yet"} title="Academics" />

      {view && canTimetable ? (
        <div className={`${a.bandWrap} ${sky.rise}`}>
          <SkyBand
            label="Today"
            items={[
              { label: "Classes today", value: days.reduce((n, d) => n + d.held, 0), href: "#today" },
              { label: "On now", value: days.reduce((n, d) => n + d.now.length, 0), href: "#today" },
              ...(cover?.arranges
                ? [
                    { label: "Teachers away", value: away, href: COVER_PATH },
                    { label: "Need a substitute", value: toCover, href: COVER_PATH },
                  ]
                : []),
            ]}
          />
          <RefreshIn minutes={minutesToChange(view.classes, time)} at={`${today} ${time}`} />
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

      {view && mayFix && (!own || listed.length > 0) ? (
        <section className={`${sky.card} ${sky.rise} ${c.batches}`}>
          <div className={st.head}>
            <h2>Batches</h2>
          </div>
          {courses.length === 0 ? (
            <SkyEmpty icon={<BookOpen size={22} aria-hidden />} title="Add a course first" />
          ) : (
            <div className={sky.tableWrap}>
              <table className={`${sky.table} ${c.batchTable}`}>
                <thead>
                  <tr>
                    <th>Batch</th>
                    {canOfferings ? (
                      <>
                        <th>Subjects</th>
                        <th>Teachers</th>
                      </>
                    ) : null}
                    {canTimetable ? (
                      <>
                        <th>Timetable</th>
                        <th>Today</th>
                      </>
                    ) : null}
                  </tr>
                </thead>
                <tbody>{listed.map(courseRows)}</tbody>
              </table>
            </div>
          )}
        </section>
      ) : !ay && (canOfferings || canTimetable) ? (
        <section className={`${sky.card} ${sky.rise} ${c.batches}`}>
          <SkyEmpty
            icon={<CalendarDays size={22} aria-hidden />}
            title="Add an academic year first"
            action={
              can("core.academic-year.view") ? (
                <Link href="/core/academic-years" className={`${sky.button} ${sky.primary}`}>
                  Academic Years
                </Link>
              ) : undefined
            }
          />
        </section>
      ) : null}

      <div className={c.two}>
        {view && canTimetable ? (
          <section id="today" className={`${sky.card} ${sky.rise} ${c.today}`}>
            <div className={st.head}>
              <div>
                <h2>Classes today</h2>
                <small>
                  {weekdayLabel(getIsoDayOfWeek(today))}, {formatIndiaDate(today)}
                </small>
              </div>
            </div>
            {view.holiday ? (
              <p className={c.nothing}>
                <PartyPopper size={18} aria-hidden /> No classes: {view.holiday}
              </p>
            ) : days.length === 0 && view.batchesOff.length === 0 ? (
              <p className={c.nothing}>
                <CalendarCheck size={18} aria-hidden /> No classes today
              </p>
            ) : (
              <>
                {days.map(batchDay)}
                {view.batchesOff.map((x) => (
                  <p key={`${x.batchId} ${x.sectionName ?? ""} ${x.title}`} className={c.nothing}>
                    <span>
                      <strong>
                        {x.batchName}
                        {x.sectionName ? `, Section ${x.sectionName}` : ""}:
                      </strong>{" "}
                      no classes ({x.title})
                    </span>
                  </p>
                ))}
              </>
            )}
          </section>
        ) : null}

        {ay && canCalendar ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={st.head}>
              <h2>Coming up</h2>
              <Link href="/academics/calendar?view=year" className={st.link}>
                Whole year
              </Link>
            </div>
            {entries.length > 0 ? (
              <ul className={r.list}>
                {entries.slice(0, MOST_ENTRIES).map((e) => {
                  const start = e.startDate > today ? e.startDate : today;
                  const when =
                    e.startDate <= today
                      ? e.endDate > today
                        ? `Until ${formatIndiaDate(e.endDate)}`
                        : "Today"
                      : e.startDate === addDaysIso(today, 1)
                        ? "Tomorrow"
                        : formatIndiaDate(e.startDate);
                  return (
                    <li key={e.key} className={`${r.row} ${c.nextRow}`}>
                      <div className={r.who}>
                        <span className={`${r.code} ${c.day} ${c[e.tone]}`} aria-hidden>
                          <b>{Number(start.slice(8))}</b>
                          <small>{weekdayLabel(getIsoDayOfWeek(start)).slice(0, 3)}</small>
                        </span>
                        <div className={st.cellText}>
                          <span className={r.name}>{e.title}</span>
                          <span className={r.sub}>
                            {when}
                            {e.batches.length > 0
                              ? ` · ${e.batches.length === 1 ? e.batches[0].name : `${e.batches.length} batches`}`
                              : ""}
                          </span>
                        </div>
                      </div>
                      <span className={`${sky.pill} ${c.chip} ${c[e.tone]}`}>{e.typeLabel}</span>
                    </li>
                  );
                })}
              </ul>
            ) : null}
            {entries.length === 0 || noHolidays ? (
              <div className={c.nothing}>
                <span>{noHolidays ? "No holidays entered yet" : "Nothing more this year"}</span>
                {noHolidays && canAddHolidays ? (
                  <Link href="/academics/calendar?view=year" className={`${sky.button} ${sky.primary} ${sky.small}`}>
                    <CalendarPlus size={15} aria-hidden /> Add holidays
                  </Link>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}
      </div>
    </SkyPage>
  );
}
