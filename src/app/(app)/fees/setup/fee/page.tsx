import { redirect } from "next/navigation";

import { removeFeeAction } from "@/app/(app)/fees/setup/actions";
import { FeeForm } from "@/components/fees/setup/fee-form";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { yearLabel } from "@/lib/counter-rules";
import { loadFeeForm, SETUP_PATH } from "@/lib/fee-setup";
import { todayCollegeIso } from "@/lib/fees";

export const dynamic = "force-dynamic";

/** All amounts of one course and year in one form. */
export default async function FeePage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requirePermission("fees.structure.view")]);
  const [programmeId, yearNo, ayId] = [sp.course, sp.study, sp.year].map((v) => (typeof v === "string" && /^\d{1,9}$/.test(v) ? Number(v) : 0));
  const data = programmeId && yearNo && ayId ? await loadFeeForm({ programmeId, yearNo, ayId }) : null;
  if (!data) redirect(SETUP_PATH);
  const { course, session: year, fee, bills } = data;
  const slot = { course: programmeId, study: yearNo, year: ayId, ...(fee ? { was: fee.structureId } : {}) };

  return (
    <SkyPage>
      <SkyHero
        badge="Fee Setup"
        badgeText={year.label}
        title={`${course.name}, ${yearLabel(yearNo)}`}
        back={{ href: `${SETUP_PATH}?year=${ayId}` }}
        actions={
          fee && bills.length === 0 && hasPermission(session, "fees.structure.deactivate") ? (
            <SkyDialogButton label="Take this fee away" title="Take this fee away?" className={`${sky.button} ${sky.ghost}`}>
              <KeepForm action={removeFeeAction} submitLabel="Take it away" pendingLabel="Saving…" danger>
                {Object.entries(slot).map(([k, v]) => (
                  <input key={k} type="hidden" name={k} value={v} />
                ))}
                <p>No student has it. The year will show as not set again.</p>
              </KeepForm>
            </SkyDialogButton>
          ) : null
        }
      />
      <FeeForm
        key={fee?.structureId ?? "new"}
        slot={slot}
        lines={fee?.lines ?? []}
        types={data.types}
        bills={bills}
        plans={data.plans}
        defaultPlanId={data.defaultPlanId}
        due={data.due}
        year={{ startDate: year.startDate, endDate: year.endDate }}
        today={todayCollegeIso()}
        canSave={hasPermission(session, fee ? "fees.structure.edit" : "fees.structure.add")}
      />
    </SkyPage>
  );
}
