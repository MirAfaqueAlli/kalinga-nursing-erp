import { BookOpen } from "lucide-react";
import { redirect } from "next/navigation";

import { AssignTeachers } from "@/components/academics/assign-teachers";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { listYearSpans } from "@/lib/academic-calendar";
import { requirePermission } from "@/lib/auth";
import { ordinalYear } from "@/lib/batch-rules";
import { deptInScope, getDepartmentScope, OFFERING_DEPARTMENT } from "@/lib/department-scope";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { rolesOf } from "@/lib/subject-rules";
import { listSubjectBatches, listSubjects, listTeacherChoices, syncSubjects, toAssign } from "@/lib/subjects";

import { assignTeachers } from "../../subject-actions";

const HOME = "/academics/offerings";

/** One batch's subjects with who teaches each part, all saved together. */
export default async function AssignTeachersPage({
  searchParams,
}: {
  searchParams: Promise<{ ayId?: string; batchId?: string; error?: string }>;
}) {
  const session = await requirePermission("academics.offering.view");
  const sp = await searchParams;
  const today = todayKolkataIso();
  const [scope, years] = await Promise.all([
    getDepartmentScope(session, { any: "academics.offering.edit", own: OFFERING_DEPARTMENT }),
    listYearSpans(),
  ]);
  const ay = years.find((y) => y.ayId === Number(sp.ayId)) ?? years.find((y) => y.isCurrent === 1) ?? years[0];
  if (!ay) redirect(HOME);
  // A finished year is only looked at.
  if (ay.endDate && ay.endDate < today) redirect(`${HOME}?ayId=${ay.ayId}${Number(sp.batchId) ? `&batchId=${Number(sp.batchId)}` : ""}`);
  const batches = (await listSubjectBatches(ay)).filter((b) => deptInScope(scope, b.deptId));
  const batch = batches.find((b) => b.batchId === Number(sp.batchId)) ?? batches[0];
  if (!batch) redirect(HOME);
  await syncSubjects(ay, session.userId, today);

  const [all, choices, master] = await Promise.all([
    listSubjects({ ayId: ay.ayId, batchIds: batches.map((b) => b.batchId), today }),
    listTeacherChoices(ay.ayId, today),
    getMaster("offering_faculty_role", { includeInactive: true }),
  ]);
  const on = all.filter((x) => x.isActive);
  const subjects = on.filter((x) => x.batchId === batch.batchId);
  const used = new Set(subjects.flatMap((x) => x.teachers.flatMap((t) => rolesOf(t.role))));
  const parts = master.filter((m) => m.isActive || used.has(m.code)).map((m) => ({ code: m.code, label: m.label }));
  const activeCodes = master.filter((m) => m.isActive).map((m) => m.code);

  const query = (batchId: number) => {
    const p = new URLSearchParams({ batchId: String(batchId) });
    if (sp.ayId) p.set("ayId", String(ay.ayId));
    return p;
  };
  const list = `${HOME}?${query(batch.batchId)}`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: list }}
        badge={batch.yearNo ? `${batch.name}, ${ordinalYear(batch.yearNo)}` : batch.name}
        badgeText={ay.label}
        title="Assign teachers"
        tabs={
          batches.length > 1
            ? batches.map((b) => ({
                label: b.name,
                value: on.filter((x) => x.batchId === b.batchId).length,
                href: `${HOME}/teachers?${query(b.batchId)}`,
                active: b.batchId === batch.batchId,
              }))
            : undefined
        }
        tabsLabel="Batch"
      />
      <SkyBanner tone="error" message={sp.error} />
      {subjects.length === 0 ? (
        <SkyEmpty icon={<BookOpen size={22} aria-hidden />} title="No subjects in the Curriculum for this year of study" />
      ) : (
        <AssignTeachers
          key={`${ay.ayId}-${batch.batchId}`}
          action={assignTeachers}
          returnTo={list}
          parts={parts}
          subjects={subjects.map((x) => toAssign(x, activeCodes))}
          people={choices.map(({ subjects: teaches, ...p }) => ({
            ...p,
            otherSubjects: teaches.filter((t) => t.batchId !== batch.batchId).length,
          }))}
        />
      )}
    </SkyPage>
  );
}
