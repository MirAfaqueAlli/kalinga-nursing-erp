import { ChevronRight, FolderOpen } from "lucide-react";
import Link from "next/link";

import c from "@/components/academics/academics.module.css";
import p from "@/components/academics/lesson-plans.module.css";
import m from "@/components/academics/materials.module.css";
import a from "@/components/admissions/admissions.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { listYearSpans } from "@/lib/academic-calendar";
import { requirePermission } from "@/lib/auth";
import { ordinalYear } from "@/lib/batch-rules";
import { classesViewer } from "@/lib/classes-taken";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { listMaterials, listUnitsPlannedElsewhere, MATERIALS_PATH, MATERIALS_PENDING, materialsPath } from "@/lib/materials";
import { listSubjectBatches, listSubjects, type Subject } from "@/lib/subjects";
import { listSyllabusUnits } from "@/lib/syllabus-units";

/** One row per subject: how many of its units have notes, slides or links. Teachers see their own, the Principal all. */
export default async function MaterialsPage({
  searchParams,
}: {
  searchParams: Promise<{ ayId?: string; batchId?: string; show?: string; q?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("assignments.material.view");
  const [sp, years, viewer] = await Promise.all([searchParams, listYearSpans(), classesViewer(session)]);
  const today = todayKolkataIso();
  const ay = years.find((y) => y.ayId === Number(sp.ayId)) ?? years.find((y) => y.isCurrent === 1) ?? years[0];
  if (!ay) {
    return (
      <SkyPage>
        <SkyHero back={{ href: "/academics" }} badge="Academics" title="Study Materials" />
        <SkyEmpty icon={<FolderOpen size={22} aria-hidden />} title="Add an academic year first" />
      </SkyPage>
    );
  }
  const batches = await listSubjectBatches(ay);
  const seen = (await listSubjects({ ayId: ay.ayId, batchIds: batches.map((b) => b.batchId), today })).filter(
    (x) => x.isActive && viewer.sees({ offeringId: x.offeringId, staffIds: [] }),
  );
  const ids = seen.map((x) => x.offeringId);
  const [{ materials, ready }, { units }, elsewhere] = await Promise.all([
    listMaterials(ids),
    listSyllabusUnits(seen.map((x) => x.courseId)),
    listUnitsPlannedElsewhere(ids),
  ]);
  const has = new Map(
    seen.map((x) => {
      const own = materials.filter((k) => k.offeringId === x.offeringId);
      const withSome = new Set(own.map((k) => k.unitId));
      const expected = units.filter((u) => u.courseId === x.courseId && (withSome.has(u.unitId) || !elsewhere.get(x.offeringId)?.has(u.unitId)));
      return [
        x.offeringId,
        { files: own.length, units: expected.length, covered: expected.filter((u) => withSome.has(u.unitId)).length, last: own[0]?.addedOn ?? null },
      ];
    }),
  );

  const onlyEmpty = sp.show === "none";
  const q = (sp.q ?? "").trim();
  const term = q.toLowerCase();
  const batchId = batches.some((b) => b.batchId === Number(sp.batchId)) ? Number(sp.batchId) : 0;
  const found = seen.filter(
    (x) =>
      (!batchId || x.batchId === batchId) &&
      (!term || [x.title, x.code, ...x.teachers.map((t) => t.name)].some((v) => v.toLowerCase().includes(term))),
  );
  const empty = (x: Subject) => has.get(x.offeringId)!.files === 0;
  const shown = onlyEmpty ? found.filter(empty) : found;
  const groups = batches.map((b) => ({ ...b, rows: shown.filter((x) => x.batchId === b.batchId) })).filter((b) => b.rows.length > 0);

  const kept: Record<string, string> = {
    ...(sp.ayId ? { ayId: String(ay.ayId) } : {}),
    ...(batchId ? { batchId: String(batchId) } : {}),
    ...(q ? { q } : {}),
  };
  const tab = (value: "" | "none", label: string, n: number) => ({
    label,
    value: n,
    href: `${MATERIALS_PATH}?${new URLSearchParams({ ...kept, ...(value ? { show: value } : {}) })}`,
    active: onlyEmpty === (value === "none"),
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
    const n = has.get(x.offeringId)!;
    return (
      <li key={x.offeringId}>
        <Link href={materialsPath(x.offeringId)} className={`${p.row} ${m.row}`}>
          <span>
            <strong>{x.title}</strong>
            <small>{x.code}</small>
          </span>
          <span>
            {x.teachers.length === 0 ? (
              <span className={c.missing}>No teacher</span>
            ) : x.teachers.length === 1 ? (
              x.teachers[0].name
            ) : (
              `${x.teachers.length} teachers`
            )}
          </span>
          <span className={p.num}>
            {n.units > 0 ? `${n.covered} of ${n.units}` : "–"}
            <em> units</em>
          </span>
          <span className={p.num}>
            {n.files}
            <em> {n.files === 1 ? "material" : "materials"}</em>
          </span>
          <span className={p.num}>{n.last ? formatIndiaDate(n.last.slice(0, 10)) : <span aria-hidden>–</span>}</span>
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
        title="Study Materials"
        tabs={seen.length > 0 ? [tab("", "All", found.length), tab("none", "Nothing yet", found.filter(empty).length)] : undefined}
        tabsLabel="Subjects"
      />
      <SkyBanner tone="error" message={sp.error ?? (ready ? undefined : MATERIALS_PENDING)} />
      <SkyBanner tone="ok" message={sp.notice} />

      {seen.length > 5 || selects.length > 0 ? (
        <LeaveFilter
          key={`${q}-${batchId}-${ay.ayId}`}
          action={MATERIALS_PATH}
          hidden={{ ...(onlyEmpty ? { show: "none" } : {}) }}
          q={seen.length > 5 ? q : undefined}
          searchLabel="Search subjects and teachers"
          searchPlaceholder="Subject or teacher"
          selects={selects}
          clearHref={q || batchId ? MATERIALS_PATH : null}
        />
      ) : null}

      {groups.length === 0 ? (
        <SkyEmpty
          icon={<FolderOpen size={22} aria-hidden />}
          title={
            seen.length === 0
              ? viewer.all
                ? `No subjects in ${ay.label}`
                : `You don't teach a subject in ${ay.label}`
              : onlyEmpty
                ? "Every subject has materials"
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
              <div className={`${p.head} ${m.row}`} aria-hidden>
                <span>Subject</span>
                <span>Teacher</span>
                <span>Units with material</span>
                <span>Materials</span>
                <span>Last added</span>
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
