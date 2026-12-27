import { FolderOpen } from "lucide-react";
import { notFound } from "next/navigation";

import p from "@/components/academics/lesson-plans.module.css";
import { MaterialList } from "@/components/academics/material-list";
import m from "@/components/academics/materials.module.css";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { ordinalYear } from "@/lib/batch-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { findPlanSubject } from "@/lib/lesson-plans";
import { listMaterials, listStudentYears, MY_MATERIALS_PATH } from "@/lib/materials";
import { listSyllabusUnits } from "@/lib/syllabus-units";

/** One of a student's subjects: what there is for each unit. */
export default async function MySubjectMaterialsPage({ params }: { params: Promise<{ offeringId: string }> }) {
  const session = await requirePermission("student.self.view");
  const id = Number((await params).offeringId);
  const [x, years] = await Promise.all([findPlanSubject(id), listStudentYears(session.userId)]);
  const year = x && years.find((y) => y.ayId === x.ayId && y.batchId === x.batchId);
  if (!x || !x.isActive || !year) notFound();
  const today = todayKolkataIso();
  const [{ materials }, { units: allUnits }] = await Promise.all([listMaterials([id]), listSyllabusUnits([x.courseId], { includeInactive: true })]);
  const units = allUnits.filter((u) => materials.some((k) => k.unitId === u.unitId));
  const parts = [...new Set(units.map((u) => u.part))];
  const whole = materials.filter((k) => k.unitId === null);
  return (
    <SkyPage>
      <SkyHero
        back={{ href: `${MY_MATERIALS_PATH}?ayId=${year.ayId}` }}
        badge="Study Materials"
        badgeText={`${ordinalYear(x.yearNo)}, ${x.ayLabel}`}
        title={x.title}
        text={x.code}
      />
      {materials.length === 0 ? <SkyEmpty icon={<FolderOpen size={22} aria-hidden />} title="No study materials yet" /> : null}
      {whole.length > 0 ? (
        <section className={sky.card}>
          <div className={m.unit}>
            <div className={m.unitHead}>
              <span className={m.no}>
                <FolderOpen size={16} aria-hidden />
              </span>
              <h3>Whole subject</h3>
            </div>
            <MaterialList materials={whole} today={today} />
          </div>
        </section>
      ) : null}
      {parts.map((part) => (
        <div key={part ?? ""}>
          <h2 className={p.part}>{part ?? (parts.length > 1 ? "Other units" : "Units")}</h2>
          <section className={sky.card}>
            {units
              .filter((u) => u.part === part)
              .map((u) => (
                <div key={u.unitId} className={m.unit}>
                  <div className={m.unitHead}>
                    <span className={m.no}>{u.unitNo}</span>
                    <h3>{u.title}</h3>
                  </div>
                  <MaterialList materials={materials.filter((k) => k.unitId === u.unitId)} today={today} />
                </div>
              ))}
          </section>
        </div>
      ))}
    </SkyPage>
  );
}
