import { and, eq } from "drizzle-orm";
import Link from "next/link";
import { notFound } from "next/navigation";

import { DetailsForm } from "@/components/academics/lesson-plan-forms";
import p from "@/components/academics/lesson-plans.module.css";
import { PaperHead, PaperSigns } from "@/components/attendance/paper";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { lessonPlan } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { ordinalYear } from "@/lib/batch-rules";
import { classesViewer } from "@/lib/classes-taken";
import { formatIndiaDate } from "@/lib/leave-rules";
import { DETAILS, hoursText, spanText, unitLabel } from "@/lib/lesson-plan-rules";
import { classMinutes, findPlanSubject, loadPlans, mayPlan, planPath } from "@/lib/lesson-plans";
import { loadLetterhead, principalSignatureLines } from "@/lib/letterhead";
import { rolesOf } from "@/lib/subject-rules";
import { listTeachers } from "@/lib/subjects";
import { listSyllabusUnits } from "@/lib/syllabus-units";

/** One topic: when it is taught, and its written lesson plan for those who want one. */
export default async function TopicPage({
  params,
  searchParams,
}: {
  params: Promise<{ offeringId: string; planId: string }>;
  searchParams: Promise<{ notice?: string }>;
}) {
  const session = await requirePermission("assignments.lesson.view");
  const [ids, sp, viewer] = await Promise.all([params, searchParams, classesViewer(session)]);
  const offeringId = Number(ids.offeringId);
  const planId = Number(ids.planId);
  const x = await findPlanSubject(offeringId);
  if (!x || !Number.isInteger(planId) || !viewer.sees({ offeringId, staffIds: [] })) notFound();
  const { plans, ready } = await loadPlans({
    ay: { ayId: x.ayId, startDate: x.startDate, endDate: x.endDate },
    offeringIds: [offeringId],
    batchId: x.batchId,
  });
  const t = plans.get(offeringId)!.topics.find((y) => y.planId === planId);
  if (!ready || !t) notFound();
  const [[details], { units }, canEdit, minutes, teachersBy, { letterhead, principalName }] = await Promise.all([
    db
      .select({
        objectives: lessonPlan.objectives,
        method: lessonPlan.method,
        aids: lessonPlan.aids,
        evaluation: lessonPlan.evaluation,
        books: lessonPlan.books,
      })
      .from(lessonPlan)
      .where(and(eq(lessonPlan.planId, planId), eq(lessonPlan.offeringId, offeringId))),
    listSyllabusUnits([x.courseId], { includeInactive: true }),
    mayPlan(session, x),
    classMinutes(x),
    listTeachers([offeringId]),
    loadLetterhead(),
  ]);
  const unit = units.find((u) => u.unitId === t.unitId)!;
  const back = `${planPath(offeringId)}?unit=${unit.unitId}`;
  const practical = t.kind === "practical";
  const own = (teachersBy.get(offeringId) ?? []).filter((y) => y.status === "active" && rolesOf(y.role).includes(t.kind)).map((y) => y.name);
  const teachers = t.teachers.length > 0 ? t.teachers : own;
  const day = t.taught
    ? spanText(t.from, t.to, formatIndiaDate)
    : spanText(t.dates[0] ?? null, t.dates.at(-1) ?? null, formatIndiaDate);
  const time = `${t.classes} ${t.classes === 1 ? "class" : "classes"}, ${hoursText(t.classes * minutes[t.kind])} ${t.classes * minutes[t.kind] === 60 ? "hour" : "hours"}`;
  const written = DETAILS.filter((d) => details[d.name]);

  return (
    <SkyPage>
      <div className={st.noPrint}>
        <SkyHero
          back={{ href: back }}
          badge={x.title}
          badgeText={x.batchName}
          title={t.topic}
          text={`${unitLabel(unit)}: ${unit.title}`}
          actions={<PrintButton doc="topic" />}
        />
        <div className={p.messages}>
          <SkyBanner tone="ok" message={sp.notice} />
        </div>
        <dl className={`${sky.card} ${p.facts}`}>
          <div>
            <dt>{t.taught ? "Taught" : t.had > 0 ? `${t.had} of ${t.classes} classes done, next` : "Planned for"}</dt>
            <dd>{day ?? "No class yet"}</dd>
          </div>
          <div>
            <dt>{practical ? "Practical" : "Theory"}</dt>
            <dd>{time}</dd>
          </div>
          <div>
            <dt>{teachers.length > 1 ? "Teachers" : "Teacher"}</dt>
            <dd>{teachers.join(", ") || "No teacher"}</dd>
          </div>
        </dl>
        {canEdit ? (
          <DetailsForm
            key={JSON.stringify(details)}
            offeringId={offeringId}
            planId={planId}
            value={details}
            after={
              <Link href={`${planPath(offeringId)}/units/${unit.unitId}`} className={st.link}>
                Change the topic or its classes
              </Link>
            }
          />
        ) : written.length > 0 ? (
          <dl className={`${sky.card} ${p.details}`} style={{ margin: 0 }}>
            {written.map((d) => (
              <div key={d.name}>
                <dt>{d.label}</dt>
                <dd>{details[d.name]}</dd>
              </div>
            ))}
          </dl>
        ) : null}
      </div>

      <style>{"@media print { @page { size: A4 portrait; margin: 12mm; } }"}</style>
      <div className={p.paper}>
        <PaperHead letterhead={letterhead} />
        <h1>Lesson plan</h1>
        <table className={p.lesson}>
          <tbody>
            {[
              ["Subject", `${x.title} (${x.code})`],
              ["Batch", `${x.batchName}, ${ordinalYear(x.yearNo)}, ${x.ayLabel}`],
              ["Unit", `${unitLabel(unit)}: ${unit.title}`],
              ["Topic", t.topic],
              ["Type and time", `${practical ? "Practical" : "Theory"}, ${time}`],
              ["Date", day ?? ""],
              ["Teacher", teachers.join(", ")],
            ].map(([label, value]) => (
              <tr key={label}>
                <th>{label}</th>
                <td>{value}</td>
              </tr>
            ))}
            {DETAILS.map((d) => (
              // Room to write by hand what is not filled in.
              <tr key={d.name} className={details[d.name] ? undefined : p.room}>
                <th>{d.label}</th>
                <td>{details[d.name]}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <PaperSigns signs={[teachers.length === 1 ? [teachers[0], "Teacher"] : ["Teacher"], principalSignatureLines(principalName)]} />
      </div>
    </SkyPage>
  );
}
