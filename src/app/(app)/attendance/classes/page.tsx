import {
  CalendarCheck,
  ChevronLeft,
  ChevronRight,
  PartyPopper,
  Plus,
  Printer,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import c from "@/components/academics/academics.module.css";
import { DayField } from "@/components/academics/cover-forms";
import t from "@/components/attendance/attendance.module.css";
import { ExtraClassForm } from "@/components/attendance/extra-class-form";
import { NotHeldForm } from "@/components/attendance/not-held-form";
import { PrintSheetsForm } from "@/components/attendance/print-sheets-form";
import w from "@/components/attendance/taught.module.css";
import { TaughtLine, TopicButton } from "@/components/attendance/topic-button";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import st from "@/components/students/students.module.css";
import { addDaysIso, formatTimeShort } from "@/lib/academics";
import { getAttendanceConfig, listAttendanceFilterOptions } from "@/lib/attendance";
import {
  ATTENDANCE_PATH,
  ATTENDANCE_REPORT,
  CLASSES_PATH,
  loadAttendanceDay,
  longDate,
  studentPath,
  type DayClass,
} from "@/lib/attendance-day";
import { isCorrectionOver } from "@/lib/attendance-rules";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { nowIndia } from "@/lib/class-cover";
import { listUnits, loadTopics } from "@/lib/class-topics";
import { classesViewer } from "@/lib/classes-taken";
import { isValidIsoDate } from "@/lib/leave-rules";
import { listPlannedTopics } from "@/lib/lesson-plans";
import { scopeIncludes } from "@/lib/teaching-access";

import { classHeldAction, classNotHeldAction } from "../day-actions";

/** With so many batches or fewer, their classes are open from the start. */
const FEW_BATCHES = 3;

/** The classes of a day: attendance taken or not, to mark or open. */
export default async function ClassAttendancePage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; view?: string; batchId?: string; notice?: string }>;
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
  const now = nowIndia();
  const { date: today } = now;
  const date = sp.date && isValidIsoDate(sp.date) && sp.date <= today ? sp.date : today;
  const viewer = await classesViewer(session);
  const mine = !viewer.seesAll || (viewer.teaches && sp.view !== "all");
  const only = (x: { offeringId: number; staffIds: ReadonlyArray<number | null> }) => !mine || viewer.isOwn(x);

  const [day, options, config] = await Promise.all([
    loadAttendanceDay(date, now),
    viewer.canTake ? listAttendanceFilterOptions() : null,
    viewer.canTake ? getAttendanceConfig() : null,
  ]);
  const subjects = (options?.offerings ?? [])
    .filter((o) => o.isOpen && scopeIncludes(viewer.scope, o.offeringId))
    .map((o) => ({ offeringId: o.offeringId, batchId: o.batchId, title: o.courseTitle }));

  const classes = day.classes.filter(only);
  // Whose classes are not held: a teacher hears only about their own.
  const batchesOff = day.batchesOff.filter((x) => x.classes.some(only));
  const batches = [...new Map(classes.map((x) => [x.batchId, x.batchName]))]
    .map(([batchId, name]) => ({ batchId, name, classes: classes.filter((x) => x.batchId === batchId) }))
    .sort((a, b) => a.name.localeCompare(b.name));

  const writable = classes.filter((x) => x.sessionId !== null && viewer.mayMark(x));
  const [topics, units, planned] = await Promise.all([
    loadTopics(classes.flatMap((x) => (x.sessionId !== null && viewer.sees(x) ? [x.sessionId] : []))),
    listUnits(writable.map((x) => x.offeringId)),
    listPlannedTopics(writable.map((x) => x.offeringId)),
  ]);

  // Coming from one batch on the Overview.
  const wanted = batches.find((b) => String(b.batchId) === sp.batchId)?.batchId;

  const href = (d: string, view = sp.view) => {
    const q = new URLSearchParams();
    if (d !== today) q.set("date", d);
    if (viewer.teaches && viewer.seesAll && view === "all") q.set("view", "all");
    return q.size > 0 ? `${CLASSES_PATH}?${q}` : CLASSES_PATH;
  };
  const nav = `${sky.button} ${sky.ghost} ${sky.small}`;
  const heldCount = (list: DayClass[]) => list.filter((x) => x.state !== "not_held").length;
  const taken = (list: DayClass[]) => list.filter((x) => x.state === "taken").length;
  const waiting = (list: DayClass[]) => list.filter((x) => x.state === "not_taken").length;

  /** How many were there; opens who was not. */
  const present = (x: DayClass) => {
    const hospital = x.atHospital > 0 ? <span className={t.count}>{x.atHospital} on hospital duty</span> : null;
    if (x.total === 0) return hospital;
    const count = `${x.present} of ${x.total} present`;
    if (x.away.length === 0) {
      return (
        <>
          <span className={t.count}>{count}</span>
          {hospital}
        </>
      );
    }
    const absent = x.away.filter((y) => y.mark === "absent").length;
    return (
      <>
        <SkyDialogButton label={count} className={t.countButton} title={x.title}>
          <p className={t.awayHead}>
            {[
              absent > 0 ? `${absent} absent` : null,
              x.away.length > absent ? `${x.away.length - absent} on leave` : null,
              x.atHospital > 0 ? `${x.atHospital} on hospital duty` : null,
            ]
              .filter(Boolean)
              .join(", ")}
          </p>
          <ul className={t.away}>
            {x.away.map((y) => (
              <li key={y.enrollmentId}>
                <span>
                  {canReport ? (
                    <Link href={studentPath(y.enrollmentId)} className={t.student}>
                      {y.name}
                    </Link>
                  ) : (
                    y.name
                  )}
                  <small>{[y.rollNo, y.remark].filter(Boolean).join(" · ")}</small>
                </span>
                <span className={`${sky.pill} ${y.mark === "leave" ? sky.pillSky : sky.pillRed}`}>
                  {y.mark === "leave" ? "Leave" : "Absent"}
                </span>
              </li>
            ))}
          </ul>
          <div className={sky.dialogActions}>
            <SkyCancel label="Close" />
          </div>
        </SkyDialogButton>
        {hospital}
      </>
    );
  };
  /** What was taught, for who follows this class. */
  const taughtOf = (x: DayClass) => {
    if (!topics || x.sessionId === null || !viewer.sees(x)) return null;
    const taught = topics.get(x.sessionId) ?? null;
    return (
      <div className={w.inDay}>
        <TaughtLine taught={taught} />
        {viewer.mayMark(x) ? (
          <TopicButton
            sessionId={x.sessionId}
            heading={`${x.title}, ${longDate(date)}${x.startTime ? `, ${formatTimeShort(x.startTime)}` : ""}`}
            units={units.get(x.offeringId)}
            planned={planned.get(x.offeringId)}
            taught={taught}
            back={`${href(date)}${href(date).includes("?") ? "&" : "?"}batchId=${x.batchId}`}
            className={w.link}
          />
        ) : null}
      </div>
    );
  };
  const keepView = sp.view === "all" ? <input type="hidden" name="view" value="all" /> : null;
  /** Removed, and the time to mark it again is over for its teacher. */
  const isOver = (x: DayClass) =>
    x.removedAt !== null &&
    config !== null &&
    isCorrectionOver({ isLocked: false, savedAt: x.removedAt, correctHours: config.lockAfterHours });
  const button = (x: DayClass) => {
    const corrects = viewer.mayCorrect(x);
    if (!viewer.mayMark(x) && !((x.state === "taken" || x.removedAt !== null) && corrects)) return null;
    if (x.state === "not_taken" && isOver(x) && !corrects) return null;
    // It can be marked from its start.
    if (x.state === "later") return null;
    if (x.state === "not_held") {
      return (
        <SkyDialogButton
          label="Undo"
          className={`${sky.button} ${sky.small} ${sky.ghost} ${t.action}`}
          title="Was this class held?"
        >
          <KeepForm action={classHeldAction} className={r.dialogForm} submitLabel="Yes, it was held" pendingLabel="Saving…">
            <p>
              {x.title}, {formatTimeShort(x.startTime)}–{formatTimeShort(x.endTime)}. Its attendance can be marked then.
            </p>
            <input type="hidden" name="date" value={date} />
            <input type="hidden" name="slotId" value={x.slotId ?? ""} />
            {keepView}
          </KeepForm>
        </SkyDialogButton>
      );
    }
    const open = x.state === "taken";
    return (
      <Link
        href={open ? `/attendance/take?sessionId=${x.sessionId}` : `/attendance/take?slotId=${x.slotId}&date=${date}`}
        className={`${sky.button} ${sky.small} ${t.action} ${x.state === "not_taken" ? sky.primary : sky.ghost}`}
      >
        {open ? "Open" : "Mark"}
      </Link>
    );
  };
  const classRow = (x: DayClass) => (
    <li key={x.key} className={`${r.row} ${t.classRow}`}>
      <div className={r.who}>
        <span className={t.time}>
          {x.startTime ? `${formatTimeShort(x.startTime)}–${formatTimeShort(x.endTime)}` : "No time"}
        </span>
        <div className={t.names}>
          <span className={r.name}>{x.title}</span>
          <span className={r.sub}>
            {[x.sectionName ? `Section ${x.sectionName}` : null, x.teacher ?? "No teacher", x.isExtra ? "Extra class" : null]
              .filter(Boolean)
              .join(" · ")}
          </span>
          {x.savedLate > 0 ? (
            <span className={`${r.sub} ${t.late}`}>
              Saved {x.savedLate === 1 ? "1 day" : `${x.savedLate} days`} later
            </span>
          ) : null}
          {x.removedAt !== null && x.state === "not_taken" ? (
            <span className={`${r.sub} ${t.late}`}>
              Attendance was removed
              {isOver(x) && viewer.mayMark(x) && !viewer.mayCorrect(x) ? ". Ask the batch coordinator to mark it" : null}
            </span>
          ) : null}
          {x.state === "not_held" ? <span className={r.sub}>{x.notHeldReason ?? "Teacher away"}</span> : null}
          {taughtOf(x)}
        </div>
      </div>
      <div className={r.mid}>
        {x.state === "taken" ? (
          <>
            {present(x)}
            <span className={`${sky.pill} ${sky.pillGreen}`}>Taken</span>
          </>
        ) : x.state === "not_held" ? (
          <span className={`${sky.pill} ${sky.pillGrey}`}>Not held</span>
        ) : x.state === "later" ? (
          <span className={`${sky.pill} ${sky.pillGrey}`}>Not started</span>
        ) : (
          <span className={`${sky.pill} ${sky.pillAmber}`}>Not taken</span>
        )}
      </div>
      {button(x)}
    </li>
  );
  const batchTaken = (list: DayClass[]) => {
    const [done, held] = [taken(list), heldCount(list)];
    if (held === 0) return null;
    const tone = done === held ? sky.pillGreen : waiting(list) > 0 ? sky.pillAmber : sky.pillGrey;
    return (
      <span className={`${sky.pill} ${tone}`}>
        {done} of {held} taken
      </span>
    );
  };
  const notHeldButton = (batchName: string, list: DayClass[]) => {
    const open = list.filter((x) => (x.state === "not_taken" || x.state === "later") && x.slotId !== null && viewer.mayMark(x));
    if (open.length === 0) return null;
    return (
      <div className={t.batchFoot}>
        <SkyDialogButton
          label="Class not held"
          className={`${sky.button} ${sky.ghost} ${sky.small}`}
          title={`Not held, ${batchName}`}
        >
          <NotHeldForm
            action={classNotHeldAction}
            date={date}
            all={sp.view === "all"}
            classes={open.map((x) => ({
              slotId: x.slotId!,
              label: `${formatTimeShort(x.startTime)}–${formatTimeShort(x.endTime)}, ${x.title}${x.sectionName ? `, Section ${x.sectionName}` : ""}`,
            }))}
          />
        </SkyDialogButton>
      </div>
    );
  };

  return (
    <SkyPage>
      <SkyHero
        back={{ href: ATTENDANCE_PATH }}
        badge="Attendance"
        badgeText={date === today ? "Today" : undefined}
        title="Class Attendance"
        actions={
          viewer.canTake && options && config ? (
            <>
              {subjects.length > 0 ? (
                <SkyDialogButton
                  label="Paper sheets"
                  icon={<Printer size={16} aria-hidden />}
                  className={`${sky.button} ${sky.ghost}`}
                  title="Print paper sheets"
                >
                  <PrintSheetsForm batches={options.batches.filter((b) => subjects.some((x) => x.batchId === b.batchId))} sections={options.sections} />
                </SkyDialogButton>
              ) : null}
              {subjects.length > 0 ? (
                <SkyDialogButton
                  label="Extra class"
                  icon={<Plus size={16} aria-hidden />}
                  className={`${sky.button} ${sky.ghost}`}
                  title="Extra class"
                >
                  <ExtraClassForm
                    key={date}
                    subjects={subjects}
                    batches={options.batches.filter((b) => subjects.some((x) => x.batchId === b.batchId))}
                    sections={options.sections}
                    types={config.sessionTypes.filter((x) => x.isActive)}
                    date={date}
                    today={today}
                  />
                </SkyDialogButton>
              ) : null}
            </>
          ) : null
        }
      />
      <SkyBanner tone="ok" message={sp.notice} />

      <div className={t.bar}>
        <h2>{longDate(date)}</h2>
        <Link href={href(addDaysIso(date, -1))} className={nav}>
          <ChevronLeft size={16} aria-hidden /> Previous
        </Link>
        {date < today ? (
          <>
            <Link href={href(addDaysIso(date, 1))} className={nav}>
              Next <ChevronRight size={16} aria-hidden />
            </Link>
            <Link href={href(today)} className={nav}>
              Today
            </Link>
          </>
        ) : null}
        <DayField key={date} action={CLASSES_PATH} value={date} max={today} keep={sp.view === "all" ? { view: "all" } : undefined} />
        {viewer.teaches && viewer.seesAll ? (
          <div className={`${sky.chips} ${t.push}`}>
            <Link href={href(date, "")} className={`${sky.chip} ${mine ? sky.chipActive : ""}`} aria-current={mine ? "page" : undefined}>
              My classes
            </Link>
            <Link href={href(date, "all")} className={`${sky.chip} ${mine ? "" : sky.chipActive}`} aria-current={mine ? undefined : "page"}>
              All classes
            </Link>
          </div>
        ) : null}
      </div>

      <section className={`${sky.card} ${sky.rise} ${t.day}`}>
        <div className={st.head}>
          <div>
            <h2>Classes</h2>
            {classes.length > 0 ? (
              <small>
                {taken(classes)} of {heldCount(classes)} taken
              </small>
            ) : null}
          </div>
        </div>
        {day.holiday ? (
          <p className={c.nothing}>
            <PartyPopper size={18} aria-hidden /> No classes: {day.holiday}
          </p>
        ) : classes.length === 0 && batchesOff.length === 0 ? (
          <p className={c.nothing}>
            <CalendarCheck size={18} aria-hidden /> {mine ? "You have no classes on this day" : "No classes on this day"}
          </p>
        ) : null}
        {batches.map((b) => (
          <details key={b.batchId} className={c.batchDay} open={wanted ? b.batchId === wanted : mine || batches.length <= FEW_BATCHES}>
            <summary>
              <ChevronRight size={17} aria-hidden />
              <span>
                <strong>{b.name}</strong>
                {b.classes.length > heldCount(b.classes) ? (
                  <small>{b.classes.length - heldCount(b.classes)} not held</small>
                ) : null}
              </span>
              <span className={`${c.batchNow} ${t.batchTaken}`}>{batchTaken(b.classes)}</span>
            </summary>
            <ul className={r.list}>{b.classes.map(classRow)}</ul>
            {notHeldButton(b.name, b.classes)}
          </details>
        ))}
        {batchesOff.map((x) => (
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
      </section>
    </SkyPage>
  );
}
