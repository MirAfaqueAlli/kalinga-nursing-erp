import { asc } from "drizzle-orm";
import { CalendarDays, CalendarPlus, ChevronLeft, ChevronRight, Pencil, Plus } from "lucide-react";
import Link from "next/link";

import c from "@/components/academics/academics.module.css";
import { EntryForm, HolidaysForm } from "@/components/academics/calendar-forms";
import { MonthCalendar, type CalendarItem } from "@/components/academics/month-calendar";
import a from "@/components/admissions/admissions.module.css";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Toggle } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import s from "@/components/staff/staff.module.css";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { institution } from "@/db/schema";
import { listCalendar, listCalendarBatches, listYearSpans, type CalendarEntry } from "@/lib/academic-calendar";
import { EXAMS_KIND, monthsOf, usualHolidays, type EventTone } from "@/lib/academic-calendar-rules";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { formatIndiaDate, inclusiveCalendarDays, todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { monthName, shiftMonth } from "@/lib/staff-attendance-rules";
import { getStudentEnrollmentForUser } from "@/lib/student-leave";
import { getIsoDayOfWeek } from "@/lib/timetable-rules";

import { addHolidays, saveCalendarEvent, toggleCalendarEventActive } from "../calendar-actions";
import { getStudentAccess, isTeacherView, seenBatchIds } from "@/lib/student-access";

const HOME = "/academics/calendar";
const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

const KEY: Array<{ tone: EventTone; label: string }> = [
  { tone: "holiday", label: "Holiday" },
  { tone: "vacation", label: "Vacation" },
  { tone: "exam", label: "Exams" },
  { tone: "event", label: "Event" },
];

export default async function AcademicCalendarPage({
  searchParams,
}: {
  searchParams: Promise<{
    view?: string;
    month?: string;
    ayId?: string;
    type?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  // Students read it too: holidays and exam dates concern them.
  const session = await requireAnyPermission(["academics.calendar.view", "student.self.view"]);
  const sp = await searchParams;
  const canEdit = hasPermission(session, "academics.calendar.edit");
  const forStaff = hasPermission(session, "academics.calendar.view");
  const today = todayKolkataIso();
  const thisMonth = today.slice(0, 7);
  const byYear = sp.view === "year";

  const opensExams = hasAnyPermission(session, [
    "exams.exam.view",
    "exams.exam.manage",
    "exams.result.view",
    "exams.result.publish",
    "exams.hallticket.manage",
    "exams.mark.manage",
  ]);

  // A teacher opens the exams of their own batches.
  const seen = isTeacherView(session) ? seenBatchIds(await getStudentAccess(session)) : null;
  const canOpenExam = (e: CalendarEntry) => e.examId !== null && opensExams && (!seen || e.batches.some((b) => seen.includes(b.batchId)));

  const [years, allTypes, batches, own, [inst]] = await Promise.all([
    listYearSpans(),
    getMaster("calendar_event_type", { includeInactive: true }),
    canEdit ? listCalendarBatches() : Promise.resolve([]),
    // A student sees what is for everyone and for their own batch.
    forStaff ? Promise.resolve(null) : getStudentEnrollmentForUser(session.userId),
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
  ]);

  const month = /^20\d{2}-(0[1-9]|1[0-2])$/.test(sp.month ?? "") ? sp.month! : thisMonth;
  const first = `${month}-01`;
  const daysInMonth = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0)).getUTCDate();
  const last = `${month}-${String(daysInMonth).padStart(2, "0")}`;

  // The year on screen: the one asked for, or the one the month belongs to, or the current one.
  const year =
    (byYear ? years.find((y) => y.ayId === Number(sp.ayId)) : undefined) ??
    years.find((y) => y.startDate && y.endDate && y.startDate <= last && first <= y.endDate) ??
    years.find((y) => y.isCurrent === 1) ??
    years[0] ??
    null;
  const isOver = (ayId: number) => {
    const end = years.find((y) => y.ayId === ayId)?.endDate;
    return !!end && end < today;
  };
  const canAdd = canEdit && !!year && !isOver(year.ayId);

  const [ofYear, ofMonth] = await Promise.all([
    year?.startDate && year.endDate
      ? listCalendar({ from: year.startDate, to: year.endDate, ayId: year.ayId, withSwitchedOff: canEdit, batchId: own?.batchId })
      : Promise.resolve([]),
    byYear ? Promise.resolve([]) : listCalendar({ from: first, to: last, batchId: own?.batchId }),
  ]);
  const type = allTypes.find((t) => t.code === sp.type)?.code ?? (sp.type === EXAMS_KIND ? EXAMS_KIND : "");
  const shown = byYear ? ofYear.filter((e) => !type || e.typeCode === type) : ofMonth;
  const live = shown.filter((e) => e.isActive);
  const off = ofYear.filter((e) => !e.isActive);
  const liveOfYear = ofYear.filter((e) => e.isActive);
  const inMonth = liveOfYear.filter((e) => e.startDate <= last && first <= e.endDate).length;
  const yearHref = `${HOME}?view=year${!year || year.isCurrent === 1 ? "" : `&ayId=${year.ayId}`}`;
  const holidays = liveOfYear.filter((e) => e.tone === "holiday").length;

  const params = new URLSearchParams();
  if (byYear) {
    params.set("view", "year");
    if (year && year.isCurrent !== 1) params.set("ayId", String(year.ayId));
    if (type) params.set("type", type);
  } else if (month !== thisMonth) params.set("month", month);
  const returnTo = params.size > 0 ? `${HOME}?${params}` : HOME;

  const months = years.flatMap((y) => (y.startDate && y.endDate ? monthsOf(y.startDate, y.endDate) : [])).sort();
  const monthHref = (m: string) => (m === thisMonth ? HOME : `${HOME}?month=${m}`);
  const reachable = (m: string) => months.length === 0 || (months[0] <= m && m <= months[months.length - 1]);

  const types = allTypes.map((t) => ({ valueId: t.valueId, code: t.code, label: t.label, isActive: Boolean(t.isActive) }));
  const kinds = [
    ...allTypes
      .filter((t) => t.code !== EXAMS_KIND && (t.isActive || ofYear.some((e) => e.typeCode === t.code)))
      .map((t) => ({ value: t.code, label: t.label })),
    ...(ofYear.some((e) => e.typeCode === EXAMS_KIND) ? [{ value: EXAMS_KIND, label: "Exam" }] : []),
  ];
  const usual =
    canAdd && year.startDate && year.endDate
      ? usualHolidays(
          { startDate: year.startDate, endDate: year.endDate },
          liveOfYear.map((e) => ({ ...e, isHoliday: e.tone === "holiday" && e.batches.length === 0 })),
        )
      : null;
  const nav = `${sky.button} ${sky.ghost} ${sky.small}`;

  const effect = (e: CalendarEntry) =>
    !e.noClasses
      ? "Classes as usual"
      : !forStaff || e.batches.length > 0
        ? "No classes"
        : e.staffOff
          ? "No classes, staff off"
          : "No classes, staff work";
  const isEditable = (e: CalendarEntry) => canEdit && !e.examId && !isOver(e.ayId);
  const items: CalendarItem[] = byYear
    ? []
    : live.map((e) => ({
        key: e.key,
        eventId: e.eventId,
        examId: e.examId,
        title: e.title,
        typeId: e.typeId,
        typeLabel: e.typeLabel,
        tone: e.tone,
        startDate: e.startDate,
        endDate: e.endDate,
        note: e.note,
        noClasses: e.noClasses,
        staffOff: e.staffOff,
        batches: e.batches,
        isActive: e.isActive,
        effect: effect(e),
        editable: isEditable(e),
      }));

  const row = (e: CalendarEntry, inYear?: { startDate: string | null }) => {
    // An entry from the previous month (or a wrong year) is shown from where it touches this one.
    const from = byYear ? (inYear?.startDate ?? "") : first;
    const start = e.startDate > from ? e.startDate : from;
    const days = inclusiveCalendarDays(e.startDate, e.endDate);
    const who = e.batches.length > 2 ? `${e.batches.length} batches` : e.batches.map((b) => b.name).join(", ");
    return (
      <li key={e.key} className={`${r.row} ${c.entry} ${e.isActive ? "" : r.off}`}>
        <div className={r.who}>
          <span className={`${r.code} ${c.day} ${c[e.tone]}`} aria-hidden>
            <b>{Number(start.slice(8))}</b>
            <small>{WEEKDAYS[getIsoDayOfWeek(start) - 1]}</small>
          </span>
          <div className={st.cellText}>
            <span className={r.name}>{e.title}</span>
            <span className={r.sub}>
              {formatIndiaDate(e.startDate)}
              {days > 1 ? ` to ${formatIndiaDate(e.endDate)}, ${days} days` : ""}
              {e.note ? ` · ${e.note}` : ""}
            </span>
            {who ? (
              <span className={r.sub} title={e.batches.length > 2 ? e.batches.map((b) => b.name).join(", ") : undefined}>
                {who}
              </span>
            ) : null}
          </div>
        </div>
        <div className={`${r.mid} ${a.mid}`}>
          <span className={`${sky.pill} ${c.chip} ${c[e.tone]}`}>{e.typeLabel}</span>
          <span>{effect(e)}</span>
        </div>
        <div className={`${r.actions} ${st.rowActions} ${c.noPrint}`}>
          {canOpenExam(e) ? (
            <Link href={`/exams/${e.examId}`} className={nav}>
              Open
            </Link>
          ) : isEditable(e) ? (
            <>
              <SkyDialogButton
                label="Edit"
                icon={<Pencil size={14} aria-hidden />}
                className={nav}
                title={`Edit ${e.title}`}
              >
                <EntryForm
                  key={`${e.title}|${e.typeId}|${e.startDate}|${e.endDate}|${e.noClasses}|${e.staffOff}|${e.batches.length}`}
                  action={saveCalendarEvent}
                  returnTo={returnTo}
                  types={types}
                  batches={batches}
                  startOn={e.startDate}
                  value={e}
                />
              </SkyDialogButton>
              <Toggle
                action={toggleCalendarEventActive}
                id={e.eventId}
                isActive={e.isActive}
                hidden={<input type="hidden" name="returnTo" value={returnTo} />}
              />
            </>
          ) : null}
        </div>
      </li>
    );
  };

  const switchedOff =
    off.length > 0 ? (
      <details className={`${c.noPrint} ${c.offList}`}>
        <summary>Switched off ({off.length})</summary>
        <div className={sky.card}>
          <ul className={r.list}>{off.map((e) => row(e, year ?? undefined))}</ul>
        </div>
      </details>
    ) : null;

  return (
    <SkyPage>
      <div className={c.noPrint}>
        <SkyHero
          back={{ href: "/academics" }}
          badge="Academics"
          badgeText={year ? `${holidays === 1 ? "1 holiday" : `${holidays} holidays`} in ${year.label}` : undefined}
          title="Academic Calendar"
          tabsLabel="View"
          tabs={[
            { label: "Month", value: inMonth, href: monthHref(month), active: !byYear },
            { label: "Whole year", value: liveOfYear.length, href: yearHref, active: byYear },
          ]}
          actions={
            canAdd ? (
              <>
                {usual ? (
                  <SkyDialogButton
                    key={`h${year.ayId}${sp.notice ?? ""}`}
                    label="Add holidays"
                    icon={<CalendarPlus size={17} aria-hidden />}
                    className={`${sky.button} ${sky.ghost}`}
                    title={`Holidays of ${year.label}`}
                    dialogClassName={a.wide}
                  >
                    <HolidaysForm action={addHolidays} returnTo={returnTo} fixed={usual.fixed} moving={usual.moving} />
                  </SkyDialogButton>
                ) : null}
                <SkyDialogButton
                  key={`e${month}${sp.notice ?? ""}`}
                  label="Add entry"
                  icon={<Plus size={17} aria-hidden />}
                  className={`${sky.button} ${sky.primary}`}
                  title="Add to the calendar"
                >
                  <EntryForm
                    action={saveCalendarEvent}
                    returnTo={returnTo}
                    types={types}
                    batches={batches}
                    startOn={byYear || month === thisMonth ? today : first}
                  />
                </SkyDialogButton>
              </>
            ) : null
          }
        />

        <div className={c.flash}>
          <SkyBanner tone="error" message={sp.error} />
          <SkyBanner tone="ok" message={sp.notice} />
        </div>
      </div>

      {!year ? (
        <div className={sky.card}>
          <SkyEmpty icon={<CalendarDays size={22} />} title="No academic year yet" />
        </div>
      ) : byYear ? (
        <>
          <div className={`${c.bar} ${c.noPrint}`}>
            <LeaveFilter
              action={HOME}
              hidden={{ view: "year" }}
              selects={[
                ...(years.length > 1
                  ? [
                      {
                        name: "ayId",
                        label: "Academic year",
                        value: String(year.ayId),
                        options: years.map((y) => ({ value: String(y.ayId), label: y.label })),
                      },
                    ]
                  : []),
                {
                  name: "type",
                  label: "Kind",
                  value: type,
                  options: [
                    { value: "", label: "All kinds" },
                    ...kinds,
                  ],
                },
              ]}
              clearHref={type ? yearHref : null}
            />
            {live.length > 0 ? <PrintButton doc="calendar" /> : null}
          </div>
          <p className={c.printTitle}>
            {inst?.name ? `${inst.name} · ` : ""}Academic Calendar {year.label}
          </p>
          <section className={`${sky.card} ${sky.rise}`} style={{ overflow: "hidden" }}>
            {live.length === 0 ? (
              <SkyEmpty
                icon={<CalendarDays size={22} />}
                title={type ? "Nothing of this kind" : `Nothing on the ${year.label} calendar yet`}
              />
            ) : (
              monthsOf(year.startDate!, year.endDate!).map((m) => {
                const list = live.filter(
                  (e) => (e.startDate > year.startDate! ? e.startDate : year.startDate!).slice(0, 7) === m,
                );
                return list.length > 0 ? [
                  <h2 key={m} className={c.monthLabel}>
                    {monthName(m)}
                  </h2>,
                  <ul key={`${m}l`} className={r.list}>
                    {list.map((e) => row(e, year))}
                  </ul>,
                ] : null;
              })
            )}
          </section>
          {switchedOff}
        </>
      ) : (
        <>
          <div className={s.calBar}>
            <h2>{monthName(month)}</h2>
            <nav aria-label="Month">
              {reachable(shiftMonth(month, -1)) ? (
                <Link href={monthHref(shiftMonth(month, -1))} className={nav}>
                  <ChevronLeft size={16} aria-hidden /> Previous
                </Link>
              ) : null}
              {month !== thisMonth ? (
                <Link href={HOME} className={nav}>
                  This month
                </Link>
              ) : null}
              {reachable(shiftMonth(month, 1)) ? (
                <Link href={monthHref(shiftMonth(month, 1))} className={nav}>
                  Next <ChevronRight size={16} aria-hidden />
                </Link>
              ) : null}
            </nav>
            <ul className={`${s.calKey} ${c.key} ${c.wideOnly}`}>
              {KEY.map((k) => (
                <li key={k.tone} className={c[k.tone]}>
                  {k.label}
                </li>
              ))}
            </ul>
          </div>

          <div className={c.wideOnly}>
            <MonthCalendar
              key={month}
              month={month}
              today={today}
              items={items}
              canAdd={canAdd}
              addFrom={year.startDate ?? ""}
              addTo={year.endDate ?? ""}
              openExams={live.filter(canOpenExam).map((e) => e.examId!)}
              types={types}
              batches={batches}
              returnTo={returnTo}
              save={saveCalendarEvent}
              toggle={toggleCalendarEventActive}
            />
          </div>

          {/* On phones the list alone is clearer than a month of narrow days. */}
          <div className={c.phoneOnly}>
            {live.length === 0 ? (
              <div className={sky.card}>
                <SkyEmpty icon={<CalendarDays size={22} />} title={`Nothing in ${monthName(month)}`} />
              </div>
            ) : (
              <section className={sky.card} style={{ overflow: "hidden" }}>
                <ul className={r.list}>{live.map((e) => row(e))}</ul>
              </section>
            )}
          </div>
        </>
      )}
    </SkyPage>
  );
}
