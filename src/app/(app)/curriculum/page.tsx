import { AlertTriangle, Award, BookOpen, type LucideIcon, ListChecks, Printer } from "lucide-react";
import Link from "next/link";

import c from "@/components/curriculum/curriculum.module.css";
import { SkyBand, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  getDivisionRules,
  getExamTypes,
  getGradeScale,
  listCourses,
  listProgrammesForCurriculum,
} from "@/lib/curriculum";
import { getMaster } from "@/lib/masters";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export default async function CurriculumOverviewPage() {
  const session = await requireAnyPermission([
    "curriculum.course.view",
    "curriculum.curriculum.view",
    "curriculum.grade_scale.view",
    "curriculum.division_rule.view",
    "curriculum.exam_type.view",
  ]);

  const [courses, programmes, hourComponents, examTypes, gradeRes, divisionRes] =
    await Promise.all([
      listCourses({ includeInactive: false }),
      listProgrammesForCurriculum(),
      getMaster("hour_component"),
      getExamTypes(),
      getGradeScale(),
      getDivisionRules(),
    ]);

  const canCourse = hasPermission(session, "curriculum.course.view");
  const canBuilder = hasPermission(session, "curriculum.curriculum.view");
  const canGrading =
    hasPermission(session, "curriculum.grade_scale.view") ||
    hasPermission(session, "curriculum.division_rule.view") ||
    hasPermission(session, "curriculum.exam_type.view");
  const canMasters = hasPermission(session, "core.master.view");

  const noUnits = courses.filter((x) => x.unitCount === 0).length;
  const gradeIssues = [...gradeRes.validation.errors, ...gradeRes.validation.warnings];

  const tiles: Array<{ href: string; title: string; line: string; icon: LucideIcon; show: boolean }> = [
    {
      href: "/curriculum/courses",
      title: "Courses & Syllabus",
      line: noUnits > 0 ? `${plural(courses.length, "course")} · ${noUnits} without units` : plural(courses.length, "course"),
      icon: BookOpen,
      show: canCourse,
    },
    {
      href: "/curriculum/builder",
      title: "Curriculum Builder",
      line: `Courses, hours and marks for ${plural(programmes.length, "programme")}`,
      icon: ListChecks,
      show: canBuilder,
    },
    {
      href: "/curriculum/grading",
      title: "Grading & Exam Types",
      line: `${plural(gradeRes.items.length, "grade")} · ${plural(divisionRes.items.length, "division")} · ${plural(examTypes.length, "exam type")}`,
      icon: Award,
      show: canGrading,
    },
    {
      href: "/curriculum/print",
      title: "Print",
      line: "One A4 sheet per year",
      icon: Printer,
      show: canBuilder,
    },
  ];

  return (
    <SkyPage>
      <SkyHero
        badge="Curriculum"
        title="Curriculum"
        actions={
          canMasters ? (
            <>
              <Link
                href="/core/masters?type=hour_component"
                className={`${sky.button} ${sky.ghost} ${sky.small}`}
              >
                Hour types
              </Link>
              <Link
                href="/core/masters?type=course_type"
                className={`${sky.button} ${sky.ghost} ${sky.small}`}
              >
                Course types
              </Link>
            </>
          ) : null
        }
      />

      <div className={`${c.bandWrap} ${sky.rise}`}>
        <SkyBand
          label="Curriculum figures"
          items={[
            {
              label: "Courses",
              value: courses.length,
              href: canCourse ? "/curriculum/courses" : undefined,
            },
            {
              label: "Programmes",
              value: programmes.length,
              href: canBuilder ? "/curriculum/builder" : undefined,
            },
            {
              label: "Hour types",
              value: hourComponents.length,
              href: canMasters ? "/core/masters?type=hour_component" : undefined,
            },
            {
              label: "Grades",
              value: gradeRes.items.length,
              href: canGrading ? "/curriculum/grading" : undefined,
            },
          ]}
        />
      </div>

      {gradeIssues.length > 0 ? (
        <div className={c.warn} role="status">
          <AlertTriangle size={18} aria-hidden />
          <div>
            <strong>Check the grade scale</strong>
            <ul>
              {gradeIssues.map((msg) => (
                <li key={msg}>{msg}</li>
              ))}
            </ul>
            {canGrading ? <Link href="/curriculum/grading">Open Grading →</Link> : null}
          </div>
        </div>
      ) : null}

      <div className={`${c.tiles} ${sky.rise}`}>
        {tiles
          .filter((t) => t.show)
          .map((t) => {
            const Icon = t.icon;
            return (
              <Link key={t.href} href={t.href} className={c.tile}>
                <span className={c.tileIcon}>
                  <Icon size={20} strokeWidth={1.9} aria-hidden />
                </span>
                <strong>{t.title}</strong>
                <small>{t.line}</small>
              </Link>
            );
          })}
      </div>
    </SkyPage>
  );
}
