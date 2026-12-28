import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { CalendarCheck, Plus } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { LeaveFilter } from "@/components/students/leave-filter";
import st from "@/components/students/students.module.css";
import { db } from "@/db";
import {
  batch,
  department,
  enrollment,
  leaveBalance,
  leaveType,
  programme,
  staff,
  student,
  studentLeaveRequest,
} from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { STUDENT_PAGES } from "@/lib/student-access-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { studentNo } from "@/lib/roll-no";
import { getStudentPrincipalThreshold, listStudentEntitlementsForYear } from "@/lib/student-leave";
import {
  canCancelLeaveRequest,
  canSeeLeaveRequest,
  checkLeaveDecision,
  getLeaveActor,
  studentLeaveApprovedStatus,
} from "@/lib/student-leave-access";

import { applyStudentLeave, cancelStudentLeave, decideStudentLeave } from "../leave-actions";

const PAGE_SIZE = 20;

const TABS = [
  { key: "waiting", label: "Waiting", statuses: ["pending", "coordinator_approved"] },
  { key: "approved", label: "Approved", statuses: ["approved"] },
  { key: "rejected", label: "Rejected", statuses: ["rejected"] },
  { key: "cancelled", label: "Cancelled", statuses: ["cancelled"] },
  { key: "all", label: "All", statuses: null },
] as const;

const STATUS: Record<string, { label: string; pill: string }> = {
  pending: { label: "Waiting", pill: sky.pillAmber },
  coordinator_approved: { label: "With the Principal", pill: sky.pillSky },
  approved: { label: "Approved", pill: sky.pillGreen },
  rejected: { label: "Rejected", pill: sky.pillRed },
  cancelled: { label: "Cancelled", pill: sky.pillGrey },
};

const daysText = (n: number) => `${n} ${n === 1 ? "day" : "days"}`;

export default async function StudentLeaveQueuePage({
  searchParams,
}: {
  searchParams: Promise<{
    status?: string;
    programmeId?: string;
    q?: string;
    page?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requirePermission("student.leave.view");
  const sp = await searchParams;

  const canAdd = hasPermission(session, "student.leave.add");
  const canProfile = hasAnyPermission(session, STUDENT_PAGES);
  const actor = await getLeaveActor(session);

  // Unknown values (and the older ?status=pending links) open the waiting list.
  const tab = TABS.find((t) => t.key === sp.status) ?? TABS[0];
  const programmeId = Number(sp.programmeId) > 0 ? Number(sp.programmeId) : 0;
  const q = typeof sp.q === "string" ? sp.q.trim() : "";
  const rawPage = Number(sp.page);

  const [allRequests, allStudents, leaveTypes, programmes, threshold] = await Promise.all([
    db
      .select({
        leaveId: studentLeaveRequest.leaveId,
        enrollmentId: studentLeaveRequest.enrollmentId,
        studentId: student.studentId,
        studentName: student.name,
        photoUrl: student.photoUrl,
        admissionNo: student.admissionNo,
        rollNo: enrollment.rollNo,
        yearNo: enrollment.yearNo,
        ayId: enrollment.ayId,
        programmeId: programme.programmeId,
        programmeName: programme.name,
        coordinatorName: staff.name,
        coordinatorStaffId: batch.coordinatorStaffId,
        deptHeadUserId: department.headUserId,
        leaveTypeId: studentLeaveRequest.leaveTypeId,
        leaveTypeText: studentLeaveRequest.leaveType,
        leaveTypeName: leaveType.name,
        fromDate: studentLeaveRequest.fromDate,
        toDate: studentLeaveRequest.toDate,
        days: studentLeaveRequest.days,
        reason: studentLeaveRequest.reason,
        documentUrl: studentLeaveRequest.documentUrl,
        requiresPrincipal: studentLeaveRequest.requiresPrincipal,
        status: studentLeaveRequest.status,
        decisionNote: studentLeaveRequest.decisionNote,
      })
      .from(studentLeaveRequest)
      .innerJoin(enrollment, eq(studentLeaveRequest.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .leftJoin(department, eq(programme.deptId, department.deptId))
      .leftJoin(staff, eq(batch.coordinatorStaffId, staff.staffId))
      .leftJoin(leaveType, eq(studentLeaveRequest.leaveTypeId, leaveType.leaveTypeId))
      .orderBy(desc(studentLeaveRequest.leaveId)),
    canAdd
      ? db
          .select({
            enrollmentId: enrollment.enrollmentId,
            studentName: student.name,
            studentNo,
            yearNo: enrollment.yearNo,
            programmeName: programme.name,
            coordinatorStaffId: batch.coordinatorStaffId,
            deptHeadUserId: department.headUserId,
          })
          .from(enrollment)
          .innerJoin(student, eq(enrollment.studentId, student.studentId))
          .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
          .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
          .leftJoin(department, eq(programme.deptId, department.deptId))
          .where(eq(enrollment.status, "active"))
          .orderBy(asc(programme.name), asc(enrollment.yearNo), asc(student.name))
      : Promise.resolve([]),
    db
      .select({ id: leaveType.leaveTypeId, name: leaveType.name })
      .from(leaveType)
      .where(and(eq(leaveType.isActive, 1), inArray(leaveType.appliesTo, ["student", "both"])))
      .orderBy(asc(leaveType.name)),
    db
      .select({ id: programme.programmeId, name: programme.name })
      .from(programme)
      .where(eq(programme.isActive, 1))
      .orderBy(asc(programme.name)),
    getStudentPrincipalThreshold(),
  ]);

  // Coordinators see only the batches they coordinate.
  const visible = allRequests.filter((x) => canSeeLeaveRequest(actor, x));
  const students = allStudents.filter((x) => canSeeLeaveRequest(actor, x));
  const needle = q.toLowerCase();
  const matching = visible.filter(
    (x) =>
      (!programmeId || x.programmeId === programmeId) &&
      (!needle ||
        [x.studentName, x.admissionNo, x.rollNo ?? ""].some((v) => v.toLowerCase().includes(needle))),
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

  const href = (over: { status?: string; programmeId?: number; q?: string; page?: number }) => {
    const v = { status: tab.key as string, programmeId, q, page: 1, ...over };
    const p = new URLSearchParams();
    if (v.status !== "waiting") p.set("status", v.status);
    if (v.programmeId) p.set("programmeId", String(v.programmeId));
    if (v.q) p.set("q", v.q);
    if (v.page > 1) p.set("page", String(v.page));
    const s = p.toString();
    return `/students/leave${s ? `?${s}` : ""}`;
  };
  const returnTo = href({ page });

  // Days left, for the requests still to be decided.
  const open = shown.filter((x) => x.status === "pending" || x.status === "coordinator_approved");
  const [balances, rules] = await Promise.all([
    open.length > 0
      ? db
          .select({
            enrollmentId: leaveBalance.enrollmentId,
            leaveTypeId: leaveBalance.leaveTypeId,
            allowedDays: leaveBalance.allowedDays,
            availedDays: leaveBalance.availedDays,
          })
          .from(leaveBalance)
          .where(
            and(
              eq(leaveBalance.personType, "student"),
              inArray(leaveBalance.enrollmentId, [...new Set(open.map((x) => x.enrollmentId))]),
            ),
          )
      : Promise.resolve([]),
    Promise.all([...new Set(open.map((x) => x.ayId))].map((ayId) => listStudentEntitlementsForYear(ayId))).then(
      (x) => x.flat(),
    ),
  ]);
  const daysLeft = (x: (typeof shown)[number]): { left: number; allowed: number } | null => {
    const b = balances.find((y) => y.enrollmentId === x.enrollmentId && y.leaveTypeId === x.leaveTypeId);
    if (b) {
      const allowed = Number(b.allowedDays);
      return { allowed, left: Number((allowed - Number(b.availedDays)).toFixed(2)) };
    }
    const rule = rules.find(
      (y) =>
        y.ayId === x.ayId &&
        y.programmeId === x.programmeId &&
        y.yearNo === x.yearNo &&
        y.leaveTypeId === x.leaveTypeId,
    );
    return rule ? { allowed: rule.allowedDays, left: rule.allowedDays } : null;
  };

  const groups = new Map<string, typeof students>();
  for (const s of students) {
    const key = `${s.programmeName} · Year ${s.yearNo}`;
    groups.set(key, [...(groups.get(key) ?? []), s]);
  }

  const filtered = Boolean(q || programmeId);
  const ghostSmall = `${sky.button} ${sky.ghost} ${sky.small}`;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/students" }}
        badge="Students"
        badgeText={`Over ${daysText(threshold)}: the Principal approves`}
        title="Leave Queue"
        actions={
          canAdd && students.length > 0 ? (
            <SkyDialogButton
              label="Add leave"
              icon={<Plus size={16} aria-hidden />}
              className={`${sky.button} ${sky.primary}`}
              title="Add leave"
            >
              <form action={applyStudentLeave} className={r.dialogForm}>
                <input type="hidden" name="returnTo" value={returnTo} />
                <div className={a.grid2}>
                  <label className={a.span3}>
                    <span className={sky.label}>Student</span>
                    <select name="enrollmentId" required defaultValue="" className={sky.select}>
                      <option value="">Choose…</option>
                      {[...groups].map(([label, list]) => (
                        <optgroup key={label} label={label}>
                          {list.map((s) => (
                            <option key={s.enrollmentId} value={s.enrollmentId}>
                              {s.studentName} ({s.studentNo})
                            </option>
                          ))}
                        </optgroup>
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
                  <label className={a.span3}>
                    <span className={sky.label}>Reason</span>
                    <input name="reason" maxLength={255} className={sky.input} />
                  </label>
                  <label className={a.span3}>
                    <span className={sky.label}>Document (PDF or image, optional)</span>
                    <input
                      name="docFile"
                      type="file"
                      accept=".pdf,image/png,image/jpeg,image/webp"
                      className={a.fileInput}
                    />
                  </label>
                </div>
                <div className={sky.dialogActions}>
                  <SkyCancel />
                  <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Adding…">
                    Add
                  </SkySubmit>
                </div>
              </form>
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
          key={`${q}|${programmeId}`}
          action="/students/leave"
          hidden={tab.key === "waiting" ? {} : { status: tab.key }}
          q={q}
          selects={
            programmes.length > 1
              ? [
                  {
                    name: "programmeId",
                    label: "Programme",
                    value: programmeId ? String(programmeId) : "",
                    options: [
                      { value: "", label: "All programmes" },
                      ...programmes.map((p) => ({ value: String(p.id), label: p.name })),
                    ],
                  },
                ]
              : []
          }
          clearHref={filtered ? href({ q: "", programmeId: 0 }) : null}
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
              const isOpen = x.status === "pending" || x.status === "coordinator_approved";
              const canDecide = isOpen && checkLeaveDecision(actor, x, x.status).ok;
              const canCancel =
                (isOpen || x.status === "approved") && canCancelLeaveRequest(actor, x, false);
              const goesToPrincipal =
                studentLeaveApprovedStatus(actor, {
                  status: x.status,
                  requiresPrincipal: x.requiresPrincipal === 1,
                }) === "coordinator_approved";
              const days = Number(x.days);
              const bal = isOpen ? daysLeft(x) : null;
              return (
                <li key={x.leaveId} className={`${r.row} ${st.leaveRow} ${x.status === "cancelled" ? r.off : ""}`}>
                  <div className={r.who}>
                    {x.photoUrl ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={x.photoUrl} alt="" className={a.photo} />
                    ) : (
                      <Avatar name={x.studentName} seed={x.studentId} size="lg" />
                    )}
                    <div className={st.cellText}>
                      {canProfile ? (
                        <Link
                          href={`/students/directory/${x.studentId}?tab=leave`}
                          className={`${r.name} ${a.nameLink}`}
                        >
                          {x.studentName}
                        </Link>
                      ) : (
                        <span className={r.name}>{x.studentName}</span>
                      )}
                      <span className={r.sub}>
                        {x.programmeName} · Year {x.yearNo} · {x.rollNo ? `Roll ${x.rollNo}` : x.admissionNo}
                      </span>
                    </div>
                  </div>
                  <div className={`${r.mid} ${a.mid}`}>
                    <span className={`${sky.pill} ${status.pill}`}>{status.label}</span>
                    <strong>
                      {x.leaveTypeName ?? x.leaveTypeText ?? "Leave"} · {daysText(days)}
                    </strong>
                    <span>
                      {x.fromDate === x.toDate
                        ? formatIndiaDate(x.fromDate)
                        : `${formatIndiaDate(x.fromDate)} to ${formatIndiaDate(x.toDate)}`}
                    </span>
                    {bal ? (
                      <span className={bal.left < days ? st.short : undefined}>
                        {bal.left} of {bal.allowed} days left
                      </span>
                    ) : null}
                    {x.reason ? <span>{x.reason}</span> : null}
                    {x.documentUrl ? (
                      <a href={x.documentUrl} target="_blank" rel="noreferrer" className={st.link}>
                        Document
                      </a>
                    ) : null}
                    {x.decisionNote && !isOpen && x.decisionNote !== "Cancelled" ? (
                      <span>Note: {x.decisionNote}</span>
                    ) : null}
                    {x.status === "pending" && !canDecide ? (
                      <span>With {x.coordinatorName ?? "the Principal"}</span>
                    ) : null}
                  </div>
                  <div className={`${r.actions} ${st.rowActions}`}>
                    {canDecide ? (
                      <>
                        <form action={decideStudentLeave}>
                          <input type="hidden" name="id" value={x.leaveId} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          <input type="hidden" name="decision" value="approved" />
                          <SkySubmit
                            className={`${sky.button} ${sky.primary} ${sky.small}`}
                            pendingLabel="Saving…"
                          >
                            {goesToPrincipal ? "Send to Principal" : "Approve"}
                          </SkySubmit>
                        </form>
                        <SkyDialogButton
                          label="Reject"
                          className={ghostSmall}
                          title={`Reject ${x.studentName}'s leave`}
                        >
                          <form action={decideStudentLeave} className={r.dialogForm}>
                            <input type="hidden" name="id" value={x.leaveId} />
                            <input type="hidden" name="returnTo" value={returnTo} />
                            <input type="hidden" name="decision" value="rejected" />
                            <label>
                              <span className={sky.label}>Reason (the student sees it)</span>
                              <input name="decisionNote" maxLength={255} className={sky.input} />
                            </label>
                            <div className={sky.dialogActions}>
                              <SkyCancel />
                              <SkySubmit
                                className={`${sky.button} ${sky.dangerSolid}`}
                                pendingLabel="Rejecting…"
                              >
                                Reject
                              </SkySubmit>
                            </div>
                          </form>
                        </SkyDialogButton>
                      </>
                    ) : null}
                    {canCancel ? (
                      <SkyDialogButton
                        label="Cancel leave"
                        className={ghostSmall}
                        title={`Cancel ${x.studentName}'s leave?`}
                      >
                        <form action={cancelStudentLeave} className={r.dialogForm}>
                          <input type="hidden" name="id" value={x.leaveId} />
                          <input type="hidden" name="returnTo" value={returnTo} />
                          {x.status === "approved" ? <p>{daysText(days)} go back to the balance.</p> : null}
                          <label className={r.field}>
                            <span className={sky.label}>Note (optional)</span>
                            <input name="decisionNote" maxLength={255} className={sky.input} />
                          </label>
                          <div className={sky.dialogActions}>
                            <SkyCancel label="Keep it" />
                            <SkySubmit
                              className={`${sky.button} ${sky.dangerSolid}`}
                              pendingLabel="Cancelling…"
                            >
                              Cancel leave
                            </SkySubmit>
                          </div>
                        </form>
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
