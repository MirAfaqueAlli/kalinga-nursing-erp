import Link from "next/link";
import { notFound } from "next/navigation";

import { SelectAll } from "@/components/admissions/select-all";
import {
  HoursBar,
  PhaseBadge,
  dangerBtn,
  inputCls,
  labelCls,
  primaryBtn,
  secondaryBtn,
} from "@/components/clinical/training-ui";
import { ShiftHoursFields } from "@/components/clinical/shift-hours-fields";
import { SupervisorOptions } from "@/components/clinical/supervisor-fields";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  getAreaSeatsLeft,
  getRotation,
  getRotationRoster,
  getShiftOptions,
  getStaffIdForUser,
  listRotationCandidates,
  listSupervisorOptions,
  type RosterRowDTO,
} from "@/lib/clinical";
import { getClearanceMode } from "@/lib/clinical-health";
import { clinicalEmailsOn } from "@/lib/clinical-notify";
import {
  canActOnRotation,
  canPlanForBatch,
  defaultRotationHours,
  POSTING_DEPARTMENT,
  POSTING_MANAGE,
} from "@/lib/clinical-training-rules";
import {
  ASSESSMENT_DEPARTMENT,
  batchDeptId,
  CLINICAL_ATTENDANCE_DEPARTMENT,
  deptInScope,
  getDepartmentScope,
} from "@/lib/department-scope";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { listApprovedLeave } from "@/lib/staff-leave";
import { listClinicalTeachers } from "@/lib/subjects";

import {
  addStudentsAction,
  cancelRotationAction,
  completePostingAction,
  completeReadyPostingsAction,
  reopenPostingAction,
  rescheduleRotationAction,
  updateRotationAction,
  withdrawPostingAction,
} from "../../training-actions";

export const dynamic = "force-dynamic";

export default async function RotationDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requirePermission("clinical.posting.view");
  const { id } = await params;
  const sp = await searchParams;
  const rotationId = Number(id);
  if (!Number.isInteger(rotationId) || rotationId <= 0) notFound();
  const rotation = await getRotation(rotationId);
  if (!rotation) notFound();

  // Every rotation with `.manage`; a department head's with `.department`.
  const [manageScope, markScope, assessScope, rotationDeptId] = await Promise.all([
    getDepartmentScope(session, { any: POSTING_MANAGE, own: POSTING_DEPARTMENT }),
    getDepartmentScope(session, { any: "clinical.attendance.manage", own: CLINICAL_ATTENDANCE_DEPARTMENT }),
    getDepartmentScope(session, { any: "clinical.assessment.manage", own: ASSESSMENT_DEPARTMENT }),
    batchDeptId(rotation.batchId),
  ]);
  const canManage = deptInScope(manageScope, rotationDeptId);
  const staffId = await getStaffIdForUser(session.userId);
  // Planning (students, dates, details) is open to the batch's coordinator too.
  const canPlan = canPlanForBatch({
    hasAny: canManage,
    hasOwn: hasPermission(session, "clinical.posting.coordinate"),
    staffId,
    coordinatorStaffId: rotation.coordinatorStaffId,
  });
  const canMark = canActOnRotation({
    hasAny: deptInScope(markScope, rotationDeptId),
    hasOwn: hasPermission(session, "clinical.attendance.mark"),
    staffId,
    supervisorStaffId: rotation.supervisorStaffId,
  });
  const isActive = rotation.status === "active";
  const canAssess = canActOnRotation({
    hasAny: deptInScope(assessScope, rotationDeptId),
    hasOwn: hasPermission(session, "clinical.assessment.record"),
    staffId,
    supervisorStaffId: rotation.supervisorStaffId,
  });
  const canComplete = canActOnRotation({
    hasAny: canManage,
    hasOwn: hasPermission(session, "clinical.posting.complete"),
    staffId,
    supervisorStaffId: rotation.supervisorStaffId,
  });

  const [roster, candidates, seatsLeft, supervisors, clinicalTeachers, shifts, clearanceMode, emailsOn] = await Promise.all([
    getRotationRoster(rotationId),
    canPlan && isActive ? listRotationCandidates(rotation) : Promise.resolve([]),
    getAreaSeatsLeft(rotation),
    canPlan && isActive ? listSupervisorOptions() : Promise.resolve([]),
    canPlan && isActive && rotation.ccId ? listClinicalTeachers(rotation.batchId) : Promise.resolve<Record<number, number[]>>({}),
    getShiftOptions(true),
    getClearanceMode(),
    clinicalEmailsOn(),
  ]);
  // The supervisor's approved leave during a rotation that still runs.
  const supervisorAway =
    rotation.supervisorStaffId && (rotation.phase === "ongoing" || rotation.phase === "upcoming")
      ? await listApprovedLeave([rotation.supervisorStaffId], rotation.startDate, rotation.endDate)
      : [];
  const canOverrideHealth = hasPermission(session, "clinical.health.override");
  const canSeeHealth =
    hasPermission(session, "clinical.health.view") || hasPermission(session, "clinical.health.record");
  const healthBlocked = (c: (typeof candidates)[number]) =>
    clearanceMode === "block" && !!c.health && !c.health.cleared && !canOverrideHealth;
  const autoHours = defaultRotationHours(rotation.startDate, rotation.endDate, rotation.hoursPerDay);
  const anyUncleared = candidates.some((c) => c.health && !c.health.cleared && !c.clash);
  const shiftLabel = shifts.find((s) => s.code === rotation.shiftCode)?.label;
  const active = roster.filter((r) => r.status === "active" || r.status === "completed");
  const readyCount = roster.filter((r) => r.completion.ready).length;
  const completedCount = roster.filter((r) => r.status === "completed").length;
  const path = `/clinical/rotations/${rotationId}`;
  const today = todayKolkataIso();
  const markDate = today < rotation.startDate ? rotation.startDate : today > rotation.endDate ? rotation.endDate : today;

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title={`${rotation.areaName} · ${rotation.batchName}`}
        description={`${rotation.hospitalName} · ${formatIndiaDate(rotation.startDate)} – ${formatIndiaDate(rotation.endDate)}`}
        backHref="/clinical/rotations"
        action={
          <div className="flex flex-wrap gap-2">
            {canAssess && rotation.phase !== "upcoming" && rotation.status === "active" ? (
              <Link href={`${path}/evaluations`} className={secondaryBtn}>
                Clinical evaluations
              </Link>
            ) : null}
            {canMark && isActive && rotation.phase !== "upcoming" ? (
              <Link href={`${path}/attendance?date=${markDate}`} className={primaryBtn}>
                Mark duty attendance
              </Link>
            ) : null}
          </div>
        }
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      {supervisorAway.length > 0 ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-800">
          {rotation.supervisorName} is on leave{" "}
          {supervisorAway
            .map((l) =>
              l.fromDate === l.toDate
                ? formatIndiaDate(l.fromDate)
                : `${formatIndiaDate(l.fromDate)} to ${formatIndiaDate(l.toDate)}`,
            )
            .join(", ")}
          . The students need another supervisor for those days.
        </div>
      ) : null}

      <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 text-sm sm:grid-cols-3">
        <Info label="Status">
          <PhaseBadge phase={rotation.phase} />
        </Info>
        <Info label="Class">
          {rotation.batchName}
          {rotation.sectionName ? ` · Section ${rotation.sectionName}` : " · whole batch"}
        </Info>
        <Info label="Course">
          {rotation.courseCode ? `${rotation.courseCode} ${rotation.courseTitle}` : "Not linked to a course"}
        </Info>
        <Info label="Supervisor">{rotation.supervisorName ?? "Not assigned"}</Info>
        <Info label="Shift & hours">
          {shiftLabel ?? "Shift not set"} · {rotation.hoursPerDay} h/day · {rotation.hoursRequired} h required
        </Info>
        <Info label="Ward capacity">
          {active.length} posted · {seatsLeft} of {rotation.areaCapacity} seats free on these dates
        </Info>
        {rotation.remarks ? (
          <div className="sm:col-span-3">
            <Info label="Remarks">{rotation.remarks}</Info>
          </div>
        ) : null}
      </div>

      <section>
        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-slate-900">
            Posted students
            {completedCount ? (
              <span className="ml-2 text-xs font-normal text-slate-500">
                {completedCount} of {active.length} completed
              </span>
            ) : null}
          </h2>
          {canComplete && readyCount > 0 ? (
            <form action={completeReadyPostingsAction}>
              <input type="hidden" name="rotationId" value={rotationId} />
              <button type="submit" className={primaryBtn}>
                Complete {readyCount} ready posting{readyCount === 1 ? "" : "s"}
              </button>
            </form>
          ) : null}
        </div>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[960px] text-sm">
            <thead>
              <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-medium uppercase tracking-wide text-slate-500">
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Duty days</th>
                <th className="px-4 py-3">Hours</th>
                <th className="px-4 py-3">Log book</th>
                <th className="px-4 py-3">Completion</th>
                <th className="px-4 py-3 text-right">{canPlan && isActive ? "Action" : ""}</th>
              </tr>
            </thead>
            <tbody>
              {roster.length === 0 ? (
                <tr>
                  <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                    No students posted yet.
                  </td>
                </tr>
              ) : (
                roster.map((r) => (
                  <tr key={r.postingId} className="border-b border-slate-100 last:border-0">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{r.name}</div>
                      <div className="text-xs text-slate-500">
                        {r.rollNo ? `Roll ${r.rollNo} · ` : ""}
                        {r.admissionNo}
                        {r.status !== "active" && r.status !== "completed" ? ` · ${r.status}` : ""}
                      </div>
                      {r.healthIssues.length ? (
                        <div className="mt-1 text-xs text-rose-700">
                          {canSeeHealth ? `Health clearance: ${r.healthIssues.join("; ")}` : "Health clearance needs attention"}
                          {canSeeHealth ? (
                            <>
                              {" · "}
                              <Link href={`/clinical/health/${r.studentId}`} className="underline">
                                records
                              </Link>
                            </>
                          ) : null}
                        </div>
                      ) : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.daysPresent} present of {r.daysMarked} marked
                    </td>
                    <td className="px-4 py-3">
                      <HoursBar value={r.hoursCompleted} max={r.hoursRequired} />
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {r.verifiedLogs} verified
                      {r.pendingLogs ? ` · ${r.pendingLogs} awaiting` : ""}
                    </td>
                    <td className="px-4 py-3 align-top">
                      <CompletionCell
                        row={r}
                        path={path}
                        canComplete={canComplete}
                        canManage={canManage}
                      />
                    </td>
                    <td className="px-4 py-3 text-right">
                      {canPlan && isActive && r.status === "active" ? (
                        <form action={withdrawPostingAction} className="inline-flex gap-2">
                          <input type="hidden" name="postingId" value={r.postingId} />
                          <input type="hidden" name="returnTo" value={path} />
                          <input
                            name="reason"
                            placeholder="Reason"
                            aria-label={`Reason for withdrawing ${r.name}`}
                            maxLength={200}
                            className="w-32 rounded-lg border border-slate-300 px-2 py-1 text-xs"
                          />
                          <button type="submit" className={dangerBtn}>
                            Withdraw
                          </button>
                        </form>
                      ) : null}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
        {emailsOn && canPlan && roster.some((r) => r.status === "active") ? (
          <p className="mt-2 text-xs text-slate-500">
            When you withdraw a student, the student and the supervisor are emailed, with the reason if you give one.
          </p>
        ) : null}
      </section>

      {canPlan && isActive ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Post more students</h2>
          {candidates.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
              Every active student of this class is already posted.
            </p>
          ) : (
            <form action={addStudentsAction} className="rounded-xl border border-slate-200 bg-white p-4">
              <input type="hidden" name="rotationId" value={rotationId} />
              <div className="mb-2 flex items-center gap-2 text-xs text-slate-600">
                <SelectAll name="enrollmentId" label="Select all students" /> Select all
                <span className="ml-auto">{seatsLeft} seats free</span>
              </div>
              <ul className="grid grid-cols-1 gap-1 sm:grid-cols-2">
                {candidates.map((c) => {
                  const off = !!c.clash || healthBlocked(c);
                  return (
                    <li key={c.enrollmentId}>
                      <label className={`flex items-start gap-2 text-sm ${off ? "text-slate-400" : "text-slate-700"}`}>
                        <input
                          type="checkbox"
                          name="enrollmentId"
                          value={c.enrollmentId}
                          disabled={off}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600"
                        />
                        <span>
                          {c.name}
                          <span className="text-xs text-slate-500">
                            {" "}
                            {c.rollNo ? `· Roll ${c.rollNo}` : ""} · {c.admissionNo}
                          </span>
                          {c.clash ? <span className="block text-xs">{c.clash}</span> : null}
                          {c.health && !c.health.cleared ? (
                            <span className="block text-xs text-rose-700">
                              Not health-cleared{canSeeHealth ? `: ${c.health.issues.join("; ")}` : ""}
                            </span>
                          ) : canSeeHealth && c.health?.warnings.length ? (
                            <span className="block text-xs text-amber-700">{c.health.warnings.join("; ")}</span>
                          ) : null}
                        </span>
                      </label>
                    </li>
                  );
                })}
              </ul>
              {anyUncleared && clearanceMode === "block" ? (
                canOverrideHealth ? (
                  <div className="mt-3 max-w-xl">
                    <label htmlFor="healthOverrideReason" className={labelCls}>
                      Reason for posting students who are not health-cleared (only needed if you tick one)
                    </label>
                    <input
                      id="healthOverrideReason"
                      name="healthOverrideReason"
                      maxLength={255}
                      placeholder="e.g. 3rd Hepatitis B dose due next week; principal approved"
                      className={inputCls}
                    />
                  </div>
                ) : (
                  <p className="mt-3 text-xs text-slate-500">
                    Students who are not health-cleared cannot be posted until their vaccinations or checkups are
                    recorded{canSeeHealth ? " under Health Clearance" : ""}.
                  </p>
                )
              ) : null}
              <button type="submit" className={`${primaryBtn} mt-3`}>
                Post selected
              </button>
              {emailsOn ? (
                <p className="mt-2 text-xs text-slate-500">
                  The students you post and the supervisor are emailed the ward, dates and shift.
                </p>
              ) : null}
            </form>
          )}
        </section>
      ) : null}

      {canPlan && isActive ? (
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <details className="rounded-xl border border-slate-200 bg-white p-4">
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">Edit rotation</summary>
            <form action={updateRotationAction} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input type="hidden" name="rotationId" value={rotationId} />
              <input type="hidden" name="returnTo" value={path} />
              <div className="sm:col-span-2">
                <label htmlFor="supervisorStaffId" className={labelCls}>
                  Supervisor
                </label>
                <select
                  id="supervisorStaffId"
                  name="supervisorStaffId"
                  defaultValue={rotation.supervisorStaffId ?? ""}
                  className={inputCls}
                >
                  <option value="">Not assigned</option>
                  <SupervisorOptions
                    supervisors={supervisors}
                    teachers={rotation.ccId ? (clinicalTeachers[rotation.ccId] ?? []) : []}
                    subject={rotation.courseTitle}
                  />
                </select>
                {emailsOn ? (
                  <p className="mt-1 text-xs text-slate-500">
                    If you change the supervisor, the new one and the previous one are emailed.
                  </p>
                ) : null}
              </div>
              <ShiftHoursFields
                shifts={shifts}
                defaultShift={rotation.shiftCode ?? ""}
                defaultHours={rotation.hoursPerDay}
                hoursLabel="Hours per day"
              />
              <div>
                <label htmlFor="hoursRequired" className={labelCls}>
                  Hours required
                </label>
                <input
                  id="hoursRequired"
                  name="hoursRequired"
                  type="number"
                  min="0"
                  max="5000"
                  defaultValue={rotation.hoursRequired}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="remarks" className={labelCls}>
                  Remarks
                </label>
                <input id="remarks" name="remarks" maxLength={500} defaultValue={rotation.remarks ?? ""} className={inputCls} />
              </div>
              <div className="sm:col-span-2">
                <button type="submit" className={secondaryBtn}>
                  Save changes
                </button>
                {emailsOn ? (
                  <p className="mt-2 text-xs text-slate-500">
                    If you change the shift, hours or supervisor, the students posted are emailed what changed. The
                    supervisor is emailed too.
                  </p>
                ) : null}
                <p className="mt-2 text-xs text-slate-500">
                  To change the ward, cancel this rotation and create a new one.
                </p>
              </div>
            </form>
          </details>

          <details className="rounded-xl border border-slate-200 bg-white p-4">
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">Change dates</summary>
            <form action={rescheduleRotationAction} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input type="hidden" name="rotationId" value={rotationId} />
              <div>
                <label htmlFor="newStartDate" className={labelCls}>
                  Start date
                </label>
                <input
                  id="newStartDate"
                  name="startDate"
                  type="date"
                  required
                  defaultValue={rotation.startDate}
                  className={inputCls}
                />
              </div>
              <div>
                <label htmlFor="newEndDate" className={labelCls}>
                  End date
                </label>
                <input
                  id="newEndDate"
                  name="endDate"
                  type="date"
                  required
                  defaultValue={rotation.endDate}
                  className={inputCls}
                />
              </div>
              <label className="flex items-start gap-2 text-sm text-slate-700 sm:col-span-2">
                <input
                  type="checkbox"
                  name="recalculateHours"
                  defaultChecked={rotation.hoursRequired === autoHours}
                  className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600"
                />
                <span>
                  Work out the required hours again from the new dates (now {rotation.hoursRequired} h; Monday–Saturday ×{" "}
                  {rotation.hoursPerDay} h)
                </span>
              </label>
              {canOverrideHealth && clearanceMode === "block" ? (
                <label className="flex items-start gap-2 text-sm text-slate-700 sm:col-span-2">
                  <input
                    type="checkbox"
                    name="healthOverride"
                    className="mt-0.5 h-4 w-4 rounded border-slate-300 text-teal-600"
                  />
                  <span>Move students even if their health clearance runs out before the new dates</span>
                </label>
              ) : null}
              <div className="sm:col-span-2">
                <label htmlFor="dateReason" className={labelCls}>
                  Reason
                </label>
                <input id="dateReason" name="reason" required minLength={3} maxLength={200} className={inputCls} />
                {emailsOn ? (
                  <p className="mt-1 text-xs text-slate-500">
                    The students who move and the supervisor are emailed the new dates and this reason.
                  </p>
                ) : null}
              </div>
              <div className="sm:col-span-2">
                <button type="submit" className={secondaryBtn}>
                  Change dates
                </button>
                <p className="mt-2 text-xs text-slate-500">
                  Every student still on this rotation moves with it; signed-off postings keep their dates. Days with
                  recorded duty or log entries must stay inside the rotation.
                </p>
              </div>
            </form>
          </details>

          <details className="rounded-xl border border-red-100 bg-white p-4">
            <summary className="cursor-pointer text-sm font-semibold text-red-700">Cancel rotation</summary>
            <form action={cancelRotationAction} className="mt-3 space-y-2">
              <input type="hidden" name="rotationId" value={rotationId} />
              <input type="hidden" name="returnTo" value={path} />
              <label htmlFor="reason" className={labelCls}>
                Reason
              </label>
              <input id="reason" name="reason" required minLength={3} maxLength={200} className={inputCls} />
              <p className="text-xs text-slate-500">
                All postings in this rotation end. Duty attendance and log entries already recorded are kept.
                {emailsOn ? " The students still posted and the supervisor are emailed this reason." : ""}
              </p>
              <button type="submit" className={dangerBtn}>
                Cancel rotation
              </button>
            </form>
          </details>
        </div>
      ) : null}
    </div>
  );
}

function CompletionCell({
  row,
  path,
  canComplete,
  canManage,
}: {
  row: RosterRowDTO;
  path: string;
  canComplete: boolean;
  canManage: boolean;
}) {
  const c = row.completion;
  if (row.status === "completed") {
    return (
      <div className="space-y-1">
        <PhaseBadge phase="completed" label="Completed" />
        {row.hoursCompleted < row.hoursRequired ? (
          <div className="text-xs text-amber-700">Completed short of hours (override)</div>
        ) : null}
        {canManage ? (
          <details className="text-xs">
            <summary className="cursor-pointer text-slate-500">Reopen</summary>
            <form action={reopenPostingAction} className="mt-1 flex gap-1">
              <input type="hidden" name="postingId" value={row.postingId} />
              <input type="hidden" name="returnTo" value={path} />
              <input
                name="reason"
                required
                minLength={5}
                maxLength={300}
                placeholder="Reason"
                aria-label={`Reason for reopening ${row.name}'s posting`}
                className="w-28 rounded-lg border border-slate-300 px-2 py-1 text-xs"
              />
              <button type="submit" className={secondaryBtn}>
                Reopen
              </button>
            </form>
          </details>
        ) : null}
      </div>
    );
  }
  if (row.status !== "active") return <span className="text-xs text-slate-400">—</span>;

  const shown = c.shortfalls.slice(0, 3);
  return (
    <div className="space-y-1 text-xs">
      {c.ready ? (
        <span className="inline-flex rounded-full border border-emerald-200 bg-emerald-50 px-2 py-0.5 font-medium text-emerald-700">
          Ready to complete
        </span>
      ) : null}
      {c.blocker ? <div className="text-slate-500">{c.blocker}</div> : null}
      {shown.length ? (
        <ul className="list-disc pl-4 text-amber-800">
          {shown.map((s) => (
            <li key={s}>{s}</li>
          ))}
          {c.shortfalls.length > shown.length ? <li>and {c.shortfalls.length - shown.length} more</li> : null}
        </ul>
      ) : null}
      {c.procedureNote ? <div className="text-slate-500">{c.procedureNote}</div> : null}
      {c.ready && canComplete ? (
        <form action={completePostingAction}>
          <input type="hidden" name="postingId" value={row.postingId} />
          <input type="hidden" name="returnTo" value={path} />
          <button type="submit" className={secondaryBtn}>
            Complete
          </button>
        </form>
      ) : null}
      {!c.ready && !c.blocker && canManage ? (
        <details>
          <summary className="cursor-pointer text-slate-500">Complete anyway</summary>
          <form action={completePostingAction} className="mt-1 space-y-1">
            <input type="hidden" name="postingId" value={row.postingId} />
            <input type="hidden" name="returnTo" value={path} />
            <input
              name="override"
              required
              minLength={5}
              maxLength={300}
              placeholder="Reason for completing short"
              aria-label={`Reason for completing ${row.name}'s posting short`}
              className="w-full rounded-lg border border-slate-300 px-2 py-1 text-xs"
            />
            <button type="submit" className={dangerBtn}>
              Complete with override
            </button>
          </form>
        </details>
      ) : null}
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-0.5 text-slate-900">{children}</div>
    </div>
  );
}
