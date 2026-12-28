import { Check, ChevronDown, ChevronRight } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { Fragment } from "react";

import { CopyForm, StartForm } from "@/components/academics/lesson-plan-forms";
import p from "@/components/academics/lesson-plans.module.css";
import { PaperHead, PaperSigns } from "@/components/attendance/paper";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { ordinalYear } from "@/lib/batch-rules";
import { classesViewer } from "@/lib/classes-taken";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { hoursText, PLAN_KINDS, shortKinds, spanText, standingText, unitLabel, type PlanKind } from "@/lib/lesson-plan-rules";
import {
  classMinutes,
  findPlanSubject,
  listPlansToCopy,
  listUnitsOfOtherYears,
  listYearsOfSubject,
  loadPlans,
  mayPlan,
  PLANS_PATH,
  planPath,
  type SubjectPlan,
} from "@/lib/lesson-plans";
import { loadLetterhead, principalSignatureLines } from "@/lib/letterhead";
import { listMaterials, materialsPath } from "@/lib/materials";
import { rolesOf } from "@/lib/subject-rules";
import { listHours, listTeachers } from "@/lib/subjects";
import { listSyllabusUnits, PLANS_PENDING, type Unit } from "@/lib/syllabus-units";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const KIND: Record<PlanKind, string> = { theory: "Theory", practical: "Practical" };
type Topic = SubjectPlan["topics"][number];
const days = (from: string | null, to: string | null) => spanText(from, to, formatIndiaDate);

/** One subject's plan: its units with their topics, when each comes and what was taught. */
export default async function LessonPlanPage({
  params,
  searchParams,
}: {
  params: Promise<{ offeringId: string }>;
  searchParams: Promise<{ unit?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("assignments.lesson.view");
  const [{ offeringId }, sp, viewer] = await Promise.all([params, searchParams, classesViewer(session)]);
  const id = Number(offeringId);
  const x = await findPlanSubject(id);
  if (!x || !viewer.sees({ offeringId: id, staffIds: [] })) notFound();
  const today = todayKolkataIso();
  const ay = { ayId: x.ayId, startDate: x.startDate, endDate: x.endDate };
  const isOver = !!x.endDate && x.endDate < today;

  const [{ plans, ready }, { units: allUnits }, canEdit, hoursByCc, teachersBy, yearsOf, { letterhead, principalName }] = await Promise.all([
    loadPlans({ ay, offeringIds: [id], batchId: x.batchId }),
    listSyllabusUnits([x.courseId], { includeInactive: true }),
    mayPlan(session, x),
    listHours([x.ccId]),
    listTeachers([id]),
    listYearsOfSubject(x),
    loadLetterhead(),
  ]);
  const plan = plans.get(id)!;
  const planned = new Set(plan.topics.map((t) => t.unitId));
  // A unit switched off later stays here while it has topics.
  const units = allUnits.filter((u) => u.isActive || planned.has(u.unitId));
  const elsewhere = ready && yearsOf.length > 1 ? await listUnitsOfOtherYears(x) : new Map<number, number>();
  const curriculumHref = hasPermission(session, "curriculum.course.view") ? `/curriculum/courses?courseId=${x.courseId}` : null;
  const teachers = teachersBy.get(id) ?? [];
  const hours = hoursByCc.get(x.ccId) ?? new Map<string, number>();
  const needed = (hours.get("theory") ?? 0) + (hours.get("practical") ?? 0);

  const hero = (print: boolean) => (
    <SkyHero
      back={{ href: PLANS_PATH }}
      badge={`${x.batchName}, ${ordinalYear(x.yearNo)}`}
      badgeText={isOver ? `${x.ayLabel}, finished` : x.ayLabel}
      title={x.title}
      text={x.code}
      actions={
        print ? (
          <>
            {canEdit ? (
              <Link href={`${planPath(id)}/taught`} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                <Check size={15} aria-hidden /> Taught already
              </Link>
            ) : null}
            <PrintButton doc="lesson-plans" />
          </>
        ) : null
      }
    />
  );
  const banners = (
    <div className={p.messages}>
      <SkyBanner tone="error" message={sp.error ?? (ready ? undefined : PLANS_PENDING)} />
      <SkyBanner tone="ok" message={sp.notice} />
    </div>
  );

  // ---------------------------------------------------------------- No plan yet
  if (plan.topics.length === 0) {
    const free = units.filter((u) => !elsewhere.has(u.unitId));
    const total = free.reduce((n, u) => n + u.hours, 0);
    const [copies, minutes] = canEdit && ready ? await Promise.all([listPlansToCopy(x), classMinutes(x)]) : [[], null];
    return (
      <SkyPage>
        {hero(false)}
        {banners}
        {!canEdit || !ready ? (
          <SkyEmpty icon={<ChevronDown size={22} aria-hidden />} title={isOver ? "No plan was made" : "No plan yet"} />
        ) : (
          <div className={p.start}>
            <section className={sky.card}>
              <h2>Make it from the syllabus</h2>
              {free.length === 0 ? (
                <p>
                  {units.length === 0 ? "This subject has no units yet." : `All its units are planned in ${ordinalYear([...elsewhere.values()][0])}.`}
                  {curriculumHref && units.length === 0 ? (
                    <>
                      {" "}
                      <Link href={curriculumHref} className={st.link}>
                        Add them in the Curriculum
                      </Link>
                    </>
                  ) : null}
                </p>
              ) : (
                <>
                  <p>
                    {plural(free.length, "unit")}, {plural(total, "hour")}. Every topic gets its classes, and the dates come from the timetable.
                    {minutes && minutes.theory !== 60 ? ` A class is ${minutes.theory} minutes.` : ""}
                  </p>
                  {yearsOf.length > 1 ? (
                    <p>
                      This subject is taught in {yearsOf.map(ordinalYear).join(" and ")}. Tick the units for {ordinalYear(x.yearNo)}
                      {needed > 0 ? `, which has ${plural(needed, "hour")}` : ""}.
                    </p>
                  ) : null}
                  <StartForm
                    offeringId={id}
                    needed={needed}
                    units={
                      yearsOf.length > 1
                        ? free.map((u) => ({ unitId: u.unitId, hours: u.hours, label: `${unitLabel(u)}: ${u.title} (${plural(u.hours, "hour")})` }))
                        : null
                    }
                  />
                </>
              )}
            </section>
            {copies.length > 0 ? (
              <section className={sky.card}>
                <h2>Copy from another batch</h2>
                <p>The topics, classes and lesson details come along. The dates are worked out new.</p>
                <CopyForm offeringId={id} plans={copies} />
              </section>
            ) : null}
          </div>
        )}
      </SkyPage>
    );
  }

  // ---------------------------------------------------------------- The plan
  const canMaterials = hasPermission(session, "assignments.material.view");
  const { materials } = canMaterials ? await listMaterials([id]) : { materials: [] };
  const topicsOf = (u: Unit) => plan.topics.filter((t) => t.unitId === u.unitId);
  const taught = plan.topics.filter((t) => t.taught).length;
  const left = PLAN_KINDS.map((kind) => ({ kind, n: plan.topics.reduce((n, t) => n + (t.kind === kind ? t.left : 0), 0) }));
  const needs = left.reduce((n, k) => n + k.n, 0);
  const comes = plan.coming.theory + plan.coming.practical;
  const both = left.every((k) => k.n > 0) || (plan.coming.theory > 0 && plan.coming.practical > 0);
  const split = (n: Record<PlanKind, number>) => (both ? ` ${n.theory} theory, ${n.practical} practical` : "");
  const toCheck = units.filter((u) => u.isActive && u.needsCheck).length;
  // Of a subject taught in two years only some units belong to this one.
  const unitHours = (kind: PlanKind) =>
    units.reduce((n, u) => n + (!u.isActive ? 0 : kind === "practical" ? u.practicalHours : u.hours - u.practicalHours), 0);
  const inUnits = unitHours("theory") + unitHours("practical");
  const hoursOff =
    yearsOf.length > 1 || needed === 0 || inUnits === 0 || inUnits === needed
      ? []
      : PLAN_KINDS.map((kind) => ({ kind, needed: hours.get(kind) ?? 0, inUnits: unitHours(kind) })).filter((k) => k.needed !== k.inUnits);
  const short = isOver ? [] : shortKinds(plan.topics, plan.coming);
  const { standing } = plan;
  const canTimetable = hasPermission(session, "academics.timetable.view");
  const tone =
    standing.key === "short" || standing.key === "not_taught" ? sky.pillRed : standing.key === "behind" ? sky.pillAmber : standing.key === "no_timetable" ? sky.pillGrey : sky.pillGreen;

  const notes = [
    standing.key === "no_timetable" ? (
      <li key="tt">
        The dates come when the subject is on the{" "}
        {canTimetable ? <Link href={`/academics/timetable?view=batch&batchId=${x.batchId}&ayId=${x.ayId}`}>timetable</Link> : "timetable"}.
      </li>
    ) : (
      short.map((k) => (
        <li key={k.kind}>
          <span className={p.bad}>
            {KIND[k.kind]} needs {plural(k.classes, "class", "classes")} more than are left this year.
          </span>{" "}
          Give topics fewer classes, or add classes to the{" "}
          {canTimetable ? <Link href={`/academics/timetable?view=batch&batchId=${x.batchId}&ayId=${x.ayId}`}>timetable</Link> : "timetable"}.
        </li>
      ))
    ),
    standing.key === "behind" ? (
      <li key="behind">
        <span className={p.late}>At an even pace, {plural(standing.classes, "more class", "more classes")} of the plan would be done by now.</span>
      </li>
    ) : null,
    plan.withoutAttendance > 0 ? (
      <li key="open">
        {plural(plan.withoutAttendance, "class has", "classes have")} no attendance yet, so {plan.withoutAttendance === 1 ? "its topic is" : "their topics are"} not
        counted.{" "}
        {hasPermission(session, "attendance.session.take") ? <Link href={`/attendance/taken?offeringId=${id}&show=not_marked`}>Take attendance</Link> : null}
      </li>
    ) : null,
    plan.outsidePlan > 0 ? (
      <li key="outside">
        {plural(plan.outsidePlan, "class was", "classes were")} held without a topic of this plan.{" "}
        {hasPermission(session, "attendance.session.take") ? <Link href={`/attendance/taken?offeringId=${id}`}>See the classes</Link> : null}
      </li>
    ) : null,
    ...(canEdit ? hoursOff : []).map((k) => (
      <li key={`h${k.kind}`}>
        {KIND[k.kind]}: the Curriculum has {plural(k.needed, "hour")}, the units {k.inUnits === 0 ? "none" : `add up to ${k.inUnits}`}.
      </li>
    )),
    canEdit && toCheck > 0 ? (
      <li key="check">
        The units were prepared from the Indian Nursing Council syllabus and are not checked yet.{" "}
        {curriculumHref ? <Link href={curriculumHref}>Check them</Link> : null}
      </li>
    ) : null,
  ]
    .flat()
    .filter(Boolean);

  const parts = [...new Set(units.map((u) => u.part))];
  const next = plan.topics.find((t) => !t.taught);
  const openUnit = Number(sp.unit) || next?.unitId;

  const when = (t: Topic) => {
    if (t.taught) return { text: `Taught ${days(t.from, t.to) ?? ""}`, none: false };
    const span = days(t.dates[0] ?? null, t.dates.at(-1) ?? null);
    if (t.had > 0) return { text: `${t.had} of ${t.classes} classes done${span ? `, next ${formatIndiaDate(t.dates[0])}` : ""}`, none: false };
    if (span && t.dates.length === t.left) return { text: span, none: false };
    if (standing.key === "no_timetable") return { text: "–", none: false };
    return { text: isOver ? "Not taught" : span ? `${formatIndiaDate(t.dates[0])}, too few classes` : "No class left", none: true };
  };

  const unitBlock = (u: Unit) => {
    const own = topicsOf(u);
    const done = own.filter((t) => t.taught).length;
    const dates = own.flatMap((t) => (t.taught ? [t.from, t.to] : [t.from, ...t.dates])).filter((d): d is string => d !== null).sort();
    const other = elsewhere.get(u.unitId);
    return (
      <details key={u.unitId} className={`${p.unit} ${own.length > 0 && done === own.length ? p.done : ""}`} open={u.unitId === openUnit}>
        <summary>
          <span className={p.no}>{u.unitNo}</span>
          <span className={p.unitName}>
            <strong>{u.title}</strong>
            {!u.isActive ? <small>Not in the syllabus any more</small> : null}
          </span>
          <span className={p.unitMeta}>{days(dates[0] ?? null, dates.at(-1) ?? null)}</span>
          <span className={p.unitMeta}>
            {own.length > 0 ? `${done} of ${plural(own.length, "topic")} taught` : other ? `Planned in ${ordinalYear(other)}` : "No topics"}
          </span>
          <ChevronDown size={18} aria-hidden />
        </summary>
        {own.length > 0 ? (
          <ul className={p.topics}>
            {own.map((t) => {
              const w = when(t);
              return (
                <li key={t.planId}>
                  <Link href={`${planPath(id)}/topics/${t.planId}`} className={p.topic}>
                    {t.taught ? <Check size={17} className={p.tick} aria-hidden /> : <span aria-hidden />}
                    <span>
                      {t.topic}
                      {t.kind === "practical" ? <span className={`${sky.pill} ${sky.pillSky} ${p.kind}`}>Practical</span> : null}
                    </span>
                    <span className={p.when}>{plural(t.classes, "class", "classes")}</span>
                    <span className={`${p.when} ${w.none ? p.none : ""}`}>
                      {w.text}
                      {t.teachers.length > 0 ? <small>{t.teachers.join(", ")}</small> : null}
                    </span>
                    <ChevronRight size={16} aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        ) : null}
        <div className={p.unitFoot}>
          <span>
            {plural(u.hours, "hour")} in the syllabus{u.practicalHours > 0 ? `, ${u.practicalHours} practical` : ""}
          </span>
          {canEdit && (u.isActive || own.length > 0) ? (
            <Link href={`${planPath(id)}/units/${u.unitId}`} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
              {own.length > 0 ? "Change topics" : "Add topics"}
            </Link>
          ) : null}
          {canMaterials ? (
            <Link href={`${materialsPath(id)}#unit-${u.unitId}`} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
              Study materials ({materials.filter((k) => k.unitId === u.unitId).length})
            </Link>
          ) : null}
        </div>
      </details>
    );
  };

  const people = teachers.filter((t) => t.status === "active" && rolesOf(t.role).some((r) => r !== "clinical"));
  return (
    <SkyPage>
      <div className={st.noPrint}>
        {hero(true)}
        {banners}
        <section className={`${sky.card} ${p.summary}`}>
          <dl className={p.figures}>
            <div>
              <dt>Topics taught</dt>
              <dd>
                {taught} <small>of {plan.topics.length}</small>
              </dd>
            </div>
            <div>
              <dt>Hours held</dt>
              <dd>
                {hoursText(plan.hoursHeld * 60)} {needed > 0 ? <small>of {needed}</small> : null}
              </dd>
            </div>
            {!isOver ? (
              <>
                <div>
                  <dt>Classes needed</dt>
                  <dd>
                    {needs}
                    <small>{split({ theory: left[0].n, practical: left[1].n })}</small>
                  </dd>
                </div>
                <div>
                  <dt>Classes left this year</dt>
                  <dd>
                    {comes}
                    <small>{split(plan.coming)}</small>
                  </dd>
                </div>
              </>
            ) : null}
            <div>
              <dt className="sr-only">Plan</dt>
              <dd>
                <span className={`${sky.pill} ${tone}`}>{standingText(standing)}</span>
              </dd>
            </div>
          </dl>
          {notes.length > 0 ? <ul className={p.notes}>{notes}</ul> : null}
        </section>
        {parts.map((part) => {
          const own = units.filter((u) => u.part === part);
          return (
            <Fragment key={part ?? ""}>
              {part !== null || parts.length > 1 ? (
                <h2 className={p.part}>
                  {part ?? "Other units"}
                  <small>{plural(own.reduce((n, u) => n + u.hours, 0), "hour")}</small>
                </h2>
              ) : null}
              <section className={sky.card}>{own.map(unitBlock)}</section>
            </Fragment>
          );
        })}
      </div>

      <div className={p.paper}>
        <PaperHead letterhead={letterhead} />
        <h1>Lesson plan: {x.title}</h1>
        <p>
          {[
            x.batchName,
            ordinalYear(x.yearNo),
            x.ayLabel,
            people.length > 0 ? `Teacher: ${people.map((t) => t.name).join(", ")}` : null,
            `${taught} of ${plan.topics.length} topics taught on ${formatIndiaDate(today)}`,
          ]
            .filter(Boolean)
            .join(" · ")}
        </p>
        <table>
          <thead>
            <tr>
              <th>Topic</th>
              <th className={p.narrow}>Type</th>
              <th className={p.narrow}>Classes</th>
              <th className={p.date}>Planned</th>
              <th className={p.date}>Taught</th>
              <th className={p.teacher}>Teacher</th>
            </tr>
          </thead>
          <tbody>
            {units
              .filter((u) => topicsOf(u).length > 0)
              .map((u) => (
                <Fragment key={u.unitId}>
                  <tr className={p.unitLine}>
                    <th colSpan={6}>
                      {unitLabel(u)}: {u.title} ({plural(u.hours, "hour")})
                    </th>
                  </tr>
                  {topicsOf(u).map((t) => (
                    <tr key={t.planId}>
                      <td>{t.topic}</td>
                      <td className={p.narrow}>{KIND[t.kind]}</td>
                      <td className={p.narrow}>{t.classes}</td>
                      <td>{t.taught ? "" : days(t.dates[0] ?? null, t.dates.at(-1) ?? null)}</td>
                      <td>{t.taught ? days(t.from, t.to) : t.had > 0 ? `${t.had} of ${t.classes} classes` : ""}</td>
                      <td>{t.teachers.join(", ")}</td>
                    </tr>
                  ))}
                </Fragment>
              ))}
          </tbody>
        </table>
        <PaperSigns signs={[people.length === 1 ? [people[0].name, "Subject teacher"] : ["Subject teacher"], principalSignatureLines(principalName)]} />
      </div>
    </SkyPage>
  );
}
