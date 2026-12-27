import { ImportWizard } from "@/components/import/import-wizard";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { loadImportReference } from "@/lib/import/import";
import { getCurrentAcademicYear } from "@/lib/structure";

export default async function DataImportPage() {
  await requirePermission("core.import.manage");
  const [reference, ay] = await Promise.all([
    loadImportReference(),
    getCurrentAcademicYear(),
  ]);

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText="Students & staff"
        title="Data Import"
      />
      <ImportWizard
        reference={reference}
        currentYearLabel={ay?.label ?? null}
      />
    </SkyPage>
  );
}
