import { notFound, redirect } from "next/navigation";

import { TaughtBefore } from "@/components/academics/lesson-plan-forms";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { spanText, unitLabel } from "@/lib/lesson-plan-rules";
import { findPlanSubject, loadPlans, mayPlan, planPath } from "@/lib/lesson-plans";
import { listSyllabusUnits } from "@/lib/syllabus-units";

/** Topics taught before the ERP was used, or in classes without attendance in it: ticked together. */
export default async function TaughtAlreadyPage({ params }: { params: Promise<{ offeringId: string }> }) {
  const session = await requirePermission("assignments.lesson.edit");
  const x = await findPlanSubject(Number((await params).offeringId));
  if (!x) notFound();
  const back = planPath(x.offeringId);
  if (!(await mayPlan(session, x))) redirect(back);
  const [{ plans }, { units }] = await Promise.all([
    loadPlans({ ay: { ayId: x.ayId, startDate: x.startDate, endDate: x.endDate }, offeringIds: [x.offeringId], batchId: x.batchId }),
    listSyllabusUnits([x.courseId], { includeInactive: true }),
  ]);
  const { topics } = plans.get(x.offeringId)!;
  if (topics.length === 0) redirect(back);
  const list = units.flatMap((u) => {
    const own = topics.filter((t) => t.unitId === u.unitId);
    if (own.length === 0) return [];
    return [
      {
        unitId: u.unitId,
        label: `${unitLabel(u)}: ${u.title}`,
        topics: own.map((t) => {
          const marked = t.taughtBefore !== null;
          const span = spanText(t.from, t.to, formatIndiaDate);
          return {
            planId: t.planId,
            topic: t.topic,
            note: t.taught ? `Taught ${span}` : t.had > 0 ? `${t.had} of ${t.classes} classes done` : null,
            marked,
            fixed: t.taught && !marked,
          };
        }),
      },
    ];
  });
  const today = todayKolkataIso();
  return (
    <SkyPage>
      <SkyHero back={{ href: back }} badge={x.title} badgeText={x.batchName} title="Taught already" />
      <TaughtBefore
        key={topics.map((t) => t.taughtBefore ?? "").join()}
        offeringId={x.offeringId}
        units={list}
        today={today}
        from={x.startDate}
        backHref={back}
      />
    </SkyPage>
  );
}
