import { notFound, redirect } from "next/navigation";

import { AddMaterials } from "@/components/academics/material-forms";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { classesViewer } from "@/lib/classes-taken";
import { findPlanSubject } from "@/lib/lesson-plans";
import { listMaterials, materialsPath, mayChangeMaterials } from "@/lib/materials";
import { listSyllabusUnits } from "@/lib/syllabus-units";

/** Files and links for one unit of a subject. */
export default async function AddMaterialsPage({
  params,
  searchParams,
}: {
  params: Promise<{ offeringId: string }>;
  searchParams: Promise<{ unit?: string }>;
}) {
  const session = await requirePermission("assignments.material.view");
  const [{ offeringId }, sp, viewer] = await Promise.all([params, searchParams, classesViewer(session)]);
  const id = Number(offeringId);
  const x = await findPlanSubject(id);
  if (!x || !viewer.sees({ offeringId: id, staffIds: [] })) notFound();
  const [mayChange, { units }, { ready }] = await Promise.all([mayChangeMaterials(session, x), listSyllabusUnits([x.courseId]), listMaterials([id])]);
  if (!mayChange || !ready) redirect(materialsPath(id));
  const unit = units.find((u) => u.unitId === Number(sp.unit));
  return (
    <SkyPage>
      <SkyHero back={{ href: materialsPath(id) }} badge={x.title} badgeText={x.batchName} title="Add study material" />
      <AddMaterials
        offeringId={id}
        unitId={unit?.unitId ?? null}
        units={units.map((u) => ({ unitId: u.unitId, part: u.part, label: `Unit ${u.unitNo}: ${u.title}` }))}
        backHref={materialsPath(id)}
      />
    </SkyPage>
  );
}
