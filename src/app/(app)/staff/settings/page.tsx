import { and, asc, count, countDistinct, eq, gte } from "drizzle-orm";
import { BriefcaseBusiness, Pencil, Plus } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Rows, Text, Toggle } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { academicYear, designation, leaveEntitlement, leaveType, staff } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { todayKolkataIso } from "@/lib/leave-rules";
import { DESIGNATION_GROUPS, designationGroup } from "@/lib/staff-directory-rules";

import { createDesignation, toggleDesignationActive, updateDesignation } from "../actions";

export default async function DesignationsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requirePermission("staff.designation.view");
  const sp = await searchParams;
  const can = (code: string) => hasPermission(session, code);
  const canRules = can("staff.leave_rule.view");
  const canCopyRules = can("staff.leave_rule.add");

  const [list, holders, ruled] = await Promise.all([
    db.select().from(designation).orderBy(asc(designation.designationId)),
    db
      .select({ id: staff.designationId, n: count() })
      .from(staff)
      .where(eq(staff.status, "active"))
      .groupBy(staff.designationId),
    // Kinds of leave with a rule in a year still running or to come.
    db
      .select({ id: leaveEntitlement.designationId, n: countDistinct(leaveEntitlement.leaveTypeId) })
      .from(leaveEntitlement)
      .innerJoin(academicYear, eq(leaveEntitlement.ayId, academicYear.ayId))
      .innerJoin(leaveType, eq(leaveEntitlement.leaveTypeId, leaveType.leaveTypeId))
      .where(
        and(eq(leaveEntitlement.isActive, 1), eq(leaveType.isActive, 1), gte(academicYear.endDate, todayKolkataIso())),
      )
      .groupBy(leaveEntitlement.designationId),
  ]);
  const staffN = new Map(holders.map((x) => [x.id, Number(x.n)]));
  const rulesN = new Map(ruled.map((x) => [x.id, Number(x.n)]));
  const sorted = [...list].sort((x, y) => designationGroup(x.category).order - designationGroup(y.category).order);
  const withRules = sorted.filter((d) => d.isActive === 1 && rulesN.get(d.designationId));

  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/staff" }}
        badge="Staff"
        badgeText={`${list.filter((d) => d.isActive === 1).length} in use`}
        title="Designations"
        actions={
          can("staff.designation.add") ? (
            <SkyDialogButton
              key={sp.notice ?? ""}
              label="Add designation"
              icon={<Plus size={17} aria-hidden />}
              className={`${sky.button} ${sky.primary}`}
              title="Add designation"
            >
              <KeepForm action={createDesignation} submitLabel="Add" pendingLabel="Adding…" className={r.dialogForm}>
                <div className={a.grid2}>
                  <Fields />
                  {canCopyRules && withRules.length > 0 ? (
                    <label className={a.span2}>
                      <span className={sky.label}>Leave rules</span>
                      <select
                        name="rulesFrom"
                        defaultValue={withRules[withRules.length - 1].designationId}
                        className={sky.select}
                      >
                        {withRules.map((d) => (
                          <option key={d.designationId} value={d.designationId}>
                            Same as {d.title}
                          </option>
                        ))}
                        <option value="">Set later</option>
                      </select>
                    </label>
                  ) : null}
                </div>
              </KeepForm>
            </SkyDialogButton>
          ) : null
        }
      />

      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      <div className={a.stack}>
        <Rows
          title="Posts"
          emptyText="No designations yet."
          items={sorted.map((d) => {
            const n = staffN.get(d.designationId) ?? 0;
            const rules = rulesN.get(d.designationId) ?? 0;
            const people = `${n} staff`;
            return {
              key: d.designationId,
              isActive: d.isActive === 1,
              icon: <BriefcaseBusiness size={18} aria-hidden />,
              name: d.title,
              sub: designationGroup(d.category).label,
              mid: (
                <>
                  {n > 0 && can("staff.profile.view") ? (
                    <Link href={`/staff/directory?designationId=${d.designationId}`} className={st.link}>
                      {people}
                    </Link>
                  ) : (
                    <span>{people}</span>
                  )}
                  {d.isActive !== 1 ? null : rules > 0 ? (
                    <span>
                      {rules} {rules === 1 ? "kind" : "kinds"} of leave
                    </span>
                  ) : canRules ? (
                    <Link href="/staff/leave-rules" className={`${sky.pill} ${sky.pillAmber}`}>
                      No leave rules
                    </Link>
                  ) : (
                    <span className={`${sky.pill} ${sky.pillAmber}`}>No leave rules</span>
                  )}
                </>
              ),
              actions: (
                <>
                  {can("staff.designation.edit") ? (
                    <SkyDialogButton
                      label="Edit"
                      icon={<Pencil size={14} aria-hidden />}
                      className={ghostSmall}
                      title="Edit designation"
                    >
                      <KeepForm
                        action={updateDesignation}
                        submitLabel="Save"
                        pendingLabel="Saving…"
                        className={r.dialogForm}
                      >
                        <input type="hidden" name="id" value={d.designationId} />
                        <div className={a.grid2}>
                          <Fields value={d} />
                        </div>
                      </KeepForm>
                    </SkyDialogButton>
                  ) : null}
                  {can("staff.designation.deactivate") ? (
                    <Toggle action={toggleDesignationActive} id={d.designationId} isActive={d.isActive === 1} hidden={null} />
                  ) : null}
                </>
              ),
            };
          })}
        />
      </div>
    </SkyPage>
  );
}

function Fields({ value }: { value?: { title: string; category: string | null } }) {
  const known = DESIGNATION_GROUPS.some((x) => x.value === value?.category);
  return (
    <>
      <Text label="Designation *" name="title" value={value?.title} required maxLength={150} placeholder="e.g. Lab Assistant" />
      <label>
        <span className={sky.label}>Group *</span>
        <select name="category" required defaultValue={value?.category ?? ""} className={sky.select}>
          <option value="" disabled>
            Choose…
          </option>
          {DESIGNATION_GROUPS.map((x) => (
            <option key={x.value} value={x.value}>
              {x.label}
            </option>
          ))}
          {value?.category && !known ? <option value={value.category}>{value.category}</option> : null}
        </select>
      </label>
    </>
  );
}
