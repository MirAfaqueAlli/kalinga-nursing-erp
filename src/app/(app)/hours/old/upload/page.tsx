import { notFound } from "next/navigation";

import { OldHoursUpload } from "@/components/hours/old-hours-upload";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { HOURS_EDIT_DEPARTMENT } from "@/lib/department-scope";
import { OLD_HOURS_PATH, openOldHours, yearTitle } from "@/lib/hours-sheet";
import { ATTENDANCE_EDIT_LOCKED } from "@/lib/teaching-access";

import { readOldHoursFileAction, saveOldHoursAction } from "../../actions";

/** Old hours of a batch and year from a filled-in Excel sheet. */
export default async function UploadOldHoursPage({ searchParams }: { searchParams: Promise<{ batchId?: string; year?: string }> }) {
  const session = await requireAnyPermission(["hours.record.edit", HOURS_EDIT_DEPARTMENT, ATTENDANCE_EDIT_LOCKED]);
  const sp = await searchParams;
  const { open } = await openOldHours(session, { batchId: sp.batchId, year: sp.year });
  // Never another batch or year than the one in the address.
  if (!open || open.batch.batchId !== Number(sp.batchId) || open.yearNo !== Number(sp.year)) notFound();
  const query = new URLSearchParams({ batchId: String(open.batch.batchId), year: String(open.yearNo) });
  return (
    <SkyPage>
      <SkyHero
        back={{ href: `${OLD_HOURS_PATH}?${query}` }}
        badge="Hours"
        badgeText={`${open.batch.name} · ${yearTitle(open.yearNo)}`}
        title="Upload Old Hours"
      />
      <OldHoursUpload
        place={{ batchId: open.batch.batchId, yearNo: open.yearNo }}
        subjects={open.subjects}
        students={open.students}
        sheetHref={`${OLD_HOURS_PATH}/sheet?${query}`}
        listHref={`${OLD_HOURS_PATH}?${query}`}
        read={readOldHoursFileAction}
        save={saveOldHoursAction}
      />
    </SkyPage>
  );
}
