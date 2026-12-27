import { asc, eq } from "drizzle-orm";
import { connection } from "next/server";

import { db } from "@/db";
import { academicYear, department, institution, programme } from "@/db/schema";
import { departmentBlurb, LANDING, programmeFullName } from "@/lib/landing-content";
import { documentTypesNeededForAdmission, getMaster } from "@/lib/masters";

/** A field counts as filled only if it has real content (not "A" or "-"). */
const filled = (v: string | null | undefined): v is string => (v ?? "").trim().length >= 3;

export type LandingData = Awaited<ReturnType<typeof loadLandingData>>;

/** Everything the public landing page shows, from live records. Read-only and public-safe. */
export async function loadLandingData() {
  // Only when somebody opens the page: the build may run where there is no database.
  await connection();
  const [instRows, programmes, departments, yearRows, docsNeeded, docTypes] = await Promise.all([
    db
      .select({
        name: institution.name,
        address: institution.address,
        phone: institution.phone,
        email: institution.email,
        website: institution.website,
        logoUrl: institution.logoUrl,
        affiliation: institution.universityAffiliation,
      })
      .from(institution)
      .orderBy(asc(institution.institutionId))
      .limit(1),
    db
      .select({ id: programme.programmeId, name: programme.name, years: programme.durationYears })
      .from(programme)
      .where(eq(programme.isActive, 1))
      .orderBy(asc(programme.name)),
    db
      .select({ id: department.deptId, name: department.name })
      .from(department)
      .where(eq(department.isActive, 1))
      .orderBy(asc(department.name)),
    db
      .select({ label: academicYear.label })
      .from(academicYear)
      .where(eq(academicYear.isCurrent, 1))
      .limit(1),
    documentTypesNeededForAdmission().catch(() => new Set<string>()),
    getMaster("document_type").catch(() => []),
  ]);

  const inst = instRows[0];
  const name = inst?.name?.trim() || "Nursing College";
  const address = filled(inst?.address) ? inst.address.trim() : null;

  const programmeList = programmes.map((p) => ({
    id: p.id,
    name: p.name,
    fullName: programmeFullName(p.name),
    years: Number(p.years ?? 0) || null,
  }));

  return {
    name,
    address,
    phone: filled(inst?.phone) ? inst.phone.trim() : null,
    email: filled(inst?.email) ? inst.email.trim() : null,
    website: filled(inst?.website) ? inst.website.trim() : null,
    logoUrl: inst?.logoUrl?.trim() || null,
    affiliation: filled(inst?.affiliation) ? inst.affiliation.trim() : null,
    session: yearRows[0]?.label?.replace("-", "–") ?? null,
    programmes: programmeList,
    departments: departments.map((d) => ({ ...d, blurb: departmentBlurb(d.name) })),
    admissionDocuments: docTypes.filter((d) => docsNeeded.has(d.code)).map((d) => d.label),
    content: LANDING,
  };
}

/** "B.Sc Nursing and GNM programmes" style list for sentences. */
export function joinNames(names: string[]): string {
  if (names.length <= 1) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names[names.length - 1]}`;
}
