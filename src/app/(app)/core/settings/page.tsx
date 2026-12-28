import { asc, desc, eq } from "drizzle-orm";

import { SettingsWorkspace } from "@/components/settings/settings-workspace";
import { SkyBanner, SkyHero, SkyPage } from "@/components/sky/kit";
import { db } from "@/db";
import { academicYear, feeHead, programme } from "@/db/schema";
import { DEFAULT_REQUIRED_DOCS } from "@/lib/admission-rules";
import { ABSENT_DAYS_SETTING, DEFAULT_ABSENT_DAYS } from "@/lib/attendance-day-rules";
import {
  CLOSE_MARGIN_SETTING,
  DEFAULT_CLOSE_MARGIN,
  DEFAULT_LOW_AFTER,
  DEFAULT_WARN_AGAIN_DAYS,
  LOW_AFTER_SETTING,
  WARN_AGAIN_SETTING,
} from "@/lib/low-attendance-rules";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getMaster } from "@/lib/masters";
import { listSettings } from "@/lib/settings";
import { isTimetableSetting } from "@/lib/timetable";
import { isYearStepSetting } from "@/lib/year-steps";
import {
  SETTING_GROUPS,
  LISTED_SETTINGS,
  SETTINGS,
  type SettingGroup,
} from "@/lib/settings-registry";

/** Stored settings edited together with another one on its own page. */
const COVERED_ELSEWHERE = new Set([
  "fees.due_day_of_month",
  "institution.principal_name", // edited on Core → Institution
  // Library memberships no longer end.
  "library.membership_validity",
  "library.membership_warn_days",
]);

export default async function SettingsPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("core.setting.view");
  const { group, error, notice } = await searchParams;
  const canEdit = hasPermission(session, "core.setting.edit");

  const [rows, heads, docTypes, programmes, years] = await Promise.all([
    listSettings(),
    db
      .select({ name: feeHead.name })
      .from(feeHead)
      .where(eq(feeHead.isActive, 1))
      .orderBy(asc(feeHead.name)),
    getMaster("document_type"),
    db
      .select({ programmeId: programme.programmeId, name: programme.name })
      .from(programme)
      .where(eq(programme.isActive, 1))
      .orderBy(asc(programme.name)),
    db
      .select({ label: academicYear.label })
      .from(academicYear)
      .orderBy(desc(academicYear.isCurrent), desc(academicYear.label))
      .limit(1),
  ]);

  const year = new Date().getFullYear();
  const ayLabel = years[0]?.label ?? `${year}-${String(year + 1).slice(-2)}`;
  const known = new Set(SETTINGS.map((s) => s.key));
  // Only the settings this page shows go to the browser.
  const values: Record<string, unknown> = {
    // Work with these numbers before anyone has saved them.
    [ABSENT_DAYS_SETTING]: DEFAULT_ABSENT_DAYS,
    [CLOSE_MARGIN_SETTING]: DEFAULT_CLOSE_MARGIN,
    [LOW_AFTER_SETTING]: DEFAULT_LOW_AFTER,
    [WARN_AGAIN_SETTING]: DEFAULT_WARN_AGAIN_DAYS,
    ...Object.fromEntries(rows.filter((r) => known.has(r.key)).map((r) => [r.key, r.value as unknown])),
  };
  const others = rows
    .filter((r) => !known.has(r.key) && !COVERED_ELSEWHERE.has(r.key) && !isTimetableSetting(r.key) && !isYearStepSetting(r.key))
    .map((r) => ({ key: r.key, value: r.value as unknown }));
  const initialGroup: SettingGroup = SETTING_GROUPS.some((g) => g.id === group)
    ? (group as SettingGroup)
    : SETTING_GROUPS[0].id;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={`${LISTED_SETTINGS.length} settings`}
        title="Settings"
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={error} />
        <SkyBanner tone="ok" message={notice} />
      </div>

      <SettingsWorkspace
        initialGroup={initialGroup}
        values={values}
        feeHeads={heads.map((h) => h.name)}
        ayLabel={ayLabel}
        year={year}
        canEdit={canEdit}
        docTypes={docTypes.map((d) => ({ code: d.code, label: d.label }))}
        programmes={programmes}
        requiredDocs={
          values["admissions.required_documents_by_programme"] ??
          DEFAULT_REQUIRED_DOCS
        }
        others={others}
      />
    </SkyPage>
  );
}
