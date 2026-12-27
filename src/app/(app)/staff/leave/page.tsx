import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { CalendarCheck, FileText, Plus } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { Fact } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import s from "@/components/staff/staff.module.css";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import {
  department,
  designation,
  leaveBalance,
  leaveEntitlement,
  leaveType,
  staff,
  staffLeave,
} from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import {
  deptInScope,
  getDepartmentScope,
  LEAVE_ADD_ANY,
  LEAVE_ADD_DEPARTMENT,
  LEAVE_APPROVE_DEPARTMENT,
  leaveDecisionError,
  STAFF_LEAVE_DESK,
  staffLeaveApprovedStatus,
} from "@/lib/department-scope";
import { formatIndiaDate, isNoLimitRule, ownLeaveCancelError, todayKolkataIso } from "@/lib/leave-rules";
import { listPrincipalUserIds, loadLeaveImpact } from "@/lib/staff-leave";

import { applyStaffLeave, cancelStaffLeave, decideStaffLeave } from "../leave-actions";

const PAGE_SIZE = 20;

const TABS = [
  { key: "waiting", label: "Waiting", statuses: ["pending", "hod_approved"] },
  { key: "approved", label: "Approved", statuses: ["approved"] },
  { key: "rejected", label: "Rejected", statuses: ["rejected"] },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled"] },
  { key: "all", label: "All", statuses: null },
] as const;

const STATUS: Record<string, { label: string; pill: string }> = {
  pending: { label: "Waiting", pill: sky.pillAmber },
  hod_approved: { label: "With the Principal", pill: sky.pillSky },
  approved: { label: "Approved", pill: sky.pillGreen },
  rejected: { label: "Rejected", pill: sky.pillRed },
  cancelled: { label: "Cancelled", pill: sky.pillGrey },
};

const daysText = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const datesText = (x: { fromDate: string; toDate: string }) =>
  x.fromDate === x.toDate ? formatIndiaDate(x.fromDate) : `${formatIndiaDate(x.fromDate)} to ${formatIndiaDate(x.toDate)}`;

export default async function StaffLeavePage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    typeId?: string;
    q?: string;
    page?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requireAnyPermission(["staff.leave.view", ...STAFF_LEAVE_DESK]);
  // Reasons and documents are private: others see their own leave only.
  if (!hasAnyPermission(session, STAFF_LEAVE_DESK)) {
    redirect(hasPermission(session, "staff.self.view") ? "/staff/my-leave" : "/403");
  }
  const sp = await searchParams;
  const today = todayKolkataIso();

  const canPrincipal = hasPermission(session, "staff.leave.approve_principal");
  const canProfile = hasPermission(session, "staff.profile.view");
  const [approveScope, fileScope, principals] = await Promise.all([
    getDepartmentScope(session, { any: "staff.leave.approve", own: LEAVE_APPROVE_DEPARTMENT }),
    getDepartmentScope(session, { any: LEAVE_ADD_ANY, own: LEAVE_ADD_DEPARTMENT }),
    listPrincipalUserIds(),
  ]);
  const seesAll = canPrincipal || hasPermission(session, "staff.leave.balance.manage");
  const canSee = (x: { deptId: number; staffUserId: number | null }) =>
    seesAll ||
    x.staffUserId === session.userId ||
    deptInScope(approveScope, x.deptId) ||
    deptInScope(fileScope, x.deptId);

  // Unknown values (and the older ?status=pending links) open the waiting list.
  const tab = TABS.find((t) => t.key === sp.status) ?? TABS[0];
  const typeId = Number(sp.typeId) > 0 ? Number(sp.typeId) : 0;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const rawPage = Number(sp.page);

  const [allLeaves, activeStaff, leaveTypes] = await Promise.all([
    db
      .select({
        leaveId: staffLeave.leaveId,
        staffId: staffLeave.staffId,
        staffName: staff.name,
        photoUrl: staff.photoUrl,
        employeeCode: staff.employeeCode,
        designationId: staff.designationId,
        designationTitle: designation.title,
        deptId: staff.deptId,
        deptHeadUserId: department.headUserId,
        staffUserId: staff.userId,
        ayId: staffLeave.ayId,
        leaveTypeId: staffLeave.leaveTypeId,
        typeName: leaveType.name,
        fromDate: staffLeave.fromDate,
        toDate: staffLeave.toDate,
        days: staffLeave.days,
        halfDay: staffLeave.halfDay,
        halfDaySlot: staffLeave.halfDaySlot,
        reason: staffLeave.reason,
        documentUrl: staffLeave.documentUrl,
        status: staffLeave.status,
        requiresPrincipal: staffLeave.requiresPrincipal,
        decisionNote: staffLeave.decisionNote,
      })
      .from(staffLeave)
      .innerJoin(staff, eq(staffLeave.staffId, staff.staffId))
      .innerJoin(designation, eq(staff.designationId, designation.designationId))
      .innerJoin(department, eq(staff.deptId, department.deptId))
      .innerJoin(leaveType, eq(staffLeave.leaveTypeId, leaveType.leaveTypeId))
      .orderBy(desc(staffLeave.leaveId)),
    db
      .select({
        staffId: staff.staffId,
        name: staff.name,
        employeeCode: staff.employeeCode,
        deptId: staff.deptId,
      })
      .from(staff)
      .where(eq(staff.status, "active"))
      .orderBy(asc(staff.name)),
    db
      .select({ id: leaveType.leaveTypeId, name: leaveType.name })
      .from(leaveType)
      .where(and(eq(leaveType.isActive, 1), inArray(leaveType.appliesTo, ["staff", "both"])))
      .orderBy(asc(leaveType.name)),
  ]);

  const visible = allLeaves.filter(canSee);
  const fileFor = activeStaff.filter((x) => deptInScope(fileScope, x.deptId));
  const needle = q.toLowerCase();
  const matching = visible.filter(
    (x) =>
      (!typeId || x.leaveTypeId === typeId) &&
      (!needle || [x.staffName, x.employeeCode].some((v) => v.toLowerCase().includes(needle))),
  );
  const inTab = (t: (typeof TABS)[number]) =>
    matching.filter((x) => t.statuses === null || (t.statuses as readonly string[]).includes(x.status));
  const rows = inTab(tab);
  // Waiting: the leave that starts first is on top. The others: newest first.
  if (tab.key === "waiting") {
    rows.sort((x, y) => x.fromDate.localeCompare(y.fromDate) || x.leaveId - y.leaveId);
  }

  const totalPages = Math.max(1, Math.ceil(rows.length / PAGE_SIZE));
  const page = Math.min(Number.isInteger(rawPage) && rawPage > 1 ? rawPage : 1, totalPages);
  const shown = rows.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);

  const href = (over: { status?: string; typeId?: number; q?: string; page?: number }) => {
    const v = { status: tab.key as string, typeId, q, page: 1, ...over };
    const p = new URLSearchParams();
    if (v.status !== "waiting") p.set("status", v.status);
    if (v.typeId) p.set("typeId", String(v.typeId));
    if (v.q) p.set("q", v.q);
    if (v.page > 1) p.set("page", String(v.page));
    const query = p.toString();
    return `/staff/leave${query ? `?${query}` : ""}`;
  };
  const returnTo = href({ page });

  // For the requests still to be decided: days left, and what the leave leaves uncovered.
  const open = shown.filter((x) => x.status === "pending" || x.status === "hod_approved");
  const [balances, rules, impacts] = await Promise.all([
    open.length > 0
      ? db
          .select()
          .from(leaveBalance)
          .where(
            and(
              eq(leaveBalance.personType, "staff"),
              inArray(leaveBalance.staffId, [...new Set(open.map((x) => x.staffId))]),
            ),
          )
      : Promise.resolve([]),
    open.length > 0
      ? db
          .select()
          .from(leaveEntitlement)
          .where(
            and(
              eq(leaveEntitlement.isActive, 1),
              inArray(leaveEntitlement.designationId, [...new Set(open.map((x) => x.designationId))]),
            ),
          )
      : Promise.resolve([]),
    loadLeaveImpact(open.map((x) => ({ ...x, halfDay: x.halfDay === 1 }))),
  ]);
  const daysLeft = (x: (typeof shown)[number]) => {
    const rule = rules.find(
      (y) => y.ayId === x.ayId && y.designationId === x.designationId && y.leaveTypeId === x.leaveTypeId,
    );
    const b = balances.find((y) => y.staffId === x.staffId && y.ayId === x.ayId && y.leaveTypeId === x.leaveTypeId);
    if (!rule && !b) return null;
    const allowed = Number(b?.allowedDays ?? rule?.allowedDays ?? 0);
    const taken = Number(b?.availedDays ?? 0);
    const noLimit = rule
      ? isNoLimitRule(
          { allowedDays: Number(rule.allowedDays), allowExceed: rule.allowExceed === 1 },
          b ? { allowedDays: Number(b.allowedDays) } : null,
        )
      : false;
    const left = Number((allowed - taken).toFixed(2));
    return { noLimit, short: !noLimit && left < Number(x.days), text: noLimit ? "No limit" : `${left} of ${daysText(allowed)}` };
  };

  const filtered = Boolean(q || typeId);
  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/staff" }}
        badge="Staff"
        title="Leave Queue"
        actions={
          fileFor.length > 0 && leaveTypes.length > 0 ? (
            <SkyDialogButton
              label="Add leave"
              icon={<Plus size={16} aria-hidden />}
              className={`${sky.button} ${sky.primary}`}
              title="Add leave"
            >
              <KeepForm action={applyStaffLeave} submitLabel="Add" pendingLabel="Adding…" className={r.dialogForm}>
                <input type="hidden" name="returnTo" value={returnTo} />
                <div className={a.grid2}>
                  <label className={a.span3}>
                    <span className={sky.label}>Staff member</span>
                    <select name="staffId" required defaultValue="" className={sky.select}>
                      <option value="">Choose…</option>
                      {fileFor.map((x) => (
                        <option key={x.staffId} value={x.staffId}>
                          {x.name} ({x.employeeCode})
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className={a.span3}>
                    <span className={sky.label}>Leave type</span>
                    <select name="leaveTypeId" required defaultValue="" className={sky.select}>
                      <option value="">Choose…</option>
                      {leaveTypes.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label>
                    <span className={sky.label}>From</span>
                    <input name="fromDate" type="date" required className={sky.input} />
                  </label>
                  <label>
                    <span className={sky.label}>To</span>
                    <input name="toDate" type="date" required className={sky.input} />
                  </label>
                  <label className={a.check}>
                    <input type="checkbox" name="halfDay" value="1" />
                    Half day
                  </label>
                  <select name="halfDaySlot" aria-label="Which half" className={sky.select}>
                    <option value="first_half">First half</option>
                    <option value="second_half">Second half</option>
                  </select>
                  <label className={a.span3}>
                    <span className={sky.label}>Reason</span>
                    <input name="reason" required maxLength={255} className={sky.input} />
                  </label>
                  <label className={a.span3}>
                    <span className={sky.label}>Document (PDF or image, optional)</span>
                    <input
                      name="documentFile"
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/webp"
                      className={a.fileInput}
                    />
                  </label>
                </div>
              </KeepForm>
            </SkyDialogButton>
          ) : null
        }
        tabs={TABS.map((t) => ({
          label: t.label,
          value: inTab(t).length,
          href: href({ status: t.key }),
          active: t.key === tab.key,
        }))}
        tabsLabel="Leave status"
      />

      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      {visible.length > 0 ? (
        <LeaveFilter
          key={`${q}|${typeId}`}
          action="/staff/leave"
          hidden={tab.key === "waiting" ? {} : { status: tab.key }}
          q={q}
          searchPlaceholder="Name or employee code"
          searchLabel="Search staff"
          selects={[
            {
              name: "typeId",
              label: "Leave type",
              value: typeId ? String(typeId) : "",
              options: [
                { value: "", label: "All leave types" },
                ...leaveTypes.map((t) => ({ value: String(t.id), label: t.name })),
              ],
            },
          ]}
          clearHref={filtered ? href({ q: "", typeId: 0 }) : null}
        />
      ) : null}

      {shown.length === 0 ? (
        <SkyEmpty
          icon={<CalendarCheck size={22} />}
          title={
            filtered
              ? "No leave matches"
              : tab.key === "waiting"
                ? "No leave waiting"
                : tab.key === "all"
                  ? "No leave requests yet"
                  : `No ${tab.label.toLowerCase()} leave`
          }
        />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <ul className={r.list}>
            {shown.map((x) => {
              const status = STATUS[x.status] ?? { label: x.status, pill: sky.pillGrey };
              const isOpen = x.status === "pending" || x.status === "hod_approved";
              const own = x.staffUserId === session.userId;
              const isPrincipal = x.staffUserId != null && principals.has(x.staffUserId);
              // The same rules the server applies.
              const canDecide =
                isOpen &&
                (session.isSuper || !isPrincipal) &&
                leaveDecisionError({
                  status: x.status,
                  isOwnLeave: own,
                  isSuper: session.isSuper,
                  firstStageInScope: deptInScope(approveScope, x.deptId),
                  scopeAll: approveScope.all,
                  canPrincipal,
                  deptHeadUserId: x.deptHeadUserId,
                  actorUserId: session.userId,
                }) === null;
              // Whoever can decide a waiting request rejects it instead.
              const canCancel =
                !canDecide &&
                (own && !session.isSuper
                  ? ownLeaveCancelError({ status: x.status, fromDate: x.fromDate, today }) === null
                  : (isOpen || x.status === "approved") && (canPrincipal || deptInScope(approveScope, x.deptId)));
              const goesToPrincipal =
                staffLeaveApprovedStatus({
                  status: x.status,
                  requiresPrincipal: x.requiresPrincipal === 1,
                  actorIsFinal: canPrincipal,
                }) === "hod_approved";
              const days = Number(x.days);
              const bal = isOpen ? daysLeft(x) : null;
              const impact = impacts.get(x.leaveId);
              const cover = impact
                ? [
                    impact.classes > 0 ? plural(impact.classes, "class", "classes") : null,
                    impact.examDuties.length > 0 ? plural(impact.examDuties.length, "exam duty", "exam duties") : null,
                    impact.clinical.length > 0 ? "clinical duty" : null,
                  ].filter(Boolean)
                : [];
              const half = x.halfDay === 1 ? (x.halfDaySlot === "second_half" ? "second half" : "first half") : null;
              return (
                <li key={x.leaveId} className={`${r.row} ${st.leaveRow} ${x.status === "cancelled" ? r.off : ""}`}>
                  <div className={r.who}>
                    {x.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={x.photoUrl} alt="" className={a.photo} />
                    ) : (
                      <Avatar name={x.staffName} seed={x.staffId} size="lg" />
                    )}
                    <div className={st.cellText}>
                      {canProfile ? (
                        <Link
                          href={`/staff/directory/${x.staffId}?tab=leave`}
                          className={`${r.name} ${a.nameLink}`}
                        >
                          {x.staffName}
                        </Link>
                      ) : (
                        <span className={r.name}>{x.staffName}</span>
                      )}
                      <span className={r.sub}>
                        {x.designationTitle} · {x.employeeCode}
                      </span>
                    </div>
                  </div>
                  <div className={`${r.mid} ${a.mid}`}>
                    <span className={`${sky.pill} ${status.pill}`}>{status.label}</span>
                    <strong>
                      {x.typeName} · {daysText(days)}
                    </strong>
                    <span>
                      {datesText(x)}
                      {half ? `, ${half}` : ""}
                    </span>
                    {bal?.short ? <span className={st.short}>Not enough days left</span> : null}
                    {cover.length > 0 ? <span>To cover: {cover.join(", ")}</span> : null}
                    {isOpen && !canDecide && x.reason ? <span>{x.reason}</span> : null}
                    {!isOpen && x.documentUrl ? (
                      <a href={x.documentUrl} target="_blank" rel="noreferrer" className={st.link}>
                        Document
                      </a>
                    ) : null}
                    {!isOpen && x.decisionNote && x.decisionNote !== "Cancelled" ? (
                      <span>Note: {x.decisionNote}</span>
                    ) : null}
                    {isOpen && !canDecide ? (
                      <span>{isPrincipal ? "The admin login decides" : "With the Principal"}</span>
                    ) : null}
                  </div>
                  <div className={`${r.actions} ${st.rowActions}`}>
                    {canDecide ? (
                      <>
                        <SkyDialogButton
                          label="Check"
                          className={`${sky.button} ${sky.primary} ${sky.small}`}
                          title={`${x.staffName}: ${x.typeName}`}
                          dialogClassName={a.wide}
                        >
                          <KeepForm
                            action={decideStaffLeave}
                            submitLabel={goesToPrincipal ? "Send to Principal" : "Approve"}
                            pendingLabel="Saving…"
                            className={r.dialogForm}
                          >
                            <input type="hidden" name="id" value={x.leaveId} />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <input type="hidden" name="decision" value="approved" />
                            <dl className={a.facts}>
                              <Fact label="Dates" value={`${datesText(x)}${half ? `, ${half}` : ""}`} />
                              <Fact label="Days" value={String(days)} />
                              <Fact label="Days left" value={bal?.text ?? "Not set"} />
                              <Fact label="Classes to cover" value={impact?.classes ? String(impact.classes) : "None"} />
                              <Fact
                                label="Exam duty"
                                value={impact?.examDuties.length ? impact.examDuties.map(formatIndiaDate).join(", ") : "None"}
                              />
                              <Fact
                                label="Clinical duty"
                                value={impact?.clinical.length ? impact.clinical.map((c) => c.label).join("; ") : "None"}
                              />
                              <Fact label="Also away" value={impact?.alsoAway.length ? impact.alsoAway.join(", ") : "Nobody"} />
                              <Fact label="Reason" value={x.reason} wide />
                            </dl>
                            {x.documentUrl ? (
                              <a href={x.documentUrl} target="_blank" rel="noreferrer" className={`${ghostSmall} ${s.scanLink}`}>
                                <FileText size={15} aria-hidden /> Open document
                              </a>
                            ) : null}
                            <label className={`${r.field} ${s.note}`}>
                              <span className={sky.label}>
                                {isPrincipal ? "What the Chairman decided" : "Note (optional)"}
                              </span>
                              <input name="decisionNote" required={isPrincipal} maxLength={500} className={sky.input} />
                            </label>
                          </KeepForm>
                        </SkyDialogButton>
                        <SkyDialogButton
                          label="Reject"
                          className={ghostSmall}
                          title={`Reject ${x.staffName}'s leave`}
                        >
                          <KeepForm
                            action={decideStaffLeave}
                            submitLabel="Reject"
                            pendingLabel="Rejecting…"
                            danger
                            className={r.dialogForm}
                          >
                            <input type="hidden" name="id" value={x.leaveId} />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <input type="hidden" name="decision" value="rejected" />
                            <label className={r.field}>
                              <span className={sky.label}>
                                {isPrincipal ? "What the Chairman decided" : "Reason (the staff member sees it)"}
                              </span>
                              <input name="decisionNote" required maxLength={500} className={sky.input} />
                            </label>
                          </KeepForm>
                        </SkyDialogButton>
                      </>
                    ) : null}
                    {canCancel ? (
                      <SkyDialogButton
                        label="Cancel leave"
                        className={ghostSmall}
                        title={`Cancel ${x.staffName}'s leave?`}
                      >
                        <KeepForm
                          action={cancelStaffLeave}
                          submitLabel="Cancel leave"
                          pendingLabel="Cancelling…"
                          cancelLabel="Keep it"
                          danger
                          className={r.dialogForm}
                        >
                          <input type="hidden" name="id" value={x.leaveId} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          {x.status === "approved" ? <p>{daysText(days)} go back to the balance.</p> : null}
                          <label className={r.field}>
                            <span className={sky.label}>Reason</span>
                            <input
                              name="decisionNote"
                              required={!own || session.isSuper}
                              maxLength={500}
                              className={sky.input}
                            />
                          </label>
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
                Page {page} of {totalPages} · {rows.length} requests
              </span>
              <div>
                {page > 1 ? (
                  <Link href={href({ page: page - 1 })} className={ghostSmall}>
                    Previous
                  </Link>
                ) : null}
                {page < totalPages ? (
                  <Link href={href({ page: page + 1 })} className={ghostSmall}>
                    Next
                  </Link>
                ) : null}
              </div>
            </div>
          ) : null}
        </section>
      )}
    </SkyPage>
  );
}
