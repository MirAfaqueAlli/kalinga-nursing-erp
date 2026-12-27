import { MastersWorkspace } from "@/components/core/masters-workspace";
import { SkyBanner, SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { groupMasterTypes } from "@/lib/master-catalog";
import {
  documentTypesNeededForAdmission,
  listAllMasterValuesGrouped,
  listMasterTypesWithCounts,
} from "@/lib/masters";

export default async function MastersPage({
  searchParams,
}: {
  searchParams: Promise<{ type?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("core.master.view");
  const { type, error, notice } = await searchParams;

  const canAdd = hasPermission(session, "core.master.add");
  const canEdit = hasPermission(session, "core.master.edit");
  const canDeactivate = hasPermission(session, "core.master.deactivate");

  const [types, valuesByTypeId, admissionDocs] = await Promise.all([
    listMasterTypesWithCounts(),
    listAllMasterValuesGrouped(),
    documentTypesNeededForAdmission(),
  ]);

  // Open on the asked-for list, else the first one in the left column's order.
  const initialSelectedCode =
    types.find((t) => t.code === type)?.code ??
    groupMasterTypes(types)[0]?.types[0]?.code ??
    "";

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={`${types.length} lists`}
        title="Masters"
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={error} />
        <SkyBanner tone="ok" message={notice} />
      </div>

      <MastersWorkspace
        key={initialSelectedCode}
        types={types}
        valuesByTypeId={valuesByTypeId}
        initialSelectedCode={initialSelectedCode}
        canAdd={canAdd}
        canEdit={canEdit}
        canDeactivate={canDeactivate}
        admissionDocCodes={[...admissionDocs]}
      />
    </SkyPage>
  );
}
