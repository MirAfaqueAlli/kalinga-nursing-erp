import { asc, eq, inArray, or } from "drizzle-orm";
import { BookOpen, ChevronRight, Plus, UsersRound } from "lucide-react";
import Link from "next/link";

import c from "@/components/academics/academics.module.css";
import a from "@/components/admissions/admissions.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { programme } from "@/db/schema";
import { listYearSpans } from "@/lib/academic-calendar";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { ordinalYear } from "@/lib/batch-rules";
import { deptInScope, getDepartmentScope, OFFERING_DEPARTMENT } from "@/lib/department-scope";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { chooseYear, partsToTeach, rolesOf, teacherStatus } from "@/lib/subject-rules";
import { listSubjectBatches, listSubjects, syncSubjects, type Subject, type SubjectBatch } from "@/lib/subjects";

const HOME = "/academics/offerings";
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** One year of study at a time: its subjects from the Curriculum and what is still missing. Each opens its own page. */
export default async function SubjectsPage({
  searchParams,
}: {
  searchParams: Promise<{
    ayId?: string;
    programmeId?: string;
    yearNo?: string;
    batchId?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("academics.offering.view");
  const sp = await searchParams;
  const today = todayKolkataIso();

  const [editScope, years] = await Promise.all([
    getDepartmentScope(session, { any: "academics.offering.edit", own: OFFERING_DEPARTMENT }),
    listYearSpans(),
  ]);
  const ay = years.find((y) => y.ayId === Number(sp.ayId)) ?? years.find((y) => y.isCurrent === 1) ?? years[0];
  if (!ay) {
    return (
      <SkyPage>
        <SkyHero back={{ href: "/academics" }} badge="Academics" title="Subjects & Teachers" />
        <SkyEmpty icon={<BookOpen size={22} aria-hidden />} title="Add an academic year first" />
      </SkyPage>
    );
  }
  const isOver = !!ay.endDate && ay.endDate < today;
  await syncSubjects(ay, session.userId, today);

  const [batches, master] = await Promise.all([
    listSubjectBatches(ay),
    getMaster("offering_faculty_role", { includeInactive: true }),
  ]);
  const [courses, subjects] = await Promise.all([
    db
      .select({ programmeId: programme.programmeId, name: programme.name, years: programme.durationYears })
      .from(programme)
      .where(or(eq(programme.isActive, 1), inArray(programme.programmeId, [0, ...batches.map((b) => b.programmeId)])))
      .orderBy(asc(programme.name)),
    listSubjects({ ayId: ay.ayId, batchIds: batches.map((b) => b.batchId), today }),
  ]);
  const chosen = chooseYear(courses, batches, {
    batchId: Number(sp.batchId) || undefined,
    programmeId: Number(sp.programmeId) || undefined,
    yearNo: Number(sp.yearNo) || undefined,
  });
  const activeCodes = master.filter((m) => m.isActive).map((m) => m.code);
  const partLabel = (code: string) => master.find((m) => m.code === code)?.label ?? code;
  const status = (x: Subject) => teacherStatus(x.hours, x.teachers, activeCodes);
  const needing = (batchIds: number[]) =>
    subjects.filter((x) => x.isActive && batchIds.includes(x.batchId) && status(x).missing.length > 0).length;

  const href = (to: Record<string, number>) => {
    const p = new URLSearchParams();
    if (sp.ayId) p.set("ayId", String(ay.ayId));
    for (const [k, v] of Object.entries(to)) p.set(k, String(v));
    return `${HOME}?${p}`;
  };
  const course = courses.find((p) => p.programmeId === chosen?.programmeId) ?? null;
  const ofCourse = batches.filter((b) => b.programmeId === course?.programmeId);
  const inYear = ofCourse.filter((b) => (chosen?.batchId ? b.batchId === chosen.batchId : b.yearNo === chosen?.yearNo));
  const canCurriculum = hasPermission(session, "curriculum.curriculum.view");
  const canAddBatch = hasPermission(session, "student.batch.add") && !isOver;
  const curriculum = `/curriculum/builder?programmeId=${course?.programmeId}${chosen?.yearNo ? `&yearNo=${chosen.yearNo}` : ""}`;

  /** The years of the course, then batches that have subjects without studying in this year. */
  const places = course
    ? [
        ...Array.from({ length: course.years }, (_, i) => {
          const here = ofCourse.filter((b) => b.yearNo === i + 1);
          return {
            key: `y${i + 1}`,
            label: ordinalYear(i + 1),
            href: href({ programmeId: course.programmeId, yearNo: i + 1 }),
            active: chosen?.yearNo === i + 1,
            batchIds: here.map((b) => b.batchId),
          };
        }),
        ...ofCourse
          .filter((b) => b.yearNo === null)
          .map((b) => ({
            key: `b${b.batchId}`,
            label: b.name,
            href: href({ batchId: b.batchId }),
            active: chosen?.batchId === b.batchId,
            batchIds: [b.batchId],
          })),
      ]
    : [];

  const assignLink = (b: SubjectBatch, small: boolean) =>
    !isOver && deptInScope(editScope, b.deptId) && subjects.some((x) => x.batchId === b.batchId && x.isActive) ? (
      <Link
        href={`${HOME}/teachers?batchId=${b.batchId}${sp.ayId ? `&ayId=${ay.ayId}` : ""}`}
        className={`${sky.button} ${sky.primary} ${small ? sky.small : ""}`}
      >
        <UsersRound size={16} aria-hidden /> Assign teachers
      </Link>
    ) : null;

  const row = (x: Subject, b: SubjectBatch) => {
    const t = status(x);
    const types = partsToTeach(x.hours, x.teachers.flatMap((k) => rolesOf(k.role)), activeCodes);
    const hours = [...x.hours.values()].reduce((n, h) => n + h, 0);
    const alone = isOver ? 0 : x.classes.filter((k) => k.weekly && k.staffId === null).length;
    const otherYear = b.yearNo !== null && x.yearNo !== b.yearNo;
    return (
      <li key={x.offeringId}>
        <Link href={`${HOME}/${x.offeringId}`} className={`${c.subjectRow} ${x.isActive ? "" : c.isOff}`}>
          <span>
            <strong>{x.title}</strong>
            <small>{x.code}</small>
            {otherYear || !x.inCurriculum ? (
              <span className={c.pills}>
                {otherYear ? <span className={`${sky.pill} ${sky.pillAmber}`}>{ordinalYear(x.yearNo)} subject</span> : null}
                {!x.inCurriculum ? <span className={`${sky.pill} ${sky.pillAmber}`}>Not in the Curriculum now</span> : null}
              </span>
            ) : null}
          </span>
          <span className={c.subjectType}>{types.map(partLabel).join(" · ")}</span>
          <span className={c.subjectHours}>
            {hours > 0 ? hours : "–"}
            <em> hours</em>
          </span>
          <span className={c.subjectTeachers}>
            {!x.isActive ? null : t.none ? (
              <b className={c.missing}>Not assigned</b>
            ) : t.missing.length > 0 ? (
              <b className={c.missing}>{t.missing.map(partLabel).join(", ")} missing</b>
            ) : (
              <b>{plural(t.count, "teacher")}</b>
            )}
            {x.isActive && alone > 0 ? (
              <small className={c.missing}>{plural(alone, "class", "classes")} without a teacher</small>
            ) : null}
          </span>
          <ChevronRight size={18} aria-hidden />
        </Link>
      </li>
    );
  };

  const batchCard = (b: SubjectBatch) => {
    const mine = subjects.filter((x) => x.batchId === b.batchId);
    const on = mine.filter((x) => x.isActive);
    const off = mine.filter((x) => !x.isActive);
    const need = needing([b.batchId]);
    return (
      <section key={b.batchId} className={`${sky.card} ${sky.rise}`}>
        <div className={`${a.cardHead} ${st.pad}`}>
          <h2 className={c.headTitle}>
            {b.name}
            <small>
              {plural(on.length, "subject")} from the {canCurriculum ? <Link href={curriculum}>Curriculum</Link> : "Curriculum"}
              {need > 0 ? (
                <>
                  {" · "}
                  <b className={c.missing}>
                    {need} {need === 1 ? "needs" : "need"} teachers
                  </b>
                </>
              ) : null}
            </small>
          </h2>
          {inYear.length > 1 ? assignLink(b, true) : null}
        </div>
        {on.length > 0 ? (
          <>
            <div className={c.subjectHead} aria-hidden>
              <span>Subject</span>
              <span>Type</span>
              <span>Hours</span>
              <span>Teachers</span>
            </div>
            <ul className={c.subjectList}>{on.map((x) => row(x, b))}</ul>
          </>
        ) : (
          <p className={`${a.none} ${st.pad}`}>
            {b.yearNo ? `The Curriculum has no ${ordinalYear(b.yearNo)} subjects yet.` : "No subjects."}
          </p>
        )}
        {off.length > 0 ? (
          <>
            <h3 className={`${r.groupLabel} ${st.pad}`}>Not taught this year ({off.length})</h3>
            <ul className={c.subjectList}>{off.map((x) => row(x, b))}</ul>
          </>
        ) : null}
      </section>
    );
  };

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/academics" }}
        badge="Academics"
        badgeText={isOver ? `${ay.label}, finished` : ay.label}
        title="Subjects & Teachers"
        actions={inYear.length === 1 ? assignLink(inYear[0], false) : null}
        tabs={
          courses.length > 0
            ? courses.map((p) => {
                const ids = batches.filter((b) => b.programmeId === p.programmeId).map((b) => b.batchId);
                return {
                  label: p.name,
                  value: subjects.filter((x) => x.isActive && ids.includes(x.batchId)).length,
                  href: href({ programmeId: p.programmeId }),
                  active: p.programmeId === course?.programmeId,
                };
              })
            : undefined
        }
        tabsLabel="Course"
      />

      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      {course ? (
        <div className={c.places}>
          <nav className={sky.chips} aria-label="Year of study">
            {places.map((p) => (
              <Link
                key={p.key}
                href={p.href}
                className={`${sky.chip} ${p.active ? sky.chipActive : p.batchIds.length === 0 ? c.placeEmpty : ""}`}
                aria-current={p.active ? "page" : undefined}
              >
                {p.label}
                {needing(p.batchIds) > 0 ? <i className={c.dot} role="img" aria-label="teachers missing" /> : null}
              </Link>
            ))}
          </nav>
          {years.length > 1 ? (
            <LeaveFilter
              key={`${ay.ayId}-${course.programmeId}-${chosen?.yearNo}`}
              action={HOME}
              hidden={{ programmeId: String(course.programmeId), ...(chosen?.yearNo ? { yearNo: String(chosen.yearNo) } : {}) }}
              selects={[
                {
                  name: "ayId",
                  label: "Academic year",
                  value: String(ay.ayId),
                  options: years.map((y) => ({ value: String(y.ayId), label: y.label })),
                },
              ]}
              clearHref={null}
            />
          ) : null}
        </div>
      ) : (
        <SkyEmpty icon={<BookOpen size={22} aria-hidden />} title="Add a course first" />
      )}

      {course && inYear.length === 0 ? (
        <section className={`${sky.card} ${c.noBatch}`}>
          <div>
            <strong>
              No batch in {ordinalYear(chosen?.yearNo ?? 1)}
              {isOver ? "" : " yet"}
            </strong>
            {canCurriculum ? (
              <span>
                <Link href={curriculum}>See its subjects in the Curriculum</Link>
              </span>
            ) : null}
          </div>
          {canAddBatch ? (
            <Link href="/admissions/batches" className={`${sky.button} ${sky.primary} ${sky.small}`}>
              <Plus size={15} aria-hidden /> Create a batch
            </Link>
          ) : null}
        </section>
      ) : null}
      <div className={c.batchCards}>{inYear.map(batchCard)}</div>
    </SkyPage>
  );
}
