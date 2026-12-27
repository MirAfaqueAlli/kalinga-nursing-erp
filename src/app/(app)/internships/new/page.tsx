import { inputCls, labelCls, primaryBtn, secondaryBtn } from "@/components/training/training-ui";
import { ErrorBanner, PageHeader } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { deptInScope, enrollmentDeptIds, getDepartmentScope, INTERNSHIP_DEPARTMENT } from "@/lib/department-scope";
import { listCandidates, listInternshipCourses, listMentorOptions } from "@/lib/internships";

import { createInternshipsAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function NewInternshipsPage({ searchParams }: { searchParams: Promise<{ cc?: string; error?: string }> }) {
  const user = await requireAnyPermission(["internship.record.manage", INTERNSHIP_DEPARTMENT]);
  const scope = await getDepartmentScope(user, { any: "internship.record.manage", own: INTERNSHIP_DEPARTMENT });
  const sp = await searchParams;
  // A department head adds interns only for programmes of departments they head.
  const courses = (await listInternshipCourses()).filter((c) => deptInScope(scope, c.deptId));
  const cc = courses.find((c) => c.ccId === Number(sp.cc)) ?? null;
  const [allCandidates, mentors] = cc ? await Promise.all([listCandidates(cc.ccId), listMentorOptions()]) : [[], []];
  const candidateDepts = scope.all ? null : await enrollmentDeptIds(allCandidates.map((c) => c.enrollmentId));
  const candidates = candidateDepts
    ? allCandidates.filter((c) => deptInScope(scope, candidateDepts.get(c.enrollmentId)))
    : allCandidates;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Add interns" description="Create internship records for final-year students. Their duty hours are then taken from clinical rotations for the internship course." backHref="/internships" />
      <ErrorBanner message={sp.error} />

      <form method="get" className="flex flex-wrap items-end gap-3 rounded-xl border border-slate-200 bg-white p-5">
        <div className="min-w-64 flex-1">
          <label className={labelCls} htmlFor="cc">Internship course</label>
          <select id="cc" name="cc" defaultValue={cc ? String(cc.ccId) : ""} className={inputCls}>
            <option value="">Choose…</option>
            {courses.map((c) => (
              <option key={c.ccId} value={c.ccId}>
                {c.programmeName} · Year {c.yearNo} · {c.code} {c.title} ({c.hours} h)
              </option>
            ))}
          </select>
        </div>
        <button className={secondaryBtn}>Show students</button>
      </form>
      {courses.length === 0 ? (
        <p className="text-sm text-slate-500">No curriculum course has internship hours. Add them in the curriculum builder first.</p>
      ) : null}

      {cc ? (
        <form action={createInternshipsAction} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <input type="hidden" name="ccId" value={cc.ccId} />
          <div className="grid gap-4 sm:grid-cols-4">
            <div>
              <label className={labelCls} htmlFor="startDate">Starts</label>
              <input id="startDate" type="date" name="startDate" required className={inputCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="endDate">Ends</label>
              <input id="endDate" type="date" name="endDate" required className={inputCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="hoursRequired">Hours required</label>
              <input id="hoursRequired" name="hoursRequired" inputMode="numeric" defaultValue={cc.hours} className={inputCls} />
            </div>
            <div>
              <label className={labelCls} htmlFor="mentorStaffId">Mentor (optional)</label>
              <select id="mentorStaffId" name="mentorStaffId" defaultValue="" className={inputCls}>
                <option value="">—</option>
                {mentors.map((m) => (
                  <option key={m.staffId} value={m.staffId}>
                    {m.name}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <fieldset>
            <legend className={labelCls}>
              Year {cc.yearNo} {cc.programmeName} students without an internship record ({candidates.length})
            </legend>
            {candidates.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">Nobody to add: every active year {cc.yearNo} student already has a record, or there are none.</p>
            ) : (
              <ul className="mt-2 grid gap-1 sm:grid-cols-2">
                {candidates.map((c) => (
                  <li key={c.enrollmentId}>
                    <label className="flex items-center gap-2 text-sm text-slate-700">
                      <input type="checkbox" name="enrollmentId" value={c.enrollmentId} defaultChecked />
                      {c.name}
                      <span className="text-xs text-slate-500">{[c.admissionNo, c.rollNo ? `Roll ${c.rollNo}` : null, c.batchName].filter(Boolean).join(" · ")}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
          <button className={primaryBtn} disabled={candidates.length === 0}>
            Add internship records
          </button>
        </form>
      ) : null}
    </div>
  );
}
