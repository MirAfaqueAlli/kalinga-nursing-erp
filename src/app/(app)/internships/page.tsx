import Link from "next/link";
import { redirect } from "next/navigation";

import { FilterTabs, InternshipPhaseBadge, ProgressBar, Stat, inputCls, primaryBtn, secondaryBtn, theadRow } from "@/components/training/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { INTERNSHIP_FILTERS, getInternshipCounts, listInternshipCourses, listInternships } from "@/lib/internships";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

const LABELS: Record<string, string> = { active: "In progress", completed: "Completed", discontinued: "Discontinued", all: "All" };

export default async function InternshipsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; cc?: string; q?: string; error?: string; notice?: string }>;
}) {
  const user = await requireAuth();
  if (!hasAnyPermission(user, ["internship.record.view", "internship.record.manage", "internship.record.department"])) {
    if (hasPermission(user, "student.self.view")) redirect("/internships/my");
    redirect("/403");
  }
  // Department heads add interns for their departments; the add page limits the students.
  const canManage = hasAnyPermission(user, ["internship.record.manage", "internship.record.department"]);
  const sp = await searchParams;
  const status = sp.status === "all" ? "all" : (INTERNSHIP_FILTERS as readonly string[]).includes(sp.status ?? "") ? sp.status! : "active";
  const ccId = Number(sp.cc) > 0 ? Number(sp.cc) : null;
  const q = (sp.q ?? "").trim();
  const [rows, counts, courses] = await Promise.all([
    listInternships({ status: status === "all" ? null : status, ccId, q }),
    getInternshipCounts(),
    listInternshipCourses(),
  ]);
  const href = (s: string) => {
    const p = new URLSearchParams({ status: s });
    if (ccId) p.set("cc", String(ccId));
    if (q) p.set("q", q);
    return `/internships?${p.toString()}`;
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Internships"
        description="The final-year internship of each student. Duty hours come from clinical rotations for the internship course."
        action={
          canManage ? (
            <Link href="/internships/new" className={primaryBtn}>
              Add interns
            </Link>
          ) : undefined
        }
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="grid gap-4 sm:grid-cols-3">
        <Stat label="In progress" value={counts.active} />
        <Stat label="Completed" value={counts.completed} />
        <Stat label="Discontinued" value={counts.discontinued} />
      </div>

      <FilterTabs active={status} items={["active", "completed", "discontinued", "all"].map((s) => ({ key: s, label: LABELS[s], href: href(s) }))} />

      <form method="get" className="flex flex-wrap items-end gap-3">
        <input type="hidden" name="status" value={status} />
        <select name="cc" defaultValue={ccId ? String(ccId) : ""} className={`${inputCls} max-w-xs`}>
          <option value="">All internship courses</option>
          {courses.map((c) => (
            <option key={c.ccId} value={c.ccId}>
              {c.programmeName} · {c.code}
            </option>
          ))}
        </select>
        <input name="q" defaultValue={q} placeholder="Student name, admission or roll no." className={`${inputCls} max-w-xs`} />
        <button className={secondaryBtn}>Filter</button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className={theadRow}>
              <th className="px-4 py-3">Student</th>
              <th className="px-4 py-3">Course</th>
              <th className="px-4 py-3">Period</th>
              <th className="px-4 py-3">Duty hours</th>
              <th className="px-4 py-3">Mentor</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-500">
                  No internship records here.
                </td>
              </tr>
            ) : (
              rows.map((r) => (
                <tr key={r.internshipId} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link href={`/internships/${r.internshipId}`} className="font-medium text-teal-700 hover:underline">
                      {r.studentName}
                    </Link>
                    <div className="text-xs text-slate-500">{[r.admissionNo, r.rollNo ? `Roll ${r.rollNo}` : null, r.batchName].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">{r.courseCode}</td>
                  <td className="px-4 py-3 text-slate-600">
                    {formatIndiaDate(r.startDate)} – {formatIndiaDate(r.endDate)}
                    {r.extensionCount ? <div className="text-xs text-amber-700">Extended</div> : null}
                  </td>
                  <td className="w-48 px-4 py-3 text-slate-600">
                    <div className="mb-1 text-xs">
                      {r.hoursDone} / {r.hoursRequired} h
                    </div>
                    <ProgressBar percent={r.percent} />
                  </td>
                  <td className="px-4 py-3 text-slate-600">{r.mentorName ?? "—"}</td>
                  <td className="px-4 py-3">
                    <InternshipPhaseBadge phase={r.phase} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
