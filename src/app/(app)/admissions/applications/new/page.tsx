import { asc, desc, eq } from "drizzle-orm";

import { db } from "@/db";
import { academicYear, programme } from "@/db/schema";
import { SkyBanner, SkyHero, SkyPage } from "@/components/sky/kit";
import { ApplicationWizard } from "@/components/students/application-wizard";
import { requirePermission } from "@/lib/auth";
import { getBloodGroupOptions, getMaster } from "@/lib/masters";
import { todayKolkataIso } from "@/lib/leave-rules";

import { createApplication } from "../../actions";

export default async function NewApplicationPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string }>;
}) {
  await requirePermission("student.application.add");
  const { error } = await searchParams;

  const [
    programmes,
    academicYears,
    categories,
    religions,
    addressTypes,
    relations,
    levels,
    documentTypes,
    bloodGroups,
  ] = await Promise.all([
    db
      .select({ programmeId: programme.programmeId, name: programme.name })
      .from(programme)
      .where(eq(programme.isActive, 1))
      .orderBy(asc(programme.name)),
    db
      .select({
        ayId: academicYear.ayId,
        label: academicYear.label,
        isCurrent: academicYear.isCurrent,
      })
      .from(academicYear)
      .orderBy(desc(academicYear.isCurrent), desc(academicYear.label)),
    getMaster("category"),
    getMaster("religion"),
    getMaster("address_type"),
    getMaster("relation"),
    getMaster("level"),
    getMaster("document_type"),
    getBloodGroupOptions(),
  ]);

  const toOpts = (rows: Array<{ valueId: number; code: string; label: string }>) =>
    rows.map((r) => ({ valueId: r.valueId, code: r.code, label: r.label }));

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/admissions/applications" }}
        badge="Admissions"
        title="New application"
      />

      <SkyBanner tone="error" message={error} />

      <ApplicationWizard
        action={createApplication}
        programmes={programmes}
        academicYears={academicYears}
        categories={toOpts(categories)}
        religions={toOpts(religions)}
        addressTypes={toOpts(addressTypes)}
        relations={toOpts(relations)}
        levels={toOpts(levels)}
        documentTypes={toOpts(documentTypes)}
        bloodGroups={bloodGroups}
        todayIso={todayKolkataIso()}
        hadError={Boolean(error)}
      />
    </SkyPage>
  );
}
