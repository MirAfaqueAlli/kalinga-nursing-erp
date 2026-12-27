import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { CalendarRange, Plus, RefreshCw, Users } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import { academicYear, designation, leaveBalance, leaveType, staff } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { isNoLimitRule, listStaffEntitlementsForYear, todayKolkataIso } from "@/lib/leave";
import type { LeaveEntitlementRuleDTO } from "@/lib/leave-rules";
import { getTypesSkippingHolidays } from "@/lib/staff-leave";
import { getCurrentAcademicYear } from "@/lib/structure";

import {
  changeStaffLeaveDays,
  refreshStaffLeaveBalances,
  saveStaffLeaveRule,
  saveStaffLeaveType,
  switchStaffLeaveRule,
  switchStaffLeaveType,
} from "../leave-actions";

const PAGE_SIZE = 20;
const PATH = "/staff/leave-rules";
type TabKey = "rules" | "balances" | "types";

const daysText = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

/** The limits of a rule in a few words, e.g. "Up to 5 at a time · 2 days' notice". */
function ruleNotes(x: LeaveEntitlementRuleDTO): string {
  return [
    // Nothing to use until someone is given days, e.g. Compensatory Off.
    x.allowedDays === 0 && !x.allowExceed ? "Given by hand" : null,
    x.maxConsecutiveDays != null ? `Up to ${x.maxConsecutiveDays} at a time` : null,
    x.minNoticeDays > 0 ? `${x.minNoticeDays} ${x.minNoticeDays === 1 ? "day's" : "days'"} notice` : null,
    x.requiresDocument ? "Document needed" : null,
    x.halfDayAllowed ? null : "No half days",
    x.allowExceed && !isNoLimitRule(x) ? "Can go over" : null,
    x.carryForwardDays > 0 ? `Up to ${x.carryForwardDays} carried over` : null,
  ]
    .filter(Boolean)
    .join(" · ");
}

export default async function StaffLeaveRulesPage({
  searchParams,
}: {
  searchParams: Promise<{
    ayId?: string;
    tab?: string;
    q?: string;
    page?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("staff.leave_rule.view");
  const sp = await searchParams;

  const canManageDays = hasPermission(session, "staff.leave.balance.manage");
  const canProfile = hasPermission(session, "staff.profile.view");
  // Everyone's days taken are the office's business, like the leave queue.
  const canBalances = canManageDays || hasPermission(session, "staff.leave.approve_principal");

  const tab: TabKey = sp.tab === "types" || (sp.tab === "balances" && canBalances) ? sp.tab : "rules";
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const rawPage = Number(sp.page);

  const [years, currentAy, designations, types, skipping] = await Promise.all([
    db
      .select({ ayId: academicYear.ayId, label: academicYear.label, endDate: academicYear.endDate })
      .from(academicYear)
      .orderBy(desc(academicYear.isCurrent), desc(academicYear.ayId)),
    getCurrentAcademicYear(),
    db
      .select({ id: designation.designationId, title: designation.title })
      .from(designation)
      .where(eq(designation.isActive, 1))
      .orderBy(asc(designation.designationId)),
    db
      .select()
      .from(leaveType)
      .where(inArray(leaveType.appliesTo, ["staff", "both"]))
      .orderBy(asc(leaveType.name)),
    getTypesSkippingHolidays(),
  ]);

  const ay =
    years.find((y) => y.ayId === Number(sp.ayId)) ??
    years.find((y) => y.ayId === currentAy?.ayId) ??
    years[0] ??
    null;
  const ayId = ay?.ayId ?? 0;
  // A finished year is a record: it can only be looked at.
  const over = Boolean(ay?.endDate && ay.endDate < todayKolkataIso());
  const canAdd = !over && hasPermission(session, "staff.leave_rule.add");
  const canEdit = !over && hasPermission(session, "staff.leave_rule.edit");
  const canSwitch = !over && hasPermission(session, "staff.leave_rule.deactivate");
  const liveTypes = types.filter((t) => t.isActive === 1);
  const offTypes = types.filter((t) => t.isActive !== 1);

  const [rules, people, balances] =
    ayId > 0
      ? await Promise.all([
          listStaffEntitlementsForYear(ayId, { includeInactive: true }),
          db
            .select({
              staffId: staff.staffId,
              name: staff.name,
              photoUrl: staff.photoUrl,
              employeeCode: staff.employeeCode,
              userId: staff.userId,
              designationId: staff.designationId,
              designationTitle: designation.title,
            })
            .from(staff)
            .innerJoin(designation, eq(staff.designationId, designation.designationId))
            .where(eq(staff.status, "active"))
            .orderBy(asc(staff.name)),
          tab === "balances"
            ? db
                .select({
                  staffId: leaveBalance.staffId,
                  leaveTypeId: leaveBalance.leaveTypeId,
                  allowedDays: leaveBalance.allowedDays,
                  availedDays: leaveBalance.availedDays,
                })
                .from(leaveBalance)
                .where(and(eq(leaveBalance.personType, "staff"), eq(leaveBalance.ayId, ayId)))
            : Promise.resolve([]),
        ])
      : [[], [], []];

  // One rule per designation and type; a switched-on one wins.
  const ruleOf = new Map<string, LeaveEntitlementRuleDTO>();
  for (const x of rules) {
    const key = `${x.designationId}:${x.leaveTypeId}`;
    if (!ruleOf.get(key)?.isActive) ruleOf.set(key, x);
  }
  const balanceOf = new Map(balances.map((b) => [`${b.staffId}:${b.leaveTypeId}`, b]));
  const liveDesignations = new Set(designations.map((d) => d.id));
  const liveTypeIds = new Set(liveTypes.map((t) => t.leaveTypeId));

  const needle = q.toLowerCase();
  const found = people.filter(
    (x) => !needle || [x.name, x.employeeCode, x.designationTitle].some((v) => v.toLowerCase().includes(needle)),
  );
  const totalPages = Math.max(1, Math.ceil(found.length / PAGE_SIZE));
  const page = Math.min(Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1, totalPages);
  const shown = found.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const ayParam = ay && ay.ayId !== currentAy?.ayId ? String(ay.ayId) : "";
  const href = (over: { tab?: TabKey; q?: string; page?: number }) => {
    const v = { tab, q: "", page: 1, ...over };
    const p = new URLSearchParams();
    if (ayParam) p.set("ayId", ayParam);
    if (v.tab !== "rules") p.set("tab", v.tab);
    if (v.q) p.set("q", v.q);
    if (v.page > 1) p.set("page", String(v.page));
    const s = p.toString();
    return `${PATH}${s ? `?${s}` : ""}`;
  };
  const returnTo = href({ q, page });
  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;

  const yearSelect =
    years.length > 1
      ? [
          {
            name: "ayId",
            label: "Academic year",
            value: String(ayId),
            options: years.map((y) => ({ value: String(y.ayId), label: y.label })),
          },
        ]
      : [];

  const typeRow = (t: (typeof types)[number]) => (
    <li key={t.leaveTypeId} className={`${r.row} ${t.isActive === 1 ? "" : r.off}`}>
      <div className={r.who}>
        <span className={r.code}>
          <CalendarRange size={18} aria-hidden />
        </span>
        <div className={st.cellText}>
          <span className={r.name}>{t.name}</span>
          <span className={r.sub}>{t.appliesTo === "both" ? "Students and staff" : "Staff"}</span>
        </div>
      </div>
      <div className={`${r.mid} ${a.mid}`}>
        <span>{skipping.has(t.leaveTypeId) ? "Sundays and holidays don't count" : "Every day counts"}</span>
      </div>
      <div className={`${r.actions} ${st.rowActions}`}>
        {hasPermission(session, "staff.leave_rule.edit") ? (
          <SkyDialogButton label="Edit" className={ghostSmall} title={`Edit ${t.name}`}>
            <KeepForm action={saveStaffLeaveType} submitLabel="Save" pendingLabel="Saving…" className={r.dialogForm}>
              <input type="hidden" name="id" value={t.leaveTypeId} />
              <input type="hidden" name="returnTo" value={returnTo} />
              <label className={r.field}>
                <span className={sky.label}>Name</span>
                <input name="name" required maxLength={100} defaultValue={t.name} className={sky.input} />
              </label>
              <label className={a.check}>
                <input type="checkbox" name="skipHolidays" value="1" defaultChecked={skipping.has(t.leaveTypeId)} />
                Sundays and holidays don&apos;t count
              </label>
            </KeepForm>
          </SkyDialogButton>
        ) : null}
        {hasPermission(session, "staff.leave_rule.deactivate") ? (
          t.isActive === 1 ? (
            <SkyDialogButton label="Switch off" className={ghostSmall} title={`Switch off ${t.name}?`}>
              <form action={switchStaffLeaveType} className={r.dialogForm}>
                <input type="hidden" name="id" value={t.leaveTypeId} />
                <input type="hidden" name="nextActive" value="0" />
                <input type="hidden" name="returnTo" value={returnTo} />
                <p>
                  {t.appliesTo === "both"
                    ? "Students use this leave type too. It stops for both."
                    : "Nobody can ask for it until it is switched on again."}
                </p>
                <div className={sky.dialogActions}>
                  <SkyCancel />
                  <SkySubmit className={`${sky.button} ${sky.dangerSolid}`} pendingLabel="Saving…">
                    Switch off
                  </SkySubmit>
                </div>
              </form>
            </SkyDialogButton>
          ) : (
            <form action={switchStaffLeaveType}>
              <input type="hidden" name="id" value={t.leaveTypeId} />
              <input type="hidden" name="nextActive" value="1" />
              <input type="hidden" name="returnTo" value={returnTo} />
              <SkySubmit className={ghostSmall} pendingLabel="Saving…">
                Switch on
              </SkySubmit>
            </form>
          )
        ) : null}
      </div>
    </li>
  );

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/staff" }}
        badge="Staff"
        badgeText={ay ? `${ay.label}${over ? " · Finished" : ""}` : undefined}
        title="Leave Rules & Balances"
        actions={
          tab === "balances" ? (
            canManageDays && !over && ay ? (
              <form action={refreshStaffLeaveBalances}>
                <input type="hidden" name="ayId" value={ayId} />
                <input type="hidden" name="returnTo" value={returnTo} />
                <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Updating…">
                  <RefreshCw size={16} aria-hidden /> Update from rules
                </SkySubmit>
              </form>
            ) : null
          ) : canAdd && ay ? (
            <SkyDialogButton
              label="Add leave type"
              icon={<Plus size={16} aria-hidden />}
              className={`${sky.button} ${sky.primary}`}
              title="Add leave type"
            >
              <KeepForm action={saveStaffLeaveType} submitLabel="Add" pendingLabel="Adding…" className={r.dialogForm}>
                <input type="hidden" name="ayId" value={ayId} />
                <input type="hidden" name="returnTo" value={returnTo} />
                <div className={a.grid2}>
                  <label className={a.span3}>
                    <span className={sky.label}>Name</span>
                    <input name="name" required maxLength={100} className={sky.input} />
                  </label>
                  <label className={a.span3}>
                    <span className={sky.label}>Days a year, for every designation</span>
                    <input
                      name="days"
                      type="number"
                      min={0}
                      max={365}
                      step="0.5"
                      defaultValue={10}
                      className={sky.input}
                    />
                  </label>
                  <label className={`${a.check} ${a.span3}`}>
                    <input type="checkbox" name="noLimit" value="1" />
                    No limit, like unpaid leave
                  </label>
                  <label className={`${a.check} ${a.span3}`}>
                    <input type="checkbox" name="skipHolidays" value="1" />
                    Sundays and holidays don&apos;t count
                  </label>
                </div>
              </KeepForm>
            </SkyDialogButton>
          ) : null
        }
        tabs={[
          {
            label: "Rules",
            value: rules.filter(
              (x) => x.isActive && liveTypeIds.has(x.leaveTypeId) && liveDesignations.has(x.designationId ?? 0),
            ).length,
            href: href({ tab: "rules" }),
            active: tab === "rules",
          },
          ...(canBalances
            ? [
                {
                  label: "Balances",
                  value: people.length,
                  href: href({ tab: "balances" }),
                  active: tab === "balances",
                },
              ]
            : []),
          {
            label: "Leave types",
            value: liveTypes.length,
            href: href({ tab: "types" }),
            active: tab === "types",
          },
        ]}
        tabsLabel="Leave rules"
      />

      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      {tab === "rules" ? (
        <>
          {yearSelect.length > 0 ? (
            <LeaveFilter key={ayId} action={PATH} hidden={{}} selects={yearSelect} clearHref={null} />
          ) : null}
          {designations.length === 0 || liveTypes.length === 0 || !ay ? (
            <SkyEmpty
              icon={<CalendarRange size={22} />}
              title={
                !ay ? "No academic year yet" : liveTypes.length === 0 ? "No leave types yet" : "No designations yet"
              }
            />
          ) : (
            <section className={`${sky.card} ${sky.rise} ${st.rulesCard}`}>
              <table className={st.rules}>
                <thead>
                  <tr>
                    <th scope="col">Designation</th>
                    {liveTypes.map((t) => (
                      <th key={t.leaveTypeId} scope="col">
                        {t.name}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {designations.map((d) => (
                    <tr key={d.id}>
                      <th scope="row">
                        <strong>{d.title}</strong>
                      </th>
                      {liveTypes.map((t) => {
                        const rule = ruleOf.get(`${d.id}:${t.leaveTypeId}`) ?? null;
                        const text = !rule
                          ? "Not set"
                          : !rule.isActive
                            ? "Off"
                            : isNoLimitRule(rule)
                              ? "No limit"
                              : daysText(rule.allowedDays);
                        return (
                          <td key={t.leaveTypeId}>
                            {(rule ? canEdit : canAdd) ? (
                              <SkyDialogButton
                                label={text}
                                className={`${st.ruleBtn} ${rule?.isActive ? "" : st.ruleOff}`}
                                title={`${t.name}, ${d.title}`}
                              >
                                <RuleForm
                                  ayId={ayId}
                                  designationId={d.id}
                                  leaveTypeId={t.leaveTypeId}
                                  rule={rule}
                                  returnTo={returnTo}
                                />
                                {rule?.isActive && canSwitch ? (
                                  <form action={switchStaffLeaveRule} className={r.dangerZone}>
                                    <input type="hidden" name="id" value={rule.id} />
                                    <input type="hidden" name="returnTo" value={returnTo} />
                                    <p>
                                      Switched off, a {d.title} can&apos;t ask for {t.name}.
                                    </p>
                                    <div className={sky.dialogActions}>
                                      <SkySubmit className={`${sky.button} ${sky.danger}`} pendingLabel="Saving…">
                                        Switch off
                                      </SkySubmit>
                                    </div>
                                  </form>
                                ) : null}
                              </SkyDialogButton>
                            ) : (
                              <strong>{text}</strong>
                            )}
                            {rule?.isActive ? <small>{ruleNotes(rule)}</small> : null}
                          </td>
                        );
                      })}
                    </tr>
                  ))}
                </tbody>
              </table>
            </section>
          )}
        </>
      ) : null}

      {tab === "balances" ? (
        <>
          <LeaveFilter
            key={`${ayId}|${q}`}
            action={PATH}
            hidden={{ tab: "balances" }}
            q={q}
            searchPlaceholder="Name, code or designation"
            searchLabel="Search staff"
            selects={yearSelect}
            clearHref={q ? href({}) : null}
          />
          {shown.length === 0 ? (
            <SkyEmpty icon={<Users size={22} />} title={q ? "Nobody matches" : "No active staff"} />
          ) : (
            <section className={`${sky.card} ${sky.rise}`}>
              <ul className={r.list}>
                {shown.map((x) => {
                  const lines = liveTypes.flatMap((t) => {
                    const b = balanceOf.get(`${x.staffId}:${t.leaveTypeId}`);
                    const rule = ruleOf.get(`${x.designationId}:${t.leaveTypeId}`);
                    if (!b && !rule?.isActive) return [];
                    const allowed = b ? Number(b.allowedDays) : (rule?.allowedDays ?? 0);
                    const taken = b ? Number(b.availedDays) : 0;
                    return [
                      {
                        id: t.leaveTypeId,
                        name: t.name,
                        allowed,
                        taken,
                        left: Number((allowed - taken).toFixed(2)),
                        noLimit: Boolean(rule?.isActive && isNoLimitRule(rule, b ? { allowedDays: allowed } : null)),
                      },
                    ];
                  });
                  const changeable = lines.filter((l) => !l.noLimit);
                  const own = x.userId != null && x.userId === session.userId;
                  return (
                    <li key={x.staffId} className={r.row}>
                      <div className={r.who}>
                        {x.photoUrl ? (
                          // eslint-disable-next-line @next/next/no-img-element
                          <img src={x.photoUrl} alt="" className={a.photo} />
                        ) : (
                          <Avatar name={x.name} seed={x.staffId} size="lg" />
                        )}
                        <div className={st.cellText}>
                          {canProfile ? (
                            <Link
                              href={`/staff/directory/${x.staffId}?tab=leave`}
                              className={`${r.name} ${a.nameLink}`}
                            >
                              {x.name}
                            </Link>
                          ) : (
                            <span className={r.name}>{x.name}</span>
                          )}
                          <span className={r.sub}>
                            {x.designationTitle} · {x.employeeCode}
                          </span>
                        </div>
                      </div>
                      <div className={`${r.mid} ${a.mid}`}>
                        {lines.length === 0 ? <span>No leave rules for this designation</span> : null}
                        {lines.map((l) =>
                          l.noLimit ? (
                            l.taken > 0 ? (
                              <span key={l.id}>
                                {l.name} <strong>{l.taken}</strong> taken
                              </span>
                            ) : null
                          ) : l.allowed === 0 && l.taken === 0 ? null : (
                            <span key={l.id}>
                              {l.name} <strong className={l.left <= 0 ? st.short : undefined}>{l.left}</strong> of{" "}
                              {l.allowed} left
                            </span>
                          ),
                        )}
                      </div>
                      <div className={r.actions}>
                        {canManageDays && !over && changeable.length > 0 && (!own || session.isSuper) ? (
                          <SkyDialogButton
                            label="Change days"
                            className={ghostSmall}
                            title={`${x.name}: days for ${ay?.label ?? "the year"}`}
                          >
                            <KeepForm
                              action={changeStaffLeaveDays}
                              submitLabel="Save"
                              pendingLabel="Saving…"
                              className={r.dialogForm}
                            >
                              <input type="hidden" name="staffId" value={x.staffId} />
                              <input type="hidden" name="ayId" value={ayId} />
                              <input type="hidden" name="returnTo" value={returnTo} />
                              <div className={a.grid2}>
                                {changeable.map((l) => (
                                  <label key={l.id}>
                                    <span className={sky.label}>
                                      {l.name}
                                      {l.taken > 0 ? ` (${l.taken} taken)` : ""}
                                    </span>
                                    <input type="hidden" name={`was_${l.id}`} value={l.allowed} />
                                    <input
                                      name={`days_${l.id}`}
                                      type="number"
                                      min={0}
                                      max={365}
                                      step="0.5"
                                      required
                                      defaultValue={l.allowed}
                                      className={sky.input}
                                    />
                                  </label>
                                ))}
                                <label className={a.span3}>
                                  <span className={sky.label}>Reason</span>
                                  <input
                                    name="reason"
                                    required
                                    maxLength={500}
                                    placeholder="e.g. Worked on the holiday of 26/01/2027"
                                    className={sky.input}
                                  />
                                </label>
                              </div>
                            </KeepForm>
                          </SkyDialogButton>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {totalPages > 1 ? (
                <div className={a.pager}>
                  <span>
                    Page {page} of {totalPages} · {found.length} staff
                  </span>
                  <div>
                    {page > 1 ? (
                      <Link href={href({ q, page: page - 1 })} className={ghostSmall}>
                        Previous
                      </Link>
                    ) : null}
                    {page < totalPages ? (
                      <Link href={href({ q, page: page + 1 })} className={ghostSmall}>
                        Next
                      </Link>
                    ) : null}
                  </div>
                </div>
              ) : null}
            </section>
          )}
        </>
      ) : null}

      {tab === "types" ? (
        <>
          {liveTypes.length === 0 ? (
            <SkyEmpty icon={<CalendarRange size={22} />} title="No leave types yet" />
          ) : (
            <section className={`${sky.card} ${sky.rise}`}>
              <ul className={r.list}>{liveTypes.map(typeRow)}</ul>
            </section>
          )}
          {offTypes.length > 0 ? (
            <>
              <h2 className={r.groupLabel}>Switched off ({offTypes.length})</h2>
              <section className={sky.card}>
                <ul className={r.list}>{offTypes.map(typeRow)}</ul>
              </section>
            </>
          ) : null}
        </>
      ) : null}
    </SkyPage>
  );
}

function RuleForm({
  ayId,
  designationId,
  leaveTypeId,
  rule,
  returnTo,
}: {
  ayId: number;
  designationId: number;
  leaveTypeId: number;
  rule: LeaveEntitlementRuleDTO | null;
  returnTo: string;
}) {
  return (
    <KeepForm
      action={saveStaffLeaveRule}
      submitLabel={rule && !rule.isActive ? "Save and switch on" : "Save"}
      pendingLabel="Saving…"
      className={r.dialogForm}
    >
      <input type="hidden" name="ayId" value={ayId} />
      <input type="hidden" name="designationId" value={designationId} />
      <input type="hidden" name="leaveTypeId" value={leaveTypeId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      <div className={a.grid2}>
        <label>
          <span className={sky.label}>Days a year</span>
          <input
            name="allowedDays"
            type="number"
            step="0.5"
            min={0}
            max={365}
            required
            defaultValue={rule?.allowedDays ?? ""}
            className={sky.input}
          />
        </label>
        <label>
          <span className={sky.label}>Most days at a time</span>
          <input
            name="maxConsecutiveDays"
            type="number"
            step="0.5"
            min={1}
            max={365}
            placeholder="No limit"
            defaultValue={rule?.maxConsecutiveDays ?? ""}
            className={sky.input}
          />
        </label>
        <label>
          <span className={sky.label}>Days&apos; notice</span>
          <input
            name="minNoticeDays"
            type="number"
            min={0}
            max={365}
            defaultValue={rule?.minNoticeDays ?? 0}
            className={sky.input}
          />
        </label>
        <label>
          <span className={sky.label}>Most days carried to next year</span>
          <input
            name="carryForwardDays"
            type="number"
            step="0.5"
            min={0}
            max={365}
            defaultValue={rule?.carryForwardDays ?? 0}
            className={sky.input}
          />
        </label>
        <label className={a.check}>
          <input type="checkbox" name="requiresDocument" value="1" defaultChecked={rule?.requiresDocument} />
          Document needed
        </label>
        <label className={a.check}>
          <input type="checkbox" name="halfDayAllowed" value="1" defaultChecked={rule?.halfDayAllowed ?? true} />
          Half days allowed
        </label>
        <label className={a.check}>
          <input type="checkbox" name="allowExceed" value="1" defaultChecked={rule?.allowExceed} />
          Can go over the days
        </label>
        <label className={a.check}>
          <input type="checkbox" name="everyone" value="1" />
          Save for every designation
        </label>
      </div>
    </KeepForm>
  );
}
