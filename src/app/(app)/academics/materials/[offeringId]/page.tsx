import { FolderOpen, Plus } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import p from "@/components/academics/lesson-plans.module.css";
import { CopyMaterials, EditMaterial, type UnitOption } from "@/components/academics/material-forms";
import { MaterialList } from "@/components/academics/material-list";
import m from "@/components/academics/materials.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { ordinalYear } from "@/lib/batch-rules";
import { classesViewer } from "@/lib/classes-taken";
import { todayKolkataIso } from "@/lib/leave-rules";
import { unitLabel } from "@/lib/lesson-plan-rules";
import { findPlanSubject } from "@/lib/lesson-plans";
import { toCopy } from "@/lib/material-rules";
import {
  listMaterials,
  listMaterialsToCopy,
  listUnitsPlannedElsewhere,
  MATERIALS_PATH,
  MATERIALS_PENDING,
  materialsPath,
  mayChangeMaterials,
  type Material,
} from "@/lib/materials";
import { listSyllabusUnits } from "@/lib/syllabus-units";

/** One subject's notes, slides and links, by unit. */
export default async function SubjectMaterialsPage({
  params,
  searchParams,
}: {
  params: Promise<{ offeringId: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requirePermission("assignments.material.view");
  const [{ offeringId }, sp, viewer] = await Promise.all([params, searchParams, classesViewer(session)]);
  const id = Number(offeringId);
  const x = await findPlanSubject(id);
  if (!x || !viewer.sees({ offeringId: id, staffIds: [] })) notFound();
  const today = todayKolkataIso();
  const isOver = !!x.endDate && x.endDate < today;
  const [mayChange, { units: allUnits }, elsewhere] = await Promise.all([
    mayChangeMaterials(session, x),
    listSyllabusUnits([x.courseId], { includeInactive: true }),
    listUnitsPlannedElsewhere([id]),
  ]);
  const { materials, ready } = await listMaterials([id], { includeInactive: mayChange });
  const canEdit = mayChange && ready;
  const from = canEdit ? await listMaterialsToCopy(x) : [];

  const on = materials.filter((k) => k.isActive);
  const off = materials.filter((k) => !k.isActive);
  const filled = new Set(on.map((k) => k.unitId));
  // A unit switched off, or planned in the other year, stays here while it has materials.
  const units = allUnits.filter((u) => filled.has(u.unitId) || (u.isActive && !elsewhere.get(id)?.has(u.unitId)));
  const whole = on.filter((k) => k.unitId === null);
  const options: UnitOption[] = allUnits
    .filter((u) => u.isActive || materials.some((k) => k.unitId === u.unitId))
    .map((u) => ({ unitId: u.unitId, part: u.part, label: `Unit ${u.unitNo}: ${u.title}` }));
  const toOffer = from.map((o) => ({ offeringId: o.offeringId, label: o.label, count: toCopy(o.materials, materials).length })).filter((o) => o.count > 0);

  const addHref = (unitId?: number) => `${materialsPath(id)}/add${unitId ? `?unit=${unitId}` : ""}`;
  const edit = canEdit
    ? (k: Material) => (
        <EditMaterial
          units={options}
          material={{
            materialId: k.materialId,
            offeringId: id,
            unitId: k.unitId,
            title: k.title,
            note: k.note,
            linkUrl: k.linkUrl,
            fileName: k.fileName,
            isActive: k.isActive,
          }}
        />
      )
    : undefined;
  const unitName = new Map(allUnits.map((u) => [u.unitId, `${unitLabel(u)}: ${u.title}`]));
  const parts = [...new Set(units.map((u) => u.part))];

  return (
    <SkyPage>
      <SkyHero
        back={{ href: MATERIALS_PATH }}
        badge={`${x.batchName}, ${ordinalYear(x.yearNo)}`}
        badgeText={isOver ? `${x.ayLabel}, finished` : x.ayLabel}
        title={x.title}
        text={x.code}
        actions={
          canEdit ? (
            <>
              {toOffer.length > 0 ? <CopyMaterials offeringId={id} from={toOffer} /> : null}
              <Link href={addHref()} className={`${sky.button} ${sky.primary}`}>
                <Plus size={16} aria-hidden /> Add material
              </Link>
            </>
          ) : null
        }
      />
      <div className={p.messages}>
        <SkyBanner tone="error" message={sp.error ?? (ready ? undefined : MATERIALS_PENDING)} />
        <SkyBanner tone="ok" message={sp.notice} />
      </div>

      {!canEdit && on.length === 0 ? (
        <SkyEmpty icon={<FolderOpen size={22} aria-hidden />} title="No study materials yet" />
      ) : (
        <>
          {whole.length > 0 ? (
            <section className={sky.card}>
              <div className={m.unit}>
                <div className={m.unitHead}>
                  <span className={m.no}>
                    <FolderOpen size={16} aria-hidden />
                  </span>
                  <h3>Whole subject</h3>
                </div>
                <MaterialList materials={whole} today={today} action={edit} />
              </div>
            </section>
          ) : null}
          {parts.map((part) => (
            <div key={part ?? ""}>
              <h2 className={p.part}>{part ?? (parts.length > 1 ? "Other units" : "Units")}</h2>
              <section className={sky.card}>
                {units
                  .filter((u) => u.part === part)
                  .map((u) => {
                    const own = on.filter((k) => k.unitId === u.unitId);
                    return (
                      <div key={u.unitId} id={`unit-${u.unitId}`} className={m.unit}>
                        <div className={m.unitHead}>
                          <span className={m.no}>{u.unitNo}</span>
                          <h3>
                            {u.title}
                            {own.length === 0 ? <small>Nothing yet</small> : null}
                          </h3>
                          {canEdit && u.isActive ? (
                            <Link href={addHref(u.unitId)} className={`${sky.button} ${sky.ghost} ${sky.small}`} aria-label={`Add material to unit ${u.unitNo}`}>
                              <Plus size={14} aria-hidden /> Add
                            </Link>
                          ) : null}
                        </div>
                        {own.length > 0 ? <MaterialList materials={own} today={today} action={edit} /> : null}
                      </div>
                    );
                  })}
              </section>
            </div>
          ))}
          {off.length > 0 ? (
            <>
              <h2 className={p.part}>Switched off</h2>
              <section className={sky.card}>
                <div className={m.found}>
                  <MaterialList
                    materials={off}
                    today={today}
                    action={edit}
                    place={(k) => (k.unitId === null ? "Whole subject" : (unitName.get(k.unitId) ?? ""))}
                  />
                </div>
              </section>
            </>
          ) : null}
        </>
      )}
    </SkyPage>
  );
}
