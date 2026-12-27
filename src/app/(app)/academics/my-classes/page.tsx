import Link from "next/link";
import { redirect } from "next/navigation";

import c from "@/components/academics/academics.module.css";
import { AcceptButton, DeclineButton } from "@/components/academics/cover-forms";
import { MyWeek } from "@/components/academics/my-week";
import w from "@/components/academics/my-week.module.css";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { RefreshIn } from "@/components/sky/refresh-in";
import { listYearSpans } from "@/lib/academic-calendar";
import { minutesToChange } from "@/lib/academics-overview-rules";
import { getAttendanceConfig } from "@/lib/attendance";
import { attendanceViewer } from "@/lib/attendance-day";
import { isCorrectionOver } from "@/lib/attendance-rules";
import { requirePermission } from "@/lib/auth";
import { countCoversToAnswer, MY_COVERS, nowIndia } from "@/lib/class-cover";
import { getStaffByUserId } from "@/lib/leave";
import { isValidIsoDate } from "@/lib/leave-rules";
import { hasStarted, loadTeacherWeek, MY_CLASSES_PATH as PATH } from "@/lib/my-week";
import { weekOf, type WeekItem } from "@/lib/my-week-rules";

import { acceptCovers, declineCover } from "../cover-actions";

/** A teacher's own week: classes, those taken for others, hospital and exam duty; attendance is marked from here. */
export default async function MyClassesPage({
  searchParams,
}: {
  searchParams: Promise<{ date?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("academics.timetable.view");
  const sp = await searchParams;
  const now = nowIndia();
  const date = sp.date && isValidIsoDate(sp.date) ? sp.date : now.date;

  const me = await getStaffByUserId(session.userId);
  // The week of any teacher is on the Timetable page.
  if (!me) redirect("/academics/timetable?view=teacher");

  const dates = weekOf(date);
  const [week, viewer, config, toAnswer, years] = await Promise.all([
    loadTeacherWeek({ staffId: me.staffId, dates, now }),
    attendanceViewer(session),
    getAttendanceConfig(),
    countCoversToAnswer(session.userId),
    listYearSpans(),
  ]);
  const returnTo = date === now.date ? PATH : `${PATH}?date=${date}`;
  const askedHere = [...week.about.values()].filter((x) => x.askedId !== null).length;

  const action = (day: string, item: WeekItem) => {
    const x = week.about.get(`${day}${item.key}`);
    if (!x) return null;
    if (x.askedId !== null) {
      return (
        <>
          <AcceptButton subIds={[x.askedId]} returnTo={returnTo} action={acceptCovers} label="I'll take it" />
          <DeclineButton subIds={[x.askedId]} returnTo={returnTo} action={declineCover} label="I can't" />
        </>
      );
    }
    if (!x.mine || !hasStarted(x.date, x.startTime, now) || !viewer.mayMark(x)) return null;
    if (x.sessionId !== null) {
      return (
        <Link href={`/attendance/take?sessionId=${x.sessionId}&back=my-classes`} className={`${sky.pill} ${sky.pillGreen} ${w.marked}`}>
          Marked
        </Link>
      );
    }
    // Removed, and the time to mark it again is over for its teacher.
    const closed =
      x.removedAt !== null &&
      !viewer.mayCorrect(x) &&
      isCorrectionOver({ isLocked: false, savedAt: x.removedAt, correctHours: config.lockAfterHours });
    return closed ? (
      <span className={`${sky.pill} ${sky.pillAmber}`}>Not marked</span>
    ) : (
      <Link href={`/attendance/take?slotId=${x.slotId}&date=${x.date}&back=my-classes`} className={`${sky.button} ${sky.primary} ${sky.small}`}>
        Mark attendance
      </Link>
    );
  };
  const todays = week.days.find((d) => d.date === now.date);
  const starts = years.flatMap((y) => (y.startDate ? [y.startDate] : [])).sort();
  const ends = years.flatMap((y) => (y.endDate ? [y.endDate] : [])).sort();

  return (
    <SkyPage>
      <div className={c.noPrint}>
        <SkyHero back={{ href: "/academics" }} badge="Academics" badgeText={me.name} title="My Classes" />
      </div>
      <div className={`${c.flash} ${c.noPrint}`}>
        <SkyBanner tone="error" message={sp.error} />
        <SkyBanner tone="ok" message={sp.notice} />
      </div>
      {toAnswer > askedHere ? (
        <section className={`${sky.card} ${w.waiting} ${c.noPrint}`}>
          {toAnswer === 1 ? "1 class is waiting for your answer" : `${toAnswer} classes are waiting for your answer`}
          <Link href={MY_COVERS} className={`${sky.button} ${sky.primary} ${sky.small}`}>
            Answer
          </Link>
        </section>
      ) : null}
      <MyWeek
        path={PATH}
        date={date}
        today={now.date}
        days={week.days}
        columns={week.columns}
        breaks={week.breaks}
        bounds={{ from: starts[0] ?? null, to: ends[ends.length - 1] ?? null }}
        printTitle={`Classes of ${me.name}`}
        action={action}
      />
      {todays && todays.items.length > 0 ? (
        <RefreshIn minutes={minutesToChange(todays.items, now.time)} at={`${now.date} ${now.time}`} />
      ) : null}
    </SkyPage>
  );
}
