import { ArrowDown, ArrowUp, GraduationCap, ListChecks, Printer } from "lucide-react";
import Link from "next/link";

import { EditPlacementButton, PlaceCourseButton, WeeksButton } from "@/components/curriculum/builder-dialogs";
import c from "@/components/curriculum/curriculum.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  type CurriculumCourseRowDTO,
  type CurriculumYearDTO,
  getCurriculum,
  getExamTypes,
  listCourses,
  listProgrammesForCurriculum,
} from "@/lib/curriculum";
import { getProgrammeWeeks } from "@/lib/curriculum-weeks";
import { isGnm } from "@/lib/student-record-rules";
import { CURRICULUM_DEPARTMENT, deptInScope, getDepartmentScope } from "@/lib/department-scope";

import { moveCurriculumCourse } from "../actions";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const num = (n: number) => n.toLocaleString("en-IN");

export default async function CurriculumBuilderPage({
  searchParams,
}: {
  searchParams: Promise<{
    programmeId?: string;
    yearNo?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("curriculum.curriculum.view");
  const sp = await searchParams;

  const curriculumScope = await getDepartmentScope(session, {
    any: ["curriculum.curriculum.add", "curriculum.curriculum.edit"],
    own: CURRICULUM_DEPARTMENT,
  });
  const anyAdd = hasPermission(session, "curriculum.curriculum.add");
  const anyEdit = hasPermission(session, "curriculum.curriculum.edit");
  const canToggle = hasPermission(session, "curriculum.curriculum.deactivate");

  const [programmes, activeCourses, examTypes] = await Promise.all([
    listProgrammesForCurriculum(),
    listCourses({ includeInactive: false }),
    getExamTypes({ includeInactive: true }),
  ]);

  const back = { href: "/curriculum", label: "Curriculum" };
  if (programmes.length === 0) {
    return (
      <SkyPage>
        <SkyHero back={back} badge="Curriculum" title="Curriculum Builder" />
        <SkyEmpty
          icon={<GraduationCap size={22} />}
          title="No programmes yet"
          action={
            <Link href="/core/programmes" className={`${sky.button} ${sky.primary}`}>
              Add a programme
            </Link>
          }
        />
      </SkyPage>
    );
  }

  const progId = programmes.some((p) => p.programmeId === Number(sp.programmeId))
    ? Number(sp.programmeId)
    : programmes[0].programmeId;
  const loaded = await getCurriculum(progId, undefined, { includeInactive: true });
  if (!loaded) {
    return (
      <SkyPage>
        <SkyHero back={back} badge="Curriculum" title="Curriculum Builder" />
        <SkyBanner tone="error" message="This programme could not be loaded." />
      </SkyPage>
    );
  }

  const curriculum = loaded;
  // A department head adds to and edits only their departments' programmes.
  const inDepartment = deptInScope(curriculumScope, curriculum.programme.deptId);
  const canAdd = anyAdd || (!curriculumScope.all && inDepartment);
  const canEdit = anyEdit || (!curriculumScope.all && inDepartment);

  const years = Math.max(1, curriculum.programme.durationYears || 1);
  const totalSemesters = Math.max(0, curriculum.programme.totalSemesters || 0);
  const yearParam = sp.yearNo === "all" ? "all" : Number(sp.yearNo || 1);
  const year: number | "all" =
    yearParam === "all" ? "all" : Math.min(Math.max(1, Number.isFinite(yearParam) ? yearParam : 1), years);

  const href = (p: number, y: number | "all") => `/curriculum/builder?programmeId=${p}&yearNo=${y}`;
  const returnTo = href(progId, year);
  const live = (y: CurriculumYearDTO) => y.courses.filter((x) => x.isActive);
  const allLive = curriculum.years.flatMap(live);

  const placedIn = new Map<number, number[]>();
  for (const x of allLive) placedIn.set(x.courseId, [...(placedIn.get(x.courseId) ?? []), x.yearNo]);
  const placeChoices = activeCourses.map((x) => ({
    courseId: x.courseId,
    code: x.code,
    title: x.title,
    placedIn: placedIn.get(x.courseId) ?? [],
  }));

  const examChoices = examTypes.map((t) => ({ examTypeId: t.examTypeId, name: t.name, isActive: t.isActive }));
  const weeks = await getProgrammeWeeks(progId);
  const theoryIds = new Set(curriculum.hourComponents.filter((h) => h.code.toLowerCase() === "theory").map((h) => h.valueId));
  const practicalHours = (row: CurriculumCourseRowDTO) =>
    Object.entries(row.hoursByComponentId).reduce((sum, [id, n]) => sum + (theoryIds.has(Number(id)) ? 0 : n), 0);
  const hoursLabel = (row: CurriculumCourseRowDTO) =>
    [
      ...curriculum.hourComponents
        .map((h) => ({ label: h.label, n: row.hoursByComponentId[h.valueId] ?? 0 }))
        .filter((h) => h.n > 0)
        .map((h) => `${h.label} ${num(h.n)}`),
      ...(weeks.practical[row.ccId] ? [plural(weeks.practical[row.ccId], "week")] : []),
    ].join(" · ");
  const marksLabel = (row: CurriculumCourseRowDTO) =>
    row.assessmentComponents
      .filter((a) => a.isActive)
      .map((a) => `${a.name} ${a.maxMarks}`)
      .join(" · ");

  function courseRow(row: CurriculumCourseRowDTO, order: number[]) {
    const pos = order.indexOf(row.ccId);
    return (
      <li key={row.ccId} className={`${r.row} ${c.courseRow} ${row.isActive ? "" : r.off}`}>
        <div className={r.who}>
          <span className={`${r.code} ${c.code}`}>{row.courseCode}</span>
          <div style={{ minWidth: 0 }}>
            <span className={r.name}>{row.courseTitle}</span>
            <span className={r.sub}>
              {[
                row.courseTypeLabel,
                totalSemesters > 0 ? (row.semesterNo ? `Semester ${row.semesterNo}` : "Whole year") : null,
                row.isElective ? "Elective" : null,
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        </div>
        <div className={`${r.mid} ${c.figPair}`}>
          {row.isActive ? (
            <>
              {row.totalHours > 0 ? (
                <span className={c.figs} title={hoursLabel(row)}>
                  <strong>{num(row.totalHours)} hours</strong>
                  <small>{hoursLabel(row)}</small>
                </span>
              ) : (
                <span className={`${sky.pill} ${sky.pillAmber}`}>No hours</span>
              )}
              {row.totalMaxMarks > 0 ? (
                <span className={c.figs} title={marksLabel(row)}>
                  <strong>{num(row.totalMaxMarks)} marks</strong>
                  <small>
                    {plural(row.assessmentComponents.filter((a) => a.isActive).length, "exam")} · pass{" "}
                    {num(row.totalPassMarks)}
                  </small>
                </span>
              ) : (
                <span className={`${sky.pill} ${sky.pillAmber}`}>No marks</span>
              )}
            </>
          ) : (
            <span>Taken out</span>
          )}
        </div>
        <div className={`${r.actions} ${c.rowActions}`}>
          {canEdit && row.isActive && order.length > 1 ? (
            <div className={c.move}>
              <form action={moveCurriculumCourse}>
                <input type="hidden" name="returnTo" value={returnTo} />
                <input type="hidden" name="ccId" value={row.ccId} />
                <input type="hidden" name="direction" value="up" />
                <button type="submit" disabled={pos === 0} title="Move up" aria-label={`Move ${row.courseCode} up`}>
                  <ArrowUp size={16} aria-hidden />
                </button>
              </form>
              <form action={moveCurriculumCourse}>
                <input type="hidden" name="returnTo" value={returnTo} />
                <input type="hidden" name="ccId" value={row.ccId} />
                <input type="hidden" name="direction" value="down" />
                <button
                  type="submit"
                  disabled={pos === order.length - 1}
                  title="Move down"
                  aria-label={`Move ${row.courseCode} down`}
                >
                  <ArrowDown size={16} aria-hidden />
                </button>
              </form>
            </div>
          ) : null}
          <EditPlacementButton
            row={row}
            hourComponents={curriculum.hourComponents}
            examTypes={examChoices}
            totalSemesters={totalSemesters}
            canEdit={canEdit}
            canAdd={canAdd}
            canToggle={canToggle}
            returnTo={returnTo}
          />
        </div>
      </li>
    );
  }

  function yearList(y: CurriculumYearDTO, withOff: boolean) {
    const on = live(y);
    const off = y.courses.filter((x) => !x.isActive);
    const order = on.map((x) => x.ccId);
    return (
      <>
        {on.length > 0 ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <ul className={r.list}>{on.map((x) => courseRow(x, order))}</ul>
          </section>
        ) : (
          <section className={sky.card}>
            <SkyEmpty icon={<ListChecks size={22} />} title={`No courses in Year ${y.yearNo} yet`} />
          </section>
        )}
        {withOff && off.length > 0 ? (
          <>
            <p className={r.groupLabel}>Taken out</p>
            <section className={sky.card}>
              <ul className={r.list}>{off.map((x) => courseRow(x, order))}</ul>
            </section>
          </>
        ) : null}
      </>
    );
  }

  const shown = year === "all" ? null : curriculum.years.find((y) => y.yearNo === year);
  const g = curriculum.grandTotals;

  return (
    <SkyPage>
      <SkyHero
        back={back}
        badge="Curriculum"
        badgeText={`${curriculum.programme.name} · ${plural(allLive.length, "course")}`}
        title="Curriculum Builder"
        actions={
          <>
            {programmes.length > 1 ? (
              <nav className={c.segment} aria-label="Programme">
                {programmes.map((p) => (
                  <Link
                    key={p.programmeId}
                    href={href(p.programmeId, 1)}
                    aria-current={p.programmeId === progId ? "page" : undefined}
                  >
                    {p.name}
                  </Link>
                ))}
              </nav>
            ) : null}
            <Link
              href={`/curriculum/print?programmeId=${progId}&yearNo=${year}`}
              className={`${sky.button} ${sky.ghost}`}
            >
              <Printer size={16} aria-hidden /> Print
            </Link>
            {canEdit && year !== "all" && allLive.some((x) => x.yearNo === year) ? (
              <WeeksButton
                key={year}
                programmeId={progId}
                yearNo={year}
                theory={isGnm(curriculum.programme.name) && year === years ? undefined : (weeks.theory[year] ?? null)}
                courses={allLive
                  .filter((x) => x.yearNo === year && practicalHours(x) > 0)
                  .map((x) => ({ ccId: x.ccId, title: x.courseTitle, hours: practicalHours(x), weeks: weeks.practical[x.ccId] ?? null }))}
                returnTo={returnTo}
              />
            ) : null}
            {canAdd ? (
              <PlaceCourseButton
                programmeId={progId}
                years={years}
                defaultYear={year === "all" ? 1 : year}
                totalSemesters={totalSemesters}
                courses={placeChoices}
                returnTo={returnTo}
              />
            ) : null}
          </>
        }
        tabsLabel="Years"
        tabs={[
          ...curriculum.years.map((y) => ({
            label: `Year ${y.yearNo}`,
            value: live(y).length,
            href: href(progId, y.yearNo),
            active: year === y.yearNo,
          })),
          { label: "All years", value: allLive.length, href: href(progId, "all"), active: year === "all" },
        ]}
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={sp.error} />
        <SkyBanner tone="ok" message={sp.notice} />
      </div>


      {shown ? (
        <>
          <div className={`${c.totals} ${sky.rise}`} aria-label={`Year ${shown.yearNo} totals`}>
            <div className={`${c.total} ${c.totalMain}`}>
              <strong>{num(shown.totalHours)}</strong>
              <span>Hours</span>
            </div>
            {shown.hourTotals
              .filter((h) => h.totalHours > 0)
              .map((h) => (
                <div key={h.valueId} className={c.total}>
                  <strong>{num(h.totalHours)}</strong>
                  <span>{h.label}</span>
                </div>
              ))}
            <div className={`${c.total} ${c.totalMain}`}>
              <strong>{num(shown.totalMaxMarks)}</strong>
              <span>Marks</span>
            </div>
            {shown.assessmentTotals.map((a) => (
              <div key={a.name} className={c.total}>
                <strong>{num(a.totalMaxMarks)}</strong>
                <span>{a.name}</span>
              </div>
            ))}
          </div>
          {yearList(shown, true)}
        </>
      ) : (
        <>
          {curriculum.years.map((y) => (
            <div key={y.yearNo}>
              <p className={`${r.groupLabel} ${c.yearHead}`}>
                <Link href={href(progId, y.yearNo)} style={{ color: "inherit", textDecoration: "none" }}>
                  Year {y.yearNo}
                </Link>
                <span>
                  {plural(live(y).length, "course")} · {num(y.totalHours)} hours · {num(y.totalMaxMarks)} marks
                </span>
              </p>
              {yearList(y, false)}
            </div>
          ))}

          <p className={r.groupLabel}>Totals</p>
          <section className={sky.card}>
            <div className={c.tableWrap}>
              <table className={c.table}>
                <thead>
                  <tr>
                    <th>Year</th>
                    <th>Courses</th>
                    {curriculum.hourComponents.map((h) => (
                      <th key={h.valueId}>{h.label}</th>
                    ))}
                    <th>Hours</th>
                    {curriculum.assessmentColumnNames.map((n) => (
                      <th key={n}>{n}</th>
                    ))}
                    <th>Marks</th>
                  </tr>
                </thead>
                <tbody>
                  {curriculum.years.map((y) => (
                    <tr key={y.yearNo}>
                      <td className={c.strong}>Year {y.yearNo}</td>
                      <td>{live(y).length}</td>
                      {curriculum.hourComponents.map((h) => (
                        <td key={h.valueId}>
                          {num(y.hourTotals.find((t) => t.valueId === h.valueId)?.totalHours ?? 0)}
                        </td>
                      ))}
                      <td className={c.strong}>{num(y.totalHours)}</td>
                      {curriculum.assessmentColumnNames.map((n) => (
                        <td key={n}>{num(y.assessmentTotals.find((a) => a.name === n)?.totalMaxMarks ?? 0)}</td>
                      ))}
                      <td className={c.strong}>{num(y.totalMaxMarks)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td>All years</td>
                    <td>{g.totalSubjects}</td>
                    {curriculum.hourComponents.map((h) => (
                      <td key={h.valueId}>
                        {num(g.hourTotals.find((t) => t.valueId === h.valueId)?.totalHours ?? 0)}
                      </td>
                    ))}
                    <td>{num(g.totalHours)}</td>
                    {curriculum.assessmentColumnNames.map((n) => (
                      <td key={n}>{num(g.assessmentTotals.find((a) => a.name === n)?.totalMaxMarks ?? 0)}</td>
                    ))}
                    <td>{num(g.totalMaxMarks)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </section>
        </>
      )}
    </SkyPage>
  );
}
