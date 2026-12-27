import { notFound, redirect } from "next/navigation";

import { UnitEditor } from "@/components/academics/lesson-plan-forms";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { rowsKey, unitLabel } from "@/lib/lesson-plan-rules";
import { classMinutes, findPlanSubject, listPlanRows, listTaughtInClass, mayPlan, planPath } from "@/lib/lesson-plans";
import { listSyllabusUnits } from "@/lib/syllabus-units";

/** All topics of one unit: words, type, number of classes and order. */
export default async function UnitTopicsPage({ params }: { params: Promise<{ offeringId: string; unitId: string }> }) {
  const session = await requirePermission("assignments.lesson.edit");
  const { offeringId, unitId } = await params;
  const x = await findPlanSubject(Number(offeringId));
  if (!x) notFound();
  if (!(await mayPlan(session, x))) redirect(planPath(x.offeringId));
  const [{ units }, all, minutes] = await Promise.all([
    listSyllabusUnits([x.courseId], { includeInactive: true }),
    listPlanRows([x.offeringId]),
    classMinutes(x),
  ]);
  if (all === null) redirect(planPath(x.offeringId));
  const unit = units.find((u) => u.unitId === Number(unitId));
  const own = (all.get(x.offeringId) ?? []).filter((r) => r.unitId === unit?.unitId);
  if (!unit || (!unit.isActive && own.length === 0)) notFound();
  const taught = await listTaughtInClass(own.map((r) => r.planId));
  const rows = own.map(({ planId, topic, kind, classes }) => ({ planId, topic, kind, classes }));
  const back = `${planPath(x.offeringId)}?unit=${unit.unitId}`;
  return (
    <SkyPage>
      <SkyHero back={{ href: back }} badge={x.title} badgeText={unitLabel(unit)} title={unit.title} text={unit.learningOutcome} />
      <UnitEditor
        key={rowsKey(rows)}
        offeringId={x.offeringId}
        unitId={unit.unitId}
        rows={rows}
        taught={own.filter((r) => r.taughtBefore !== null || taught.has(r.planId)).map((r) => r.planId)}
        content={unit.content}
        hours={unit.hours}
        minutes={minutes}
        backHref={back}
      />
    </SkyPage>
  );
}
