import { count, eq } from "drizzle-orm";
import { AlertTriangle, Award } from "lucide-react";

import c from "@/components/curriculum/curriculum.module.css";
import {
  AddDivisionButton,
  AddExamTypeButton,
  AddGradeButton,
  EditDivisionButton,
  EditExamTypeButton,
  EditGradeButton,
} from "@/components/curriculum/grading-dialogs";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, shortCode, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { db } from "@/db";
import { assessmentComponent, exam } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getDivisionRules, getExamTypes, getGradeScale } from "@/lib/curriculum";

type Tab = "grades" | "divisions" | "exams";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** 89.99 → "89.99", 90 → "90". */
const p = (n: number) => `${Number(n.toFixed(2))}`;

function Range({ from, to }: { from: number; to: number }) {
  return (
    <span className={c.range} aria-hidden>
      <span style={{ left: `${from}%`, width: `${Math.max(1, to - from)}%` }} />
    </span>
  );
}

function Warnings({ title, errors = [], warnings }: { title: string; errors?: string[]; warnings: string[] }) {
  if (errors.length + warnings.length === 0) return null;
  return (
    <div className={c.warn} role="status">
      <AlertTriangle size={18} aria-hidden />
      <div>
        <strong>{title}</strong>
        <ul>
          {[...errors, ...warnings].map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export default async function GradingPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([
    "curriculum.grade_scale.view",
    "curriculum.division_rule.view",
    "curriculum.exam_type.view",
  ]);
  const sp = await searchParams;
  const can = (code: string) => hasPermission(session, code);

  const allowed: Tab[] = [
    can("curriculum.grade_scale.view") ? "grades" : null,
    can("curriculum.division_rule.view") ? "divisions" : null,
    can("curriculum.exam_type.view") ? "exams" : null,
  ].filter((t): t is Tab => t !== null);
  const tab: Tab = allowed.includes(sp.tab as Tab) ? (sp.tab as Tab) : allowed[0];
  const returnTo = `/curriculum/grading?tab=${tab}`;

  const [grades, divisions, examTypes, marksUse, examsHeld] = await Promise.all([
    allowed.includes("grades") ? getGradeScale({ includeInactive: true }) : null,
    allowed.includes("divisions") ? getDivisionRules({ includeInactive: true }) : null,
    allowed.includes("exams") ? getExamTypes({ includeInactive: true }) : Promise.resolve([]),
    tab === "exams"
      ? db
          .select({ id: assessmentComponent.examTypeId, n: count() })
          .from(assessmentComponent)
          .where(eq(assessmentComponent.isActive, 1))
          .groupBy(assessmentComponent.examTypeId)
      : [],
    tab === "exams"
      ? db.select({ id: exam.examTypeId, n: count() }).from(exam).groupBy(exam.examTypeId)
      : [],
  ]);

  const banners = (
    <div className="mb-4 empty:hidden">
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
    </div>
  );

  const liveCount = (xs: Array<{ isActive: boolean }>) => xs.filter((x) => x.isActive).length;
  const tabs = [
    grades ? { label: "Grade scale", value: liveCount(grades.items), href: "/curriculum/grading?tab=grades", active: tab === "grades" } : null,
    divisions ? { label: "Divisions", value: liveCount(divisions.items), href: "/curriculum/grading?tab=divisions", active: tab === "divisions" } : null,
    allowed.includes("exams") ? { label: "Exam types", value: liveCount(examTypes), href: "/curriculum/grading?tab=exams", active: tab === "exams" } : null,
  ].filter((t) => t !== null);

  const addButton =
    tab === "grades" && can("curriculum.grade_scale.add") ? (
      <AddGradeButton returnTo={returnTo} />
    ) : tab === "divisions" && can("curriculum.division_rule.add") ? (
      <AddDivisionButton returnTo={returnTo} />
    ) : tab === "exams" && can("curriculum.exam_type.add") ? (
      <AddExamTypeButton returnTo={returnTo} />
    ) : null;

  function groups<T extends { isActive: boolean }>(items: T[], row: (x: T) => React.ReactNode) {
    const on = items.filter((x) => x.isActive);
    const off = items.filter((x) => !x.isActive);
    if (items.length === 0) return <SkyEmpty icon={<Award size={22} />} title="Nothing set up yet" />;
    return (
      <>
        {on.length ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <ul className={r.list}>{on.map(row)}</ul>
          </section>
        ) : null}
        {off.length ? (
          <>
            <p className={r.groupLabel}>Switched off</p>
            <section className={sky.card}>
              <ul className={r.list}>{off.map(row)}</ul>
            </section>
          </>
        ) : null}
      </>
    );
  }

  let body: React.ReactNode = null;

  if (tab === "grades" && grades) {
    const canEdit = can("curriculum.grade_scale.edit");
    const canToggle = can("curriculum.grade_scale.deactivate");
    body = (
      <>
        <Warnings
          title="Check the grade scale"
          errors={grades.validation.errors}
          warnings={grades.validation.warnings}
        />
        {groups(grades.items, (g) => (
          <li key={g.gradeId} className={`${r.row} ${g.isActive ? "" : r.off}`}>
            <div className={r.who}>
              <span className={r.code}>{g.grade}</span>
              <div style={{ minWidth: 0 }}>
                <span className={r.name}>
                  {p(g.minPct)} – {p(g.maxPct)}%
                </span>
                <span className={r.sub}>
                  {g.gradePoint != null ? `Grade point ${p(g.gradePoint)}` : "No grade point"}
                </span>
              </div>
            </div>
            <div className={r.mid}>
              <Range from={g.minPct} to={g.maxPct} />
            </div>
            <div className={r.actions}>
              {canEdit || canToggle ? (
                <EditGradeButton g={g} canEdit={canEdit} canToggle={canToggle} returnTo={returnTo} />
              ) : null}
            </div>
          </li>
        ))}
      </>
    );
  }

  if (tab === "divisions" && divisions) {
    const canEdit = can("curriculum.division_rule.edit");
    const canToggle = can("curriculum.division_rule.deactivate");
    const live = divisions.items.filter((x) => x.isActive).sort((a, b) => b.minPct - a.minPct);
    const upTo = (ruleId: number) => {
      const i = live.findIndex((x) => x.ruleId === ruleId);
      return i > 0 ? live[i - 1].minPct : null;
    };
    body = (
      <>
        <Warnings title="Check the divisions" warnings={divisions.validation.warnings} />
        {groups(divisions.items, (x) => {
          const top = x.isActive ? upTo(x.ruleId) : null;
          return (
            <li key={x.ruleId} className={`${r.row} ${x.isActive ? "" : r.off}`}>
              <div className={r.who}>
                <span className={r.code}>{shortCode(x.label)}</span>
                <div style={{ minWidth: 0 }}>
                  <span className={r.name}>{x.label}</span>
                  <span className={r.sub}>
                    {top != null ? `${p(x.minPct)} – ${p(top - 0.01)}%` : `${p(x.minPct)}% and above`}
                  </span>
                </div>
              </div>
              <div className={r.mid}>
                <Range from={x.minPct} to={top ?? 100} />
              </div>
              <div className={r.actions}>
                {canEdit || canToggle ? (
                  <EditDivisionButton r={x} canEdit={canEdit} canToggle={canToggle} returnTo={returnTo} />
                ) : null}
              </div>
            </li>
          );
        })}
      </>
    );
  }

  if (tab === "exams") {
    const canEdit = can("curriculum.exam_type.edit");
    const canToggle = can("curriculum.exam_type.deactivate");
    const inCourses = new Map(marksUse.map((u) => [u.id, Number(u.n)]));
    const held = new Map(examsHeld.map((u) => [u.id, Number(u.n)]));
    body = groups(examTypes, (e) => {
      const nCourses = inCourses.get(e.examTypeId) ?? 0;
      const nExams = held.get(e.examTypeId) ?? 0;
      return (
        <li key={e.examTypeId} className={`${r.row} ${e.isActive ? "" : r.off}`}>
          <div className={r.who}>
            <span className={r.code}>{shortCode(e.name)}</span>
            <div style={{ minWidth: 0 }}>
              <span className={r.name}>{e.name}</span>
              {e.weightage != null ? <span className={r.sub}>Weightage {p(e.weightage)}%</span> : null}
            </div>
          </div>
          <div className={`${r.mid} ${c.mid}`}>
            {nCourses || nExams ? (
              <span>
                {[nCourses ? `In ${plural(nCourses, "course")}` : null, nExams ? plural(nExams, "exam") + " scheduled" : null]
                  .filter(Boolean)
                  .join(" · ")}
              </span>
            ) : (
              <span className={`${sky.pill} ${sky.pillGrey}`}>Not used yet</span>
            )}
          </div>
          <div className={r.actions}>
            {canEdit || canToggle ? (
              <EditExamTypeButton
                e={{ ...e, inUse: nCourses }}
                canEdit={canEdit}
                canToggle={canToggle}
                returnTo={returnTo}
              />
            ) : null}
          </div>
        </li>
      );
    });
  }

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/curriculum" }}
        badge="Curriculum"
        title="Grading & Exam Types"
        actions={addButton}
        tabs={tabs}
        tabsLabel="Grading"
      />
      {banners}
      {body}
    </SkyPage>
  );
}
