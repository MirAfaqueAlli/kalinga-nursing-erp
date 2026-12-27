import { GraduationCap, Plus } from "lucide-react";
import Link from "next/link";

import st from "@/components/structure/structure.module.css";
import {
  SkyBand,
  SkyEmpty,
  SkyHero,
  SkyPage,
  shortCode,
  sky,
} from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  batchDisplayName,
  batchYearOfStudy,
  isOpenBatch,
  ordinalYear,
} from "@/lib/batch-rules";
import { getBatchStates } from "@/lib/batch-states";
import { getCollegeStructureTree } from "@/lib/structure";

type Tree = Awaited<ReturnType<typeof getCollegeStructureTree>>;
type Batch = Tree["batches"][number];

const plural = (n: number, one: string, many = `${one}s`) =>
  `${n} ${n === 1 ? one : many}`;

export default async function CollegeStructurePage() {
  const session = await requirePermission("core.structure.view");
  const [tree, states] = await Promise.all([getCollegeStructureTree(), getBatchStates()]);
  const stateOf = (batchId: number) => states.get(batchId)?.state;
  const canProgrammes = hasPermission(session, "core.programme.view");

  const currentYear = tree.academicYears.find((y) => y.isCurrent === 1) ?? null;
  const ayStartYear = currentYear?.startDate
    ? Number(currentYear.startDate.slice(0, 4))
    : null;

  const activeProgrammes = tree.programmes.filter((p) => p.isActive === 1);
  const activeIds = new Set(activeProgrammes.map((p) => p.programmeId));
  const runningBatches = tree.batches.filter(
    (b) => stateOf(b.batchId) === "current" && activeIds.has(b.programmeId),
  ).length;
  const activeDepts = tree.departments.filter((d) => d.isActive === 1).length;
  const deptName = new Map(tree.departments.map((d) => [d.deptId, d.name]));
  const totalStudents = tree.currentEnrollments.reduce(
    (s, e) => s + e.count,
    0,
  );
  // Live programmes first, switched-off ones after.
  const programmes = [
    ...activeProgrammes,
    ...tree.programmes.filter((p) => p.isActive !== 1),
  ];

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={currentYear?.label ?? "No current year"}
        title="College Structure"
      />

      <div className={st.bandWrap}>
        <SkyBand
          label="College figures"
          items={[
            {
              label: "Programmes",
              value: activeProgrammes.length,
              href: canProgrammes ? "/core/programmes" : undefined,
            },
            {
              label: runningBatches === 1 ? "Batch running" : "Batches running",
              value: runningBatches,
            },
            { label: "Students this year", value: totalStudents },
            {
              label: "Departments",
              value: activeDepts,
              href: "/core/departments",
            },
          ]}
        />
      </div>

      {programmes.length === 0 ? (
        <SkyEmpty
          icon={<GraduationCap size={22} />}
          title="No programmes yet."
          action={
            canProgrammes ? (
              <Link
                href="/core/programmes"
                className={`${sky.button} ${sky.primary}`}
              >
                Add a programme
              </Link>
            ) : null
          }
        />
      ) : (
        <div className={`${st.cards} ${sky.rise}`}>
          {programmes.map((prog) => {
            const progBatches = tree.batches.filter(
              (b) => b.programmeId === prog.programmeId,
            );
            const open = progBatches.filter((b) => isOpenBatch(stateOf(b.batchId)));
            const older = [
              { label: "passed out", list: progBatches.filter((b) => stateOf(b.batchId) === "passed_out") },
              { label: "switched off", list: progBatches.filter((b) => stateOf(b.batchId) === "off") },
            ].filter((g) => g.list.length > 0);
            const progStudents = tree.currentEnrollments
              .filter((e) => progBatches.some((b) => b.batchId === e.batchId))
              .reduce((s, e) => s + e.count, 0);
            const live = prog.isActive === 1;
            const line = [
              plural(prog.durationYears, "year"),
              prog.totalSemesters > 0
                ? `${prog.totalSemesters} semesters`
                : "Year-wise",
              deptName.get(prog.deptId),
              plural(progStudents, "student"),
            ]
              .filter(Boolean)
              .join(" · ");
            return (
              <section
                key={prog.programmeId}
                className={`${sky.card} ${live ? "" : st.off}`}
              >
                <div className={st.progHead}>
                  <div className={r.who}>
                    <span className={r.code} aria-hidden>
                      {shortCode(prog.name)}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <h2 className={r.name} style={{ margin: 0 }}>
                        {prog.name}
                        {live ? null : (
                          <span
                            className={`${sky.pill} ${sky.pillGrey}`}
                            style={{ marginLeft: 8 }}
                          >
                            Switched off
                          </span>
                        )}
                      </h2>
                      <span className={r.sub}>{line}</span>
                    </div>
                  </div>
                  <Link href="/admissions/batches">Batches →</Link>
                </div>

                <div className={st.body}>
                  {open.length === 0 ? (
                    live ? (
                      <div className={st.empty}>
                        No batch running
                        <Link
                          href="/admissions/batches"
                          className={`${sky.button} ${sky.ghost} ${sky.small}`}
                        >
                          <Plus size={14} aria-hidden /> Add batch
                        </Link>
                      </div>
                    ) : null
                  ) : (
                    <div className={st.batches}>
                      {open.map((b) => (
                        <BatchTile
                          key={b.batchId}
                          batch={b}
                          toComplete={
                            stateOf(b.batchId) === "course_over"
                              ? (states.get(b.batchId)?.students ?? 0)
                              : 0
                          }
                          tree={tree}
                          ayStartYear={ayStartYear}
                          durationYears={prog.durationYears}
                        />
                      ))}
                    </div>
                  )}

                  {older.map((g) => (
                    <details key={g.label} className={st.closed}>
                      <summary>
                        {plural(g.list.length, "batch", "batches")} {g.label}
                      </summary>
                      <ul>
                        {g.list.map((b) => (
                          <li key={b.batchId}>
                            {batchDisplayName({
                              name: b.name,
                              startYear: Number(b.startYear),
                              endYear: Number(b.endYear),
                            })}
                          </li>
                        ))}
                      </ul>
                    </details>
                  ))}
                </div>
              </section>
            );
          })}
        </div>
      )}
    </SkyPage>
  );
}

function BatchTile({
  batch: b,
  toComplete,
  tree,
  ayStartYear,
  durationYears,
}: {
  batch: Batch;
  /** Students left in a batch whose course is over; they are enrolled in an earlier year. */
  toComplete: number;
  tree: Tree;
  ayStartYear: number | null;
  durationYears: number;
}) {
  const rows = tree.currentEnrollments.filter((e) => e.batchId === b.batchId);
  const students = rows.reduce((s, e) => s + e.count, 0);
  const sections = tree.sections.filter(
    (s) => s.batchId === b.batchId && s.isActive === 1,
  );
  const noSection = rows
    .filter((e) => e.sectionId == null)
    .reduce((s, e) => s + e.count, 0);

  // Prefer the year students are actually enrolled in; fall back to the batch's start year.
  const enrolledYears = [...new Set(rows.map((e) => e.yearNo))].sort();
  const expected = batchYearOfStudy(
    Number(b.startYear),
    ayStartYear,
    durationYears,
  );
  const yearText =
    enrolledYears.length > 0
      ? enrolledYears.map(ordinalYear).join(" & ")
      : expected === "not_started"
        ? "Not started"
        : expected === "finished"
          ? "Course finished"
          : typeof expected === "number"
            ? ordinalYear(expected)
            : null;

  return (
    <div className={st.batch}>
      <div className={st.batchTop}>
        <div style={{ minWidth: 0 }}>
          <strong>
            {batchDisplayName({
              name: b.name,
              startYear: Number(b.startYear),
              endYear: Number(b.endYear),
            })}
          </strong>
          <span className={st.meta}>
            {toComplete > 0 ? (
              <span className={st.amber}>
                Course over · {plural(toComplete, "student")} to complete
              </span>
            ) : (
              [yearText, plural(students, "student")]
                .filter(Boolean)
                .join(" · ")
            )}
          </span>
          <span className={st.meta}>
            {b.coordinatorName ? (
              `Coordinator: ${b.coordinatorName}`
            ) : (
              <span className={st.amber}>No coordinator</span>
            )}
          </span>
        </div>
        <Link href={`/students/directory?batchId=${b.batchId}`}>
          Students →
        </Link>
      </div>

      <div className={st.chips}>
        {sections.length === 0 ? (
          <span className={`${sky.pill} ${sky.pillGrey}`}>No sections</span>
        ) : (
          sections.map((sec) => {
            const inSec = rows
              .filter((e) => e.sectionId === sec.sectionId)
              .reduce((s, e) => s + e.count, 0);
            const full = sec.capacity > 0 && inSec >= sec.capacity;
            return (
              <span
                key={sec.sectionId}
                className={`${sky.pill} ${full ? sky.pillAmber : sky.pillSky}`}
              >
                Section {sec.name}: {inSec}
                {sec.capacity > 0 ? ` / ${sec.capacity}` : ""}
              </span>
            );
          })
        )}
        {sections.length > 0 && noSection > 0 ? (
          <span className={`${sky.pill} ${sky.pillGrey}`}>
            {noSection} without a section
          </span>
        ) : null}
      </div>
    </div>
  );
}
