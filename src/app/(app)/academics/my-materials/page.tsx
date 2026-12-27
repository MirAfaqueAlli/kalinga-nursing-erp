import { ChevronRight, FolderOpen, UserX } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import p from "@/components/academics/lesson-plans.module.css";
import { MaterialList } from "@/components/academics/material-list";
import m from "@/components/academics/materials.module.css";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { ordinalYear } from "@/lib/batch-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { unitLabel } from "@/lib/lesson-plan-rules";
import { isNew } from "@/lib/material-rules";
import { listMaterials, listStudentSubjects, listStudentYears, MATERIALS_PATH, MY_MATERIALS_PATH } from "@/lib/materials";
import { unitNames } from "@/lib/syllabus-units";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A student's subjects with their notes, slides and links, of this year or an earlier one. */
export default async function MyMaterialsPage({ searchParams }: { searchParams: Promise<{ ayId?: string; q?: string }> }) {
  const session = await requireAnyPermission(["student.self.view", "assignments.material.view"]);
  const sp = await searchParams;
  const years = await listStudentYears(session.userId);
  const year = years.find((y) => y.ayId === Number(sp.ayId)) ?? years[0];
  // Students only: everyone else has all of them on the other page.
  if (!year && hasPermission(session, "assignments.material.view")) redirect(MATERIALS_PATH);
  if (!year) {
    return (
      <SkyPage>
        <SkyHero back={{ href: "/academics" }} badge="Academics" title="Study Materials" />
        <section className={sky.card}>
          <SkyEmpty icon={<UserX size={22} aria-hidden />} title="You are not in a batch yet" text="Please ask the college office." />
        </section>
      </SkyPage>
    );
  }
  const today = todayKolkataIso();
  const q = (sp.q ?? "").trim();
  const term = q.toLowerCase();
  const subjects = await listStudentSubjects(year);
  const { materials } = await listMaterials(subjects.map((x) => x.offeringId));
  const units = await unitNames(materials.flatMap((k) => k.unitId ?? []));
  const subject = new Map(subjects.map((x) => [x.offeringId, x]));
  const place = (k: (typeof materials)[number]) => {
    const u = k.unitId === null ? undefined : units.get(k.unitId);
    return `${subject.get(k.offeringId)!.title}, ${u ? `${unitLabel(u)}: ${u.title}` : "whole subject"}`;
  };
  const found = term ? materials.filter((k) => [k.title, k.note ?? "", place(k)].some((v) => v.toLowerCase().includes(term))) : [];

  return (
    <SkyPage>
      <SkyHero back={{ href: "/academics" }} badge="Academics" badgeText={`${year.batchName}, ${ordinalYear(year.yearNo)}`} title="Study Materials" />
      {materials.length > 0 || years.length > 1 ? (
        <LeaveFilter
          key={`${q}-${year.ayId}`}
          action={MY_MATERIALS_PATH}
          hidden={{}}
          q={materials.length > 0 ? q : undefined}
          searchLabel="Search study materials"
          searchPlaceholder="Title, unit or subject"
          selects={
            years.length > 1
              ? [
                  {
                    name: "ayId",
                    label: "Year",
                    value: String(year.ayId),
                    options: years.map((y) => ({ value: String(y.ayId), label: `${ordinalYear(y.yearNo)}, ${y.ayLabel}` })),
                  },
                ]
              : []
          }
          clearHref={q ? `${MY_MATERIALS_PATH}?ayId=${year.ayId}` : null}
        />
      ) : null}
      {term ? (
        found.length === 0 ? (
          <SkyEmpty icon={<FolderOpen size={22} aria-hidden />} title="Nothing found" />
        ) : (
          <section className={sky.card}>
            <div className={m.found}>
              <MaterialList materials={found} today={today} place={place} />
            </div>
          </section>
        )
      ) : subjects.length === 0 ? (
        <SkyEmpty icon={<FolderOpen size={22} aria-hidden />} title={`No subjects in ${year.ayLabel}`} />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <ul className={p.rows}>
            {subjects.map((x) => {
              const own = materials.filter((k) => k.offeringId === x.offeringId);
              const fresh = own.filter((k) => isNew(k.addedOn, today)).length;
              return (
                <li key={x.offeringId}>
                  <Link href={`${MY_MATERIALS_PATH}/${x.offeringId}`} className={`${p.row} ${m.mine}`}>
                    <span>
                      <strong>{x.title}</strong>
                      <small>{x.code}</small>
                    </span>
                    <span className={p.num}>{own.length > 0 ? plural(own.length, "material") : "Nothing yet"}</span>
                    <span>{fresh > 0 ? <span className={`${sky.pill} ${sky.pillGreen}`}>{fresh} new</span> : null}</span>
                    <ChevronRight size={18} aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </SkyPage>
  );
}
