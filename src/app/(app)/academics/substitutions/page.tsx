import { and, eq, gt, inArray, or } from "drizzle-orm";
import { CalendarCheck, ChevronRight, Plus, Printer, TriangleAlert } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import c from "@/components/academics/academics.module.css";
import { AcceptButton, AwayForm, DeclineButton } from "@/components/academics/cover-forms";
import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { batch, courseOffering, staff, substitution } from "@/db/schema";
import { db } from "@/db";
import { addDaysIso } from "@/lib/academics";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { onlyOpen } from "@/lib/batch-states";
import {
  absencePath,
  classesWithoutTeacher,
  COVER_PATH,
  coverScope,
  coverTime,
  coverWhere,
  earlier,
  followDuties,
  listClassesForCover,
  listCovers,
  nowIndia,
  stillToCome,
  type CoverRow,
} from "@/lib/class-cover";
import { absences, awayText, COVER_TAKEN, isTaken, spansOf, type Absence } from "@/lib/class-cover-rules";
import { dayText, spansText } from "@/lib/cover-view";
import { formatIndiaDate } from "@/lib/leave-rules";
import { formatTimeShort } from "@/lib/timetable-rules";

import { acceptCovers, declineCover, requestCover } from "../cover-actions";

const DAYS_BACK = 30;
const VIEWS = ["today", "coming", "past", "mine"] as const;
type View = (typeof VIEWS)[number];

const plural = (n: number, one: string, many = `${one}es`) => `${n} ${n === 1 ? one : many}`;

export default async function SubstituteTeachersPage({
  searchParams,
}: {
  searchParams: Promise<{ view?: string; batchId?: string; q?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("academics.substitution.view");
  const sp = await searchParams;
  const now = nowIndia();

  const [{ arranges, batchIds }, [me]] = await Promise.all([
    coverScope(session),
    db.select({ staffId: staff.staffId }).from(staff).where(eq(staff.userId, session.userId)).limit(1),
  ]);
  // Teachers see what concerns them; whoever has no classes of their own may look at everything.
  const seesAll = arranges || !me;
  if (arranges) {
    // Leave, hospital and exam duty get their requests here, should one be missing.
    await followDuties(session.userId);
  }

  const reach = batchIds ? inArray(courseOffering.batchId, batchIds) : undefined;
  const [today, coming, past, mine, batches, classes] = await Promise.all([
    seesAll ? listCovers({ where: and(eq(substitution.subDate, now.date), reach) }) : Promise.resolve([]),
    seesAll ? listCovers({ where: and(gt(substitution.subDate, now.date), reach) }) : Promise.resolve([]),
    seesAll
      ? listCovers({ where: and(earlier(addDaysIso(now.date, -DAYS_BACK), now.date), reach) })
      : Promise.resolve([]),
    me
      ? listCovers({
          where: and(
            stillToCome(now),
            or(
              and(eq(substitution.substituteStaffId, me.staffId), inArray(substitution.status, [...COVER_TAKEN])),
              eq(substitution.originalStaffId, me.staffId),
            ),
          ),
        })
      : Promise.resolve([]),
    seesAll
      ? db
          .select({ batchId: batch.batchId, name: batch.name })
          .from(batch)
          .where(and(eq(batch.isActive, 1), batchIds ? inArray(batch.batchId, batchIds) : undefined))
          .orderBy(batch.name)
          .then(onlyOpen)
      : Promise.resolve([]),
    seesAll ? listClassesForCover({ batchIds, today: now.date }) : Promise.resolve([]),
  ]);

  const batchId = batches.find((b) => b.batchId === Number(sp.batchId))?.batchId ?? null;
  const q = (sp.q ?? "").trim();
  const ofBatch = (rows: readonly CoverRow[]) =>
    rows.filter((x) => x.status !== "cancelled" && (!batchId || x.batchId === batchId));
  // Whoever is away today and tomorrow shows all of it in both lists.
  const ahead = ofBatch([...today, ...coming]);
  const asRows = (rows: readonly CoverRow[]) =>
    absences(ofBatch(rows), now).map((x) => ({
      ...x,
      spans: spansOf(ahead.filter((k) => k.teacherId === x.teacherId)),
    }));
  const lists = { today: asRows(today), coming: asRows(coming), past: absences(ofBatch(past), now) };
  const asked = mine.filter((x) => x.substituteId === me?.staffId && x.status === "assigned");
  const taking = mine.filter((x) => x.substituteId === me?.staffId && x.status === "accepted");
  const covered = mine.filter((x) => x.teacherId === me?.staffId && x.status !== "cancelled");

  const wanted = VIEWS.find((v) => v === sp.view && (v !== "mine" || me));
  const first = lists.today.length === 0 && lists.coming.length > 0 ? "coming" : "today";
  const view: View = !seesAll ? "mine" : (wanted ?? first);
  const all = view === "mine" ? [] : lists[view];
  const words = q.toLowerCase().split(/\s+/);
  const shown = all.filter((x) => words.every((w) => (x.name ?? "").toLowerCase().includes(w)));
  const href = (v: View) => {
    const p = new URLSearchParams({ view: v });
    if (batchId && v !== "mine") p.set("batchId", String(batchId));
    return `${COVER_PATH}?${p}`;
  };
  const returnTo = href(view);
  const nobody = classesWithoutTeacher(classes, now.date).filter((x) => !batchId || x.batchId === batchId);
  const canTimetable = hasPermission(session, "academics.timetable.view");

  const TABS: Array<{ view: View; label: string; value: number }> = [
    { view: "today", label: "Today", value: lists.today.length },
    { view: "coming", label: "Coming up", value: lists.coming.length },
    { view: "past", label: "Past", value: lists.past.length },
    ...(me ? [{ view: "mine" as const, label: "For me", value: asked.length + taking.length }] : []),
  ];
  const pill = (tone: string, label: string) => <span className={`${sky.pill} ${tone}`}>{label}</span>;

  const status = (x: Absence) => {
    const more = [
      x.toArrange > 0 && x.waiting > 0 ? `${x.waiting} waiting for an answer` : null,
      x.notHeld > 0 && x.notHeld < x.classes ? `${x.notHeld} not held` : null,
      x.missed > 0 ? `${x.missed} had no substitute` : null,
    ].filter(Boolean);
    const main =
      x.toArrange > 0
        ? view === "today"
          ? pill(sky.pillRed, `Urgent: ${x.toArrange} to arrange`)
          : pill(sky.pillAmber, `${x.toArrange} to arrange`)
        : x.waiting > 0
          ? pill(sky.pillSky, `${x.waiting} waiting for an answer`)
          : x.missed > 0
            ? pill(sky.pillAmber, x.missed === x.classes ? "No substitute" : `${x.missed} without a substitute`)
            : x.notHeld === x.classes
              ? pill(sky.pillGrey, "Not held")
              : pill(sky.pillGreen, "All arranged");
    const when = !x.next
      ? null
      : view === "today"
        ? `${x.next.startTime.slice(0, 5) <= now.time ? "Started" : "Starts"} at ${formatTimeShort(x.next.startTime)}`
        : `First on ${formatIndiaDate(x.next.date)}`;
    const small = [when, ...(x.toArrange > 0 || x.waiting > 0 ? more : more.filter((t) => !t?.includes("no substitute")))].filter(Boolean);
    return (
      <span>
        {main}
        {small.length > 0 ? <small>{small.join(" · ")}</small> : null}
      </span>
    );
  };

  const EMPTY: Record<View, string> = {
    today: "No teacher is away today",
    coming: "No teacher is away in the coming days",
    past: `No teacher was away in the last ${DAYS_BACK} days`,
    mine: "Nothing for you now",
  };

  /** One class in the lists of a teacher's own. */
  const row = (x: CoverRow, who: ReactNode, actions: ReactNode) => (
    <li key={x.subId} className={`${r.row} ${c.coverRow}`}>
      <div className={r.who}>
        <span className={c.time}>{coverTime(x)}</span>
        <div className={st.cellText}>
          <span className={r.name}>{x.title}</span>
          <span className={r.sub}>
            {dayText(x.date, now.date)}, {coverWhere(x)}
          </span>
        </div>
      </div>
      <div className={c.coverWho}>{who}</div>
      <div className={c.coverPick}>{actions}</div>
    </li>
  );
  const instead = (x: CoverRow) => (
    <>
      <strong>{x.teacherName ? `For ${x.teacherName}` : "No teacher"}</strong>
      <small>{awayText(x)}</small>
    </>
  );
  const card = (title: string, rows: ReactNode[], action?: ReactNode) => (
    <section key={title} className={`${sky.card} ${sky.rise}`}>
      <div className={`${a.cardHead} ${st.pad}`}>
        <h2>{title}</h2>
        {action}
      </div>
      <ul className={r.list}>{rows}</ul>
    </section>
  );
  const askedIds = asked.map((x) => x.subId);
  const takingIds = taking.map((x) => x.subId);

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/academics" }}
        badge="Academics"
        title="Substitute Teachers"
        tabs={seesAll ? TABS.map((t) => ({ ...t, href: href(t.view), active: t.view === view })) : undefined}
        tabsLabel="Substitute teachers"
        actions={
          <>
            {seesAll ? (
              <Link
                href={`${COVER_PATH}/day${view === "coming" && coming[0] ? `?date=${coming[0].date}` : ""}`}
                className={`${sky.button} ${sky.ghost}`}
              >
                <Printer size={16} aria-hidden /> Day list
              </Link>
            ) : null}
            {arranges && classes.length > 0 ? (
              <SkyDialogButton
                key={`r${sp.notice ?? ""}`}
                label="Teacher away"
                icon={<Plus size={17} aria-hidden />}
                className={`${sky.button} ${sky.primary}`}
                title="Who is away?"
                dialogClassName={a.wide}
              >
                <AwayForm
                  action={requestCover}
                  today={now.date}
                  classes={classes.map((x) => ({
                    slotId: x.slotId,
                    staffId: x.staffId,
                    staffName: x.staffName,
                    dayOfWeek: x.dayOfWeek,
                    startTime: x.startTime,
                    endTime: x.endTime,
                    title: x.title,
                    where: coverWhere(x),
                    from: x.from,
                    to: x.to,
                  }))}
                />
              </SkyDialogButton>
            ) : null}
          </>
        }
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      {view !== "mine" && view !== "past" && nobody.length > 0 ? (
        <section className={`${sky.card} ${c.nobody}`}>
          <TriangleAlert size={18} aria-hidden />
          <ul>
            {nobody.map((x) => (
              <li key={`${x.batchId}:${x.ayId}`}>
                <span>
                  <strong>{x.batchName}</strong>
                  {[
                    x.none > 0 ? `${plural(x.none, "weekly class", "weekly classes")} without a teacher` : null,
                    x.left > 0 ? `${plural(x.left, "weekly class", "weekly classes")} of a teacher who left` : null,
                  ]
                    .filter(Boolean)
                    .join(", ")}
                </span>
                {canTimetable ? (
                  <Link href={`/academics/timetable?batchId=${x.batchId}&ayId=${x.ayId}`} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                    Open Timetable
                  </Link>
                ) : null}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {view !== "mine" && (batches.length > 1 || all.length > 8 || q) ? (
        <LeaveFilter
          key={`${returnTo}${q}`}
          action={COVER_PATH}
          hidden={{ view }}
          q={all.length > 8 || q ? q : undefined}
          searchPlaceholder="Name of the teacher"
          searchLabel="Search teachers"
          selects={
            batches.length > 1
              ? [
                  {
                    name: "batchId",
                    label: "Batch",
                    value: batchId ? String(batchId) : "",
                    options: [
                      { value: "", label: "All batches" },
                      ...batches.map((b) => ({ value: String(b.batchId), label: b.name })),
                    ],
                  },
                ]
              : []
          }
          clearHref={q ? returnTo : null}
        />
      ) : null}

      {view === "mine" ? (
        asked.length + taking.length + covered.length === 0 ? (
          <SkyEmpty icon={<CalendarCheck size={22} aria-hidden />} title={EMPTY.mine} />
        ) : (
          <div className={a.stack}>
            {asked.length > 0
              ? card(
                  asked.length === 1 ? "Can you take this class?" : `Can you take these ${asked.length} classes?`,
                  asked.map((x) =>
                    row(
                      x,
                      instead(x),
                      <>
                        <DeclineButton subIds={[x.subId]} returnTo={returnTo} action={declineCover} label="I can't" />
                        <AcceptButton subIds={[x.subId]} returnTo={returnTo} action={acceptCovers} label="I'll take it" />
                      </>,
                    ),
                  ),
                  asked.length > 1 ? (
                    <div>
                      <DeclineButton subIds={askedIds} returnTo={returnTo} action={declineCover} label="I can't take any" />
                      <AcceptButton subIds={askedIds} returnTo={returnTo} action={acceptCovers} label="Take them all" />
                    </div>
                  ) : undefined,
                )
              : null}
            {taking.length > 0
              ? card(
                  "You take",
                  taking.map((x) =>
                    row(
                      x,
                      instead(x),
                      <DeclineButton subIds={[x.subId]} returnTo={returnTo} action={declineCover} label="I can't any more" />,
                    ),
                  ),
                  taking.length > 1 ? (
                    <DeclineButton subIds={takingIds} returnTo={returnTo} action={declineCover} label="I can't take any of them" />
                  ) : undefined,
                )
              : null}
            {covered.length > 0
              ? card(
                  "Your classes while you are away",
                  covered.map((x) =>
                    row(
                      x,
                      isTaken(x.status) ? (
                        <>
                          <strong>{x.substituteName}</strong>
                          {x.status === "assigned" ? <small>asked, no answer yet</small> : <small>takes the class</small>}
                        </>
                      ) : x.status === "not_needed" ? (
                        <strong>You take it</strong>
                      ) : x.status === "not_held" ? (
                        pill(sky.pillGrey, "Not held")
                      ) : (
                        pill(sky.pillAmber, "No substitute yet")
                      ),
                      null,
                    ),
                  ),
                )
              : null}
          </div>
        )
      ) : shown.length === 0 ? (
        <SkyEmpty icon={<CalendarCheck size={22} aria-hidden />} title={all.length > 0 ? "No teacher found" : EMPTY[view]} />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <div className={`${c.subjectHead} ${c.absent} ${c.absentHead}`} aria-hidden>
            <span>Teacher away</span>
            <span>Dates</span>
            <span>Classes</span>
            <span>Status</span>
          </div>
          <ul className={c.subjectList}>
            {shown.map((x) => (
              <li key={x.teacherId ?? 0}>
                <Link
                  href={`${absencePath(x.teacherId)}${view === "past" ? "?view=past" : ""}`}
                  className={`${c.subjectRow} ${c.absent}`}
                >
                  <span className={c.absentWho}>
                    <Avatar name={x.name ?? "No teacher"} seed={x.teacherId ?? 0} size="lg" />
                    <span>
                      <strong>{x.name ?? "Class without a teacher"}</strong>
                      <small>{x.name ? x.why : "Substitute for the day"}</small>
                    </span>
                  </span>
                  <span className={c.subjectType}>{spansText(x.spans)}</span>
                  <span className={c.subjectHours}>
                    {x.classes}
                    <em> {x.classes === 1 ? "class" : "classes"}</em>
                  </span>
                  {status(x)}
                  <ChevronRight size={18} aria-hidden />
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </SkyPage>
  );
}
