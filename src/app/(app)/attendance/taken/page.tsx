import { asc, eq } from "drizzle-orm";
import { CalendarCheck, ChevronLeft, ChevronRight } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import c from "@/components/academics/academics.module.css";
import t from "@/components/attendance/attendance.module.css";
import g from "@/components/attendance/records.module.css";
import w from "@/components/attendance/taught.module.css";
import { TaughtLine, TopicButton } from "@/components/attendance/topic-button";
import { SkyBand, SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { LeaveFilter } from "@/components/students/leave-filter";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { institution, staff } from "@/db/schema";
import { addDaysIso, formatTimeShort } from "@/lib/academics";
import { listAttendanceFilterOptions } from "@/lib/attendance";
import { ATTENDANCE_PATH, ATTENDANCE_REPORT, dayPath, longDate } from "@/lib/attendance-day";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { nowIndia } from "@/lib/class-cover";
import { byTeacher, countClasses, isShown, readShow, type TaughtShow } from "@/lib/class-topic-rules";
import { listUnits } from "@/lib/class-topics";
import { classesViewer, listTeachingStaff, loadTaughtClasses, TAKEN_PATH, type TaughtClass } from "@/lib/classes-taken";
import { formatIndiaDate } from "@/lib/leave-rules";
import { listPlannedTopics } from "@/lib/lesson-plans";
import { monthName, readMonth, shiftMonth } from "@/lib/staff-attendance-rules";
import { scopeIncludes } from "@/lib/teaching-access";

/** Classes without a teacher, in the filter. */
const NOBODY = "none";
const HEADING: Record<TaughtShow, string> = {
  "": "Classes",
  taken: "Taken",
  not_marked: "Not marked",
  not_held: "Not held",
  no_topic: "Topic not written",
};
const plural = (n: number) => `${n} ${n === 1 ? "class" : "classes"}`;

/** Every class of a month: who held it and what was taught. Starts with a line per teacher. */
export default async function ClassesTakenPage({
  searchParams,
}: {
  searchParams: Promise<{ month?: string; staffId?: string; batchId?: string; offeringId?: string; show?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([
    "attendance.session.view",
    "attendance.session.take",
    ...ATTENDANCE_REPORT,
    "student.self.view",
  ]);
  const can = (code: string) => hasPermission(session, code);
  if (!ATTENDANCE_REPORT.some(can) && !can("attendance.session.view") && !can("attendance.session.take")) redirect("/attendance/my");

  const sp = await searchParams;
  const now = nowIndia();
  const thisMonth = now.date.slice(0, 7);
  const month = readMonth(sp.month, now.date);
  const viewer = await classesViewer(session);
  const [{ classes: all, topicsReady }, options, teaching, [inst]] = await Promise.all([
    loadTaughtClasses({ from: `${month}-01`, to: addDaysIso(`${shiftMonth(month, 1)}-01`, -1), sees: viewer.sees }, now),
    listAttendanceFilterOptions(),
    viewer.all ? listTeachingStaff() : [],
    db.select({ name: institution.name }).from(institution).orderBy(asc(institution.institutionId)).limit(1),
  ]);

  const id = (raw: string | undefined) => (Number.isInteger(Number(raw)) && Number(raw) > 0 ? Number(raw) : null);
  const staffId = sp.staffId === NOBODY ? NOBODY : id(sp.staffId);
  // The dropdowns hold everything there is, also what has no class in this month.
  const sorted = (pairs: Array<[number, string]>) =>
    [...new Map(pairs)].map(([value, label]) => ({ value: String(value), label })).sort((a, b) => a.label.localeCompare(b.label));
  const offered = options.offerings.filter(
    (x) => viewer.all || scopeIncludes(viewer.scope, x.offeringId) || viewer.mayCorrect(x),
  );
  const batches = sorted([
    ...(viewer.all ? options.batches : offered.map((x) => ({ batchId: x.batchId, name: x.batchName }))).map((x): [number, string] => [x.batchId, x.name]),
    ...all.map((x): [number, string] => [x.batchId, x.batchName]),
  ]);
  const batchId = batches.some((x) => Number(x.value) === id(sp.batchId)) ? id(sp.batchId) : null;
  const inBatch = all.filter((x) => batchId === null || x.batchId === batchId);
  const ofTeacher = inBatch.filter((x) => staffId === null || (staffId === NOBODY ? x.staffId === null : x.staffId === staffId));
  // Of a teacher only the subjects of their classes.
  const subjects = sorted(
    [...(staffId === null ? offered.map((x) => ({ ...x, title: x.courseTitle })) : []), ...ofTeacher]
      .filter((x) => batchId === null || x.batchId === batchId)
      .map((x) => [x.offeringId, batchId === null ? `${x.title} (${x.batchName})` : x.title]),
  );
  // A subject of another batch or teacher, e.g. after choosing a new one, falls away.
  const offeringId = subjects.some((x) => Number(x.value) === id(sp.offeringId)) ? id(sp.offeringId) : null;
  const chosen = ofTeacher.filter((x) => offeringId === null || x.offeringId === offeringId);
  const asked = readShow(sp.show);
  const show = asked === "no_topic" && !topicsReady ? "" : asked;
  const list = chosen.filter((x) => isShown(x, show));
  const count = countClasses(chosen);

  // Who follows every class starts with the teachers; a teacher with their own classes.
  const teachersFirst = viewer.all && staffId === null && batchId === null && offeringId === null && show === "";

  const href = (to: Partial<Record<"month" | "staffId" | "show", string>>) => {
    const q = new URLSearchParams();
    const m = to.month ?? month;
    if (m !== thisMonth) q.set("month", m);
    const who = to.staffId ?? (staffId === null ? "" : String(staffId));
    if (who) q.set("staffId", who);
    if (batchId !== null) q.set("batchId", String(batchId));
    if (offeringId !== null) q.set("offeringId", String(offeringId));
    const what = to.show ?? show;
    if (what) q.set("show", what);
    return q.size > 0 ? `${TAKEN_PATH}?${q}` : TAKEN_PATH;
  };
  const nav = `${sky.button} ${sky.ghost} ${sky.small}`;

  const chosenTeacher =
    typeof staffId === "number" && viewer.all
      ? await db.select({ staffId: staff.staffId, name: staff.name }).from(staff).where(eq(staff.staffId, staffId))
      : [];
  const teachers = sorted([
    ...[...teaching, ...chosenTeacher].map((x): [number, string] => [x.staffId, x.name]),
    ...all.flatMap((x): Array<[number, string]> => (x.staffId !== null && x.teacher ? [[x.staffId, x.teacher]] : [])),
  ]);
  const selects = [
    {
      name: "batchId",
      label: "Batch",
      value: batchId === null ? "" : String(batchId),
      options: [{ value: "", label: "All batches" }, ...batches],
    },
    // A teacher who only sees their own classes has nobody to choose.
    ...(viewer.all || teachers.length > 1 || staffId !== null
      ? [
          {
            name: "staffId",
            label: "Teacher",
            value: staffId === null ? "" : String(staffId),
            options: [
              { value: "", label: "All teachers" },
              ...teachers,
              ...(staffId === NOBODY || all.some((x) => x.staffId === null) ? [{ value: NOBODY, label: "No teacher" }] : []),
            ],
          },
        ]
      : []),
    {
      name: "offeringId",
      label: "Subject",
      value: offeringId === null ? "" : String(offeringId),
      options: [{ value: "", label: "All subjects" }, ...subjects],
    },
  ];

  const mayWrite = (x: TaughtClass) => topicsReady && x.sessionId !== null && viewer.mayMark({ offeringId: x.offeringId, staffIds: [x.staffId] });
  const writable = list.filter(mayWrite).map((x) => x.offeringId);
  const [units, planned] = await Promise.all([listUnits(writable), listPlannedTopics(writable)]);
  const days = [...new Set(list.map((x) => x.date))].map((date) => ({ date, classes: list.filter((x) => x.date === date) }));
  const chosenNames = [
    staffId === NOBODY ? "No teacher" : teachers.find((x) => x.value === String(staffId))?.label,
    batches.find((x) => x.value === String(batchId))?.label,
    subjects.find((x) => x.value === String(offeringId))?.label,
  ].filter(Boolean);

  const band: Array<{ key: TaughtShow; value: number }> = [
    { key: "", value: count.classes },
    { key: "taken", value: count.taken },
    { key: "not_marked", value: count.notMarked },
    { key: "not_held", value: count.notHeld },
    ...(topicsReady ? [{ key: "no_topic" as const, value: count.withoutTopic }] : []),
  ];

  const action = (x: TaughtClass) => {
    if (mayWrite(x)) {
      return (
        <TopicButton
          sessionId={x.sessionId!}
          heading={`${x.title}, ${longDate(x.date)}${x.startTime ? `, ${formatTimeShort(x.startTime)}` : ""}`}
          units={units.get(x.offeringId)}
          planned={planned.get(x.offeringId)}
          taught={x.taught}
          back={href({})}
          className={x.taught ? w.link : `${sky.button} ${sky.small} ${sky.ghost}`}
        />
      );
    }
    if (x.state === "not_marked" && viewer.mayMark({ offeringId: x.offeringId, staffIds: [x.staffId] })) {
      return (
        <Link href={`/attendance/take?slotId=${x.slotId}&date=${x.date}`} className={`${sky.button} ${sky.small} ${sky.ghost}`}>
          Mark
        </Link>
      );
    }
    return null;
  };
  const classRow = (x: TaughtClass) => (
    <li key={x.key} className={`${r.row} ${w.row}`}>
      <span className={w.time}>{x.startTime ? `${formatTimeShort(x.startTime)}–${formatTimeShort(x.endTime)}` : "No time"}</span>
      <div className={w.who}>
        <span className={r.name}>{x.title}</span>
        <span className={r.sub}>
          {[staffId === null ? (x.teacher ?? "No teacher") : null, batchId === null ? x.batchName : null, x.sectionName ? `Section ${x.sectionName}` : null, x.isExtra ? "Extra class" : null]
            .filter(Boolean)
            .join(" · ")}
        </span>
      </div>
      <div className={w.what}>
        {x.state === "taken" ? (
          topicsReady ? <TaughtLine taught={x.taught} /> : null
        ) : x.state === "not_held" ? (
          <span className={r.sub}>{x.notHeldReason}</span>
        ) : null}
      </div>
      <span className={w.state}>
        {x.state === "taken" ? (
          x.total > 0 ? `${x.present} of ${x.total} present` : "Hospital duty"
        ) : (
          <span className={`${sky.pill} ${x.state === "not_held" ? sky.pillGrey : sky.pillAmber}`}>
            {x.state === "not_held" ? "Not held" : "Not marked"}
          </span>
        )}
      </span>
      <div className={w.act}>{action(x)}</div>
    </li>
  );
  const few = (n: number, what: TaughtShow, who: number | null) =>
    n === 0 ? (
      <span className={c.fine}>0</span>
    ) : (
      <Link href={href({ staffId: who === null ? NOBODY : String(who), show: what })} className={what === "not_held" ? c.fine : c.fix}>
        {n}
      </Link>
    );

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero back={{ href: ATTENDANCE_PATH }} badge="Attendance" title="Classes Taken" />
        <SkyBanner tone="ok" message={sp.notice} />
        <LeaveFilter
          key={href({})}
          action={TAKEN_PATH}
          hidden={{ ...(month === thisMonth ? {} : { month }), ...(show ? { show } : {}) }}
          selects={selects}
          clearHref={staffId !== null || batchId !== null || offeringId !== null ? (month === thisMonth ? TAKEN_PATH : `${TAKEN_PATH}?month=${month}`) : null}
        />
        <div className={t.bar}>
          <h2>{monthName(month)}</h2>
          <Link href={href({ month: shiftMonth(month, -1) })} className={nav}>
            <ChevronLeft size={16} aria-hidden /> Previous
          </Link>
          {month < thisMonth ? (
            <>
              <Link href={href({ month: shiftMonth(month, 1) })} className={nav}>
                Next <ChevronRight size={16} aria-hidden />
              </Link>
              <Link href={href({ month: thisMonth })} className={nav}>
                This month
              </Link>
            </>
          ) : null}
          <span className={t.push} />
          {list.length > 0 ? <PrintButton doc="attendance" /> : null}
        </div>
        {chosen.length > 0 ? (
          <div className={w.band}>
            <SkyBand
              label="Classes of the month"
              items={band.map((x) => ({ label: HEADING[x.key], value: x.value, href: href({ show: x.key }), active: x.key === show }))}
            />
          </div>
        ) : null}
      </div>
      <p className={st.printTitle}>
        {inst?.name ? `${inst.name} · ` : ""}
        Classes in {monthName(month)}
        {month === thisMonth ? ` (up to ${formatIndiaDate(now.date)})` : ""}
        {chosenNames.length > 0 ? `: ${chosenNames.join(", ")}` : ""}
      </p>

      {list.length === 0 ? (
        <SkyEmpty
          icon={<CalendarCheck size={22} aria-hidden />}
          title={show === "" ? "No classes in this month" : `${HEADING[show]}: no class`}
        />
      ) : teachersFirst ? (
        <section className={`${sky.card} ${sky.rise} ${t.day}`}>
          <div className={st.head}>
            <h2>Teachers</h2>
          </div>
          <div className={sky.tableWrap}>
            <table className={`${sky.table} ${c.batchTable} ${g.yearTable}`}>
              <thead>
                <tr>
                  <th>Teacher</th>
                  <th>Classes</th>
                  <th>Taken</th>
                  <th>Not marked</th>
                  <th>Not held</th>
                  {topicsReady ? <th>Topic not written</th> : null}
                </tr>
              </thead>
              <tbody>
                {byTeacher(chosen).map((x) => (
                  <tr key={x.staffId ?? NOBODY}>
                    <td>
                      <strong>
                        <Link href={href({ staffId: x.staffId === null ? NOBODY : String(x.staffId) })} className={t.student}>
                          {x.teacher ?? "No teacher"}
                        </Link>
                      </strong>
                    </td>
                    <td data-label="Classes">{x.classes}</td>
                    <td data-label="Taken">{x.taken}</td>
                    <td data-label="Not marked">{few(x.notMarked, "not_marked", x.staffId)}</td>
                    <td data-label="Not held">{few(x.notHeld, "not_held", x.staffId)}</td>
                    {topicsReady ? <td data-label="Topic not written">{few(x.withoutTopic, "no_topic", x.staffId)}</td> : null}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : (
        <section className={`${sky.card} ${sky.rise} ${w.list}`}>
          {days.map((d) => (
            <div key={d.date}>
              <h2 className={w.dayHead}>
                <Link href={dayPath(d.date)}>{longDate(d.date)}</Link>
                <small>{plural(d.classes.length)}</small>
              </h2>
              <ul className={r.list}>{d.classes.map(classRow)}</ul>
            </div>
          ))}
        </section>
      )}
    </SkyPage>
  );
}
