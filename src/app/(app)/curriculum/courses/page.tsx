import { and, asc, eq } from "drizzle-orm";
import { BookOpen, Layers } from "lucide-react";
import Link from "next/link";
import { Fragment } from "react";

import {
  AddCourseButton,
  AddUnitButton,
  type CourseForEdit,
  EditCourseButton,
  EditUnitButton,
  UnitsRightButton,
} from "@/components/curriculum/course-dialogs";
import { CoursesFilter } from "@/components/curriculum/courses-filter";
import c from "@/components/curriculum/curriculum.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { db } from "@/db";
import { curriculumCourse, programme } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { courseDepartments, getCourseWithUnits, listCourses } from "@/lib/curriculum";
import { COURSE_DEPARTMENT, deptInScope, getDepartmentScope } from "@/lib/department-scope";
import { getMaster } from "@/lib/masters";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default async function CoursesPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    type?: string;
    courseId?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("curriculum.course.view");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const typeFilter = Number(sp.type) > 0 ? Number(sp.type) : 0;
  const openId = Number(sp.courseId) > 0 ? Number(sp.courseId) : 0;

  // A department head adds courses, and changes those no other department teaches.
  const headScope = await getDepartmentScope(session, {
    any: ["curriculum.course.add", "curriculum.course.edit"],
    own: COURSE_DEPARTMENT,
  });
  const asHead = !headScope.all && headScope.deptIds.size > 0;
  const deptsByCourse = asHead ? await courseDepartments() : new Map<number, number[]>();
  const ownsCourse = (id: number) =>
    asHead && (deptsByCourse.get(id) ?? []).every((d) => deptInScope(headScope, d));
  const canAdd = hasPermission(session, "curriculum.course.add") || asHead;
  const canEditCourse = (id: number) => hasPermission(session, "curriculum.course.edit") || ownsCourse(id);
  const canAddUnit = (id: number) => hasPermission(session, "curriculum.course.add") || ownsCourse(id);
  const canToggle = hasPermission(session, "curriculum.course.deactivate");

  const [courses, courseTypes, placements, opened] = await Promise.all([
    listCourses({ includeInactive: true }),
    getMaster("course_type"),
    db
      .select({
        courseId: curriculumCourse.courseId,
        programme: programme.name,
        yearNo: curriculumCourse.yearNo,
      })
      .from(curriculumCourse)
      .innerJoin(programme, eq(curriculumCourse.programmeId, programme.programmeId))
      .where(and(eq(curriculumCourse.isActive, 1), eq(programme.isActive, 1)))
      .orderBy(asc(programme.name), asc(curriculumCourse.yearNo)),
    openId ? getCourseWithUnits(openId, { includeInactiveUnits: true }) : Promise.resolve(null),
  ]);

  const usedIn = new Map<number, string[]>();
  for (const p of placements) {
    const list = usedIn.get(p.courseId) ?? [];
    const label = `${p.programme} Year ${p.yearNo}`;
    if (!list.includes(label)) list.push(label);
    usedIn.set(p.courseId, list);
  }

  const listQuery = new URLSearchParams();
  if (q) listQuery.set("q", q);
  if (typeFilter) listQuery.set("type", String(typeFilter));
  const listHref = `/curriculum/courses${listQuery.size ? `?${listQuery}` : ""}`;
  const courseHref = (id: number) => {
    const next = new URLSearchParams(listQuery);
    next.set("courseId", String(id));
    return `/curriculum/courses?${next}`;
  };

  const forEdit = (x: (typeof courses)[number]): CourseForEdit => ({
    courseId: x.courseId,
    code: x.code,
    title: x.title,
    courseTypeId: x.courseTypeId,
    credits: x.credits,
    isActive: x.isActive,
    usedIn: usedIn.get(x.courseId) ?? [],
  });

  const banners = (
    <div className="mb-4 empty:hidden">
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
    </div>
  );

  // ---------------------------------------------------------------- One course
  if (openId) {
    const listed = courses.find((x) => x.courseId === openId);
    if (!opened || !listed) {
      return (
        <SkyPage>
          <SkyHero back={{ href: listHref }} badge="Course" title="Course not found" />
          <SkyEmpty icon={<BookOpen size={22} />} title="This course doesn't exist" />
        </SkyPage>
      );
    }
    const returnTo = courseHref(openId);
    const onUnits = opened.units.filter((u) => u.isActive);
    const offUnits = opened.units.filter((u) => !u.isActive);
    const hours = onUnits.reduce((sum, u) => sum + u.hours, 0);
    const editUnit = canEditCourse(openId);
    const parts = [...new Set(onUnits.map((u) => u.part))];
    // A new unit goes on after the last one of the last part.
    const nextNo = onUnits.filter((u) => u.part === parts.at(-1)).reduce((m, u) => Math.max(m, u.unitNo), 0) + 1;
    const partNames = parts.flatMap((x) => x ?? []);
    const toCheck = onUnits.filter((u) => u.needsCheck).length;
    const practical = onUnits.reduce((sum, u) => sum + u.practicalHours, 0);

    const unitRow = (u: (typeof opened.units)[number]) => (
      <li key={u.unitId} className={`${r.row} ${u.isActive ? "" : r.off}`}>
        <div className={r.who}>
          <span className={r.code}>{u.unitNo}</span>
          <div style={{ minWidth: 0 }}>
            <span className={r.name}>{u.title}</span>
            {u.learningOutcome ? <span className={c.outcome}>{u.learningOutcome}</span> : null}
            {u.content ? (
              <details className={c.topics}>
                <summary>{plural(u.content.split("\n").length, "topic")}</summary>
                <ul>
                  {u.content.split("\n").map((line, i) => (
                    <li key={i}>{line}</li>
                  ))}
                </ul>
              </details>
            ) : null}
          </div>
        </div>
        <div className={r.mid}>
          <span>
            {plural(u.hours, "hour")}
            {u.practicalHours > 0 ? <small className={c.ofThese}>{u.practicalHours} practical</small> : null}
          </span>
        </div>
        <div className={r.actions}>
          {(editUnit || canToggle) ? (
            <EditUnitButton
              unit={u}
              parts={partNames}
              canEdit={editUnit}
              canToggle={canToggle}
              returnTo={returnTo}
            />
          ) : null}
        </div>
      </li>
    );

    return (
      <SkyPage>
        <SkyHero
          back={{ href: listHref }}
          badge={listed.code}
          badgeText={[
            listed.courseTypeLabel,
            plural(onUnits.length, "unit"),
            onUnits.length ? plural(hours, "hour") : null,
            practical > 0 ? `${practical} of them practical` : null,
          ]
            .filter(Boolean)
            .join(" · ")}
          title={listed.title}
          actions={
            <>
              {canEditCourse(openId) || canToggle ? (
                <EditCourseButton
                  course={forEdit(listed)}
                  courseTypes={courseTypes}
                  canEdit={canEditCourse(openId)}
                  canToggle={canToggle}
                  returnTo={returnTo}
                />
              ) : null}
              {canAddUnit(openId) && listed.isActive ? (
                <AddUnitButton courseId={openId} nextNo={nextNo} parts={partNames} returnTo={returnTo} />
              ) : null}
            </>
          }
        />
        {banners}
        {!listed.isActive ? (
          <p className={c.warn} role="status">
            This course is switched off.
          </p>
        ) : null}
        {toCheck > 0 ? (
          <div className={`${sky.card} ${c.checkUnits}`}>
            <p>
              <strong>Please check these units</strong>
              They were prepared from the Indian Nursing Council syllabus, not entered by the college.
            </p>
            {editUnit ? <UnitsRightButton courseId={openId} returnTo={returnTo} /> : null}
          </div>
        ) : null}
        {onUnits.length === 0 && offUnits.length === 0 ? (
          <SkyEmpty icon={<Layers size={22} />} title="No syllabus units yet" />
        ) : (
          <>
            {parts.map((part) => {
              const own = onUnits.filter((u) => u.part === part);
              return (
                <Fragment key={part ?? ""}>
                  {part !== null || parts.length > 1 ? (
                    <h2 className={r.groupLabel}>
                      {part ?? "Other units"} · {plural(own.reduce((n, u) => n + u.hours, 0), "hour")}
                    </h2>
                  ) : null}
                  <section className={`${sky.card} ${sky.rise}`}>
                    <ul className={r.list}>{own.map(unitRow)}</ul>
                  </section>
                </Fragment>
              );
            })}
            {offUnits.length > 0 ? (
              <>
                <p className={r.groupLabel}>Switched off</p>
                <section className={sky.card}>
                  <ul className={r.list}>{offUnits.map(unitRow)}</ul>
                </section>
              </>
            ) : null}
          </>
        )}
      </SkyPage>
    );
  }

  // --------------------------------------------------------------- All courses
  const term = q.toLowerCase();
  const filtered = courses.filter((x) => {
    if (typeFilter && x.courseTypeId !== typeFilter) return false;
    if (!term) return true;
    return (
      x.code.toLowerCase().includes(term) ||
      x.title.toLowerCase().includes(term) ||
      (x.courseTypeLabel ?? "").toLowerCase().includes(term)
    );
  });
  const onRows = filtered.filter((x) => x.isActive);
  const offRows = filtered.filter((x) => !x.isActive);
  const activeTotal = courses.filter((x) => x.isActive).length;
  const filteredOn = Boolean(q || typeFilter);

  const row = (x: (typeof courses)[number]) => {
    const places = usedIn.get(x.courseId) ?? [];
    return (
      <li key={x.courseId} className={`${r.row} ${c.courseRow} ${x.isActive ? "" : r.off}`}>
        <div className={r.who}>
          <span className={`${r.code} ${c.code}`}>{x.code}</span>
          <div style={{ minWidth: 0 }}>
            <Link href={courseHref(x.courseId)} className={r.name} style={{ color: "inherit", textDecoration: "none" }}>
              {x.title}
            </Link>
            <span className={r.sub}>
              {[
                x.courseTypeLabel ?? "No type",
                x.credits != null ? plural(x.credits, "credit") : null,
                x.unitCount ? plural(x.unitCount, "unit") : "No units",
              ]
                .filter(Boolean)
                .join(" · ")}
            </span>
          </div>
        </div>
        <div className={`${r.mid} ${c.mid}`}>
          {places.length ? (
            places.map((p) => (
              <span key={p} className={`${sky.pill} ${sky.pillSky}`}>
                {p}
              </span>
            ))
          ) : (
            <span className={`${sky.pill} ${sky.pillGrey}`}>Not in a curriculum</span>
          )}
        </div>
        <div className={`${r.actions} ${c.rowActions}`}>
          <Link href={courseHref(x.courseId)} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
            Units
          </Link>
          {canEditCourse(x.courseId) || canToggle ? (
            <EditCourseButton
              course={forEdit(x)}
              courseTypes={courseTypes}
              canEdit={canEditCourse(x.courseId)}
              canToggle={canToggle}
              returnTo={listHref}
            />
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/curriculum" }}
        badge="Curriculum"
        badgeText={
          filteredOn
            ? `${plural(filtered.length, "course")} found`
            : plural(activeTotal, "course")
        }
        title="Courses & Syllabus"
        actions={canAdd ? <AddCourseButton courseTypes={courseTypes} returnTo={listHref} /> : null}
      />
      {banners}
      <CoursesFilter
        q={q}
        type={typeFilter ? String(typeFilter) : ""}
        courseTypes={courseTypes}
      />
      {filtered.length === 0 ? (
        <SkyEmpty
          icon={<BookOpen size={22} />}
          title={filteredOn ? "No course matches" : "No courses yet"}
        />
      ) : (
        <>
          {onRows.length > 0 ? (
            <section className={`${sky.card} ${sky.rise}`}>
              <ul className={r.list}>{onRows.map(row)}</ul>
            </section>
          ) : null}
          {offRows.length > 0 ? (
            <>
              <p className={r.groupLabel}>Switched off</p>
              <section className={sky.card}>
                <ul className={r.list}>{offRows.map(row)}</ul>
              </section>
            </>
          ) : null}
        </>
      )}
    </SkyPage>
  );
}
