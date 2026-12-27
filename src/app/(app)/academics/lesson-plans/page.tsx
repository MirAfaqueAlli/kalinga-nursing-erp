import { ChevronRight, ListChecks } from "lucide-react";
import Link from "next/link";

import p from "@/components/academics/lesson-plans.module.css";
import c from "@/components/academics/academics.module.css";
import a from "@/components/admissions/admissions.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { listYearSpans } from "@/lib/academic-calendar";
import { requirePermission } from "@/lib/auth";
import { ordinalYear } from "@/lib/batch-rules";
import { classesViewer } from "@/lib/classes-taken";
import { todayKolkataIso } from "@/lib/leave-rules";
import { isProblem, standingText, type PlanStanding } from "@/lib/lesson-plan-rules";
import { loadPlans, PLANS_PATH, planPath } from "@/lib/lesson-plans";
import { listSubjectBatches, listSubjects, type Subject } from "@/lib/subjects";
import { PLANS_PENDING } from "@/lib/syllabus-units";

type Show = "" | "behind" | "none";
const pill = (x: PlanStanding) =>
  x.key === "short" || x.key === "not_taught"
    ? sky.pillRed
    : x.key === "behind"
      ? sky.pillAmber
      : x.key === "none" || x.key === "no_timetable"
        ? sky.pillGrey
        : sky.pillGreen;

/** One row per subject: hours, topics and whether its plan is on time. Teachers see their own, the Principal all. */
export default async function LessonPlansPage({
  searchParams,
}: {
  searchParams: Promise<{ ayId?: string; batchId?: string; show?: string; q?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("assignments.lesson.view");
  const [sp, years, viewer] = await Promise.all([searchParams, listYearSpans(), classesViewer(session)]);
  const today = todayKolkataIso();
  const ay = years.find((y) => y.ayId === Number(sp.ayId)) ?? years.find((y) => y.isCurrent === 1) ?? years[0];
  if (!ay) {
    return (
      <SkyPage>
        <SkyHero back={{ href: "/academics" }} badge="Academics" title="Lesson Plans" />
        <SkyEmpty icon={<ListChecks size={22} aria-hidden />} title="Add an academic year first" />
      </SkyPage>
    );
  }
  const batches = await listSubjectBatches(ay);
  const seen = (await listSubjects({ ayId: ay.ayId, batchIds: batches.map((b) => b.batchId), today })).filter(
    (x) => x.isActive && viewer.sees({ offeringId: x.offeringId, staffIds: [] }),
  );
  const { plans, ready } = await loadPlans({ ay, offeringIds: seen.map((x) => x.offeringId) });

  const show: Show = sp.show === "behind" || sp.show === "none" ? sp.show : "";
  const q = (sp.q ?? "").trim();
  const batchId = batches.some((b) => b.batchId === Number(sp.batchId)) ? Number(sp.batchId) : 0;
  const needed = (x: Subject) => (x.hours.get("theory") ?? 0) + (x.hours.get("practical") ?? 0);
  /** Only clinical hours: planned with the hospital postings, not topic by topic. */
  const onlyHospital = (x: Subject) => needed(x) === 0 && x.hours.size > 0 && plans.get(x.offeringId)!.topics.length === 0;
  const hasNone = (x: Subject) => !onlyHospital(x) && plans.get(x.offeringId)!.standing.key === "none";
  const term = q.toLowerCase();
  const found = seen.filter(
    (x) =>
      (!batchId || x.batchId === batchId) &&
      (!term || [x.title, x.code, ...x.teachers.map((t) => t.name)].some((v) => v.toLowerCase().includes(term))),
  );
  const inTab: Record<Show, (x: Subject) => boolean> = {
    "": () => true,
    behind: (x) => isProblem(plans.get(x.offeringId)!.standing),
    none: hasNone,
  };
  const shown = found.filter(inTab[show]);
  const groups = batches.map((b) => ({ ...b, rows: shown.filter((x) => x.batchId === b.batchId) })).filter((b) => b.rows.length > 0);

  const kept: Record<string, string> = {
    ...(sp.ayId ? { ayId: String(ay.ayId) } : {}),
    ...(batchId ? { batchId: String(batchId) } : {}),
    ...(q ? { q } : {}),
  };
  const tab = (value: Show, label: string) => ({
    label,
    value: found.filter(inTab[value]).length,
    href: `${PLANS_PATH}?${new URLSearchParams({ ...kept, ...(value ? { show: value } : {}) })}`,
    active: show === value,
  });
  const withSubjects = batches.filter((b) => seen.some((x) => x.batchId === b.batchId));
  const selects = [
    ...(withSubjects.length > 1
      ? [
          {
            name: "batchId",
            label: "Batch",
            value: batchId ? String(batchId) : "",
            options: [{ value: "", label: "All batches" }, ...withSubjects.map((b) => ({ value: String(b.batchId), label: b.name }))],
          },
        ]
      : []),
    ...(years.length > 1
      ? [{ name: "ayId", label: "Academic year", value: String(ay.ayId), options: years.map((y) => ({ value: String(y.ayId), label: y.label })) }]
      : []),
  ];

  const row = (x: Subject) => {
    const plan = plans.get(x.offeringId)!;
    const hours = needed(x);
    const taught = plan.topics.filter((t) => t.taught).length;
    const hospital = onlyHospital(x);
    const [first] = x.teachers;
    return (
      <li key={x.offeringId}>
        <Link href={planPath(x.offeringId)} className={p.row}>
          <span>
            <strong>{x.title}</strong>
            <small>{x.code}</small>
          </span>
          <span>
            {x.teachers.length === 0 ? (
              <span className={c.missing}>No teacher</span>
            ) : x.teachers.length === 1 ? (
              first.name
            ) : (
              `${x.teachers.length} teachers`
            )}
          </span>
          <span className={p.num}>
            {hours > 0 ? `${plan.hoursHeld} of ${hours}` : "–"}
            <em> hours</em>
          </span>
          <span className={p.num}>
            {plan.topics.length > 0 ? (
              <>
                {taught} of {plan.topics.length}
                <em> topics</em>
              </>
            ) : (
              <span aria-hidden>–</span>
            )}
          </span>
          <span>
            <span className={`${sky.pill} ${hospital ? sky.pillGrey : pill(plan.standing)}`}>
              {hospital ? "Hospital duty only" : standingText(plan.standing)}
            </span>
          </span>
          <ChevronRight size={18} aria-hidden />
        </Link>
      </li>
    );
  };

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/academics" }}
        badge="Academics"
        badgeText={ay.endDate && ay.endDate < today ? `${ay.label}, finished` : ay.label}
        title="Lesson Plans"
        tabs={seen.length > 0 ? [tab("", "All"), tab("behind", "Behind"), tab("none", "No plan yet")] : undefined}
        tabsLabel="Plans"
      />
      <SkyBanner tone="error" message={sp.error ?? (ready ? undefined : PLANS_PENDING)} />
      <SkyBanner tone="ok" message={sp.notice} />

      {seen.length > 5 || selects.length > 0 ? (
        <LeaveFilter
          key={`${q}-${batchId}-${ay.ayId}`}
          action={PLANS_PATH}
          hidden={{ ...(show ? { show } : {}) }}
          q={seen.length > 5 ? q : undefined}
          searchLabel="Search subjects and teachers"
          searchPlaceholder="Subject or teacher"
          selects={selects}
          clearHref={q || batchId ? PLANS_PATH : null}
        />
      ) : null}

      {groups.length === 0 ? (
        <SkyEmpty
          icon={<ListChecks size={22} aria-hidden />}
          title={
            seen.length === 0
              ? viewer.all
                ? `No subjects in ${ay.label}`
                : `You don't teach a subject in ${ay.label}`
              : show === "behind"
                ? "No subject is behind"
                : show === "none"
                  ? "Every subject has a plan"
                  : "Nothing found"
          }
        />
      ) : (
        <div className={c.batchCards}>
          {groups.map((b) => (
            <section key={b.batchId} className={`${sky.card} ${sky.rise}`}>
              <div className={`${a.cardHead} ${st.pad}`}>
                <h2 className={c.headTitle}>
                  {b.name}
                  {b.yearNo ? <small>{ordinalYear(b.yearNo)}</small> : null}
                </h2>
              </div>
              <div className={p.head} aria-hidden>
                <span>Subject</span>
                <span>Teacher</span>
                <span>Hours</span>
                <span>Topics</span>
                <span>Plan</span>
                <span />
              </div>
              <ul className={p.rows}>{b.rows.map(row)}</ul>
            </section>
          ))}
        </div>
      )}
    </SkyPage>
  );
}
