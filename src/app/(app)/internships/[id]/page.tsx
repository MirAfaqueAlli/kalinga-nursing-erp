import Link from "next/link";
import { notFound } from "next/navigation";

import { InternshipPhaseBadge, ProgressBar, Stat, dangerBtn, inputCls, labelCls, primaryBtn, secondaryBtn } from "@/components/training/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { enrollmentsInScope, getDepartmentScope, INTERNSHIP_DEPARTMENT } from "@/lib/department-scope";
import { getInternship, getPerformanceOptions, listMentorOptions } from "@/lib/internships";
import { formatIndiaDate } from "@/lib/leave-rules";

import { internshipOpAction, updateInternshipAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function InternshipPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const user = await requireAnyPermission(["internship.record.view", "internship.record.manage", INTERNSHIP_DEPARTMENT]);
  const { id } = await params;
  const internshipId = Number(id);
  if (!Number.isInteger(internshipId) || internshipId <= 0) notFound();
  const i = await getInternship(internshipId);
  if (!i) notFound();
  const sp = await searchParams;
  const canManage =
    i.status === "active" &&
    (await enrollmentsInScope(
      await getDepartmentScope(user, { any: "internship.record.manage", own: INTERNSHIP_DEPARTMENT }),
      [i.enrollmentId],
    ));
  const [mentors, performance] = canManage ? await Promise.all([listMentorOptions(), getPerformanceOptions()]) : [[], []];
  const remaining = Math.max(0, Math.round((i.hoursRequired - i.hoursDone) * 100) / 100);

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title={`${i.studentName} — internship`}
        backHref="/internships"
        action={
          i.certificateNo ? (
            <Link href={`/internships/${i.internshipId}/certificate`} className={secondaryBtn}>
              Certificate {i.certificateNo}
            </Link>
          ) : undefined
        }
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <InternshipPhaseBadge phase={i.phase} />
        <span>
          {i.courseCode} {i.courseTitle}
        </span>
        <span>· {[i.admissionNo, i.rollNo ? `Roll ${i.rollNo}` : null, i.batchName].filter(Boolean).join(" · ")}</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Period" value={`${formatIndiaDate(i.startDate)} – ${formatIndiaDate(i.endDate)}`} />
        <Stat label="Duty hours" value={`${i.hoursDone} / ${i.hoursRequired}`} hint={remaining > 0 ? `${remaining} h to go` : "Hours complete"} />
        <Stat label="Mentor" value={i.mentorName ?? "—"} />
        <Stat label="Performance" value={i.performanceLabel ?? "—"} />
      </div>
      <ProgressBar percent={i.percent} />

      {i.extensionCount ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Extended {i.extensionCount} time{i.extensionCount === 1 ? "" : "s"}: {i.extensionReason}</p> : null}
      {i.discontinuedReason ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Discontinued: {i.discontinuedReason}</p> : null}
      {i.remarks ? <p className="text-sm text-slate-600">Remarks: {i.remarks}</p> : null}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">Clinical postings for {i.courseCode}</h2>
        {i.postings.length === 0 ? (
          <p className="mt-2 text-sm text-slate-500">No rotations yet. Post the student through Clinical Training → Rotations with {i.courseCode} as the course; duty marked there counts here.</p>
        ) : (
          <ul className="mt-3 divide-y divide-slate-100 text-sm">
            {i.postings.map((p) => (
              <li key={p.postingId} className="flex justify-between gap-3 py-2">
                <span>
                  {p.areaName} · {p.hospitalName}
                </span>
                <span className="text-slate-500">
                  {p.startDate ? formatIndiaDate(p.startDate) : "—"} – {p.endDate ? formatIndiaDate(p.endDate) : "—"}
                  {p.status !== "active" ? ` · ${p.status}` : ""}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {canManage ? (
        <div className="grid gap-6 lg:grid-cols-2">
          <form action={updateInternshipAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Details</h2>
            <input type="hidden" name="internshipId" value={i.internshipId} />
            <div className="grid gap-3 sm:grid-cols-2">
              <div>
                <label className={labelCls} htmlFor="startDate">Starts</label>
                <input id="startDate" type="date" name="startDate" defaultValue={i.startDate} className={inputCls} />
              </div>
              <div>
                <label className={labelCls} htmlFor="hoursRequired">Hours required</label>
                <input id="hoursRequired" name="hoursRequired" inputMode="numeric" defaultValue={i.hoursRequired} className={inputCls} />
              </div>
            </div>
            <div>
              <label className={labelCls} htmlFor="mentorStaffId">Mentor</label>
              <select id="mentorStaffId" name="mentorStaffId" defaultValue={i.mentorStaffId ? String(i.mentorStaffId) : ""} className={inputCls}>
                <option value="">—</option>
                {mentors.map((m) => (
                  <option key={m.staffId} value={m.staffId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="remarks">Remarks</label>
              <input id="remarks" name="remarks" defaultValue={i.remarks ?? ""} className={inputCls} />
            </div>
            <button className={primaryBtn}>Save</button>
          </form>

          <div className="space-y-6">
            <form action={internshipOpAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Complete</h2>
              <input type="hidden" name="internshipId" value={i.internshipId} />
              <input type="hidden" name="op" value="complete" />
              <div>
                <label className={labelCls} htmlFor="performanceCode">Overall performance</label>
                <select id="performanceCode" name="performanceCode" defaultValue="" className={inputCls}>
                  <option value="">Choose…</option>
                  {performance.map((p) => (
                    <option key={p.code} value={p.code}>
                      {p.label}
                    </option>
                  ))}
                </select>
              </div>
              <input name="remarks" placeholder="Remarks (optional)" className={inputCls} />
              <p className="text-xs text-slate-500">Needs all {i.hoursRequired} duty hours. Issues the completion certificate number.</p>
              <button className={primaryBtn}>Mark completed</button>
            </form>

            <form action={internshipOpAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-slate-900">Extend</h2>
              <input type="hidden" name="internshipId" value={i.internshipId} />
              <input type="hidden" name="op" value="extend" />
              <input type="date" name="newEndDate" className={inputCls} />
              <input name="reason" placeholder="Reason (e.g. hours lost to medical leave)" className={inputCls} />
              <button className={secondaryBtn}>Extend</button>
            </form>

            <form action={internshipOpAction} className="space-y-3 rounded-xl border border-red-200 bg-white p-5">
              <h2 className="text-sm font-semibold text-red-700">Discontinue</h2>
              <input type="hidden" name="internshipId" value={i.internshipId} />
              <input type="hidden" name="op" value="discontinue" />
              <input name="reason" placeholder="Reason" className={inputCls} />
              <button className={dangerBtn}>Discontinue</button>
            </form>
          </div>
        </div>
      ) : null}
    </div>
  );
}
