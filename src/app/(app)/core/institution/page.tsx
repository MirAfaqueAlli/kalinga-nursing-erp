import { InstitutionEditor, type InstitutionValues } from "@/components/institution/institution-editor";
import { SkyBanner, SkyHero, SkyPage } from "@/components/sky/kit";
import { db } from "@/db";
import { institution } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getPrincipalName } from "@/lib/letterhead";

import { saveInstitution } from "../actions";

/** The details the Overview checklist expects; counted for the header. */
const EXPECTED: (keyof InstitutionValues)[] = [
  "name",
  "principalName",
  "councilRegNo",
  "universityAffiliation",
  "phone",
  "email",
  "address",
  "logoUrl",
];

export default async function InstitutionPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requirePermission("core.institution.view");
  const { error, notice } = await searchParams;
  const canEdit = hasPermission(session, "core.institution.edit");

  const [rows, principalName] = await Promise.all([db.select().from(institution).limit(1), getPrincipalName()]);
  const inst = rows[0] ?? null;

  const initial: InstitutionValues = {
    name: inst?.name ?? "",
    principalName: principalName ?? "",
    councilRegNo: inst?.councilRegNo ?? "",
    universityAffiliation: inst?.universityAffiliation ?? "",
    phone: inst?.phone ?? "",
    email: inst?.email ?? "",
    website: inst?.website ?? "",
    address: inst?.address ?? "",
    logoUrl: inst?.logoUrl ?? "",
  };
  const missing = EXPECTED.filter((k) => !initial[k].trim()).length;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={missing > 0 ? `${missing} detail${missing === 1 ? "" : "s"} missing` : undefined}
        title="Institution"
      />
      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={error} />
        <SkyBanner tone="ok" message={notice} />
      </div>
      <InstitutionEditor
        initial={initial}
        institutionId={inst?.institutionId ?? null}
        canEdit={canEdit}
        action={saveInstitution}
      />
    </SkyPage>
  );
}
