import Link from "next/link";

import { InternshipPhaseBadge, ProgressBar, Stat } from "@/components/training/training-ui";
import { PageHeader } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { getMyInternship } from "@/lib/internships";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

export default async function MyInternshipPage() {
  const user = await requirePermission("student.self.view");
  const i = await getMyInternship(user.userId);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="My Internship" description="Your final-year internship: period, duty hours and completion." />
      {!i ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">
          No internship has been set up for you yet. It starts in your final year; the office adds it.
        </div>
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
            <InternshipPhaseBadge phase={i.phase} />
            <span>
              {i.courseCode} {i.courseTitle}
            </span>
          </div>
          <div className="grid gap-4 sm:grid-cols-3">
            <Stat label="Period" value={`${formatIndiaDate(i.startDate)} – ${formatIndiaDate(i.endDate)}`} />
            <Stat label="Duty hours" value={`${i.hoursDone} / ${i.hoursRequired}`} hint={`${i.percent}% done`} />
            <Stat label="Mentor" value={i.mentorName ?? "—"} />
          </div>
          <ProgressBar percent={i.percent} />
          {i.extensionCount ? <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">Extended to {formatIndiaDate(i.endDate)}: {i.extensionReason}</p> : null}
          {i.status === "discontinued" ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Discontinued: {i.discontinuedReason}</p> : null}
          {i.status === "completed" ? (
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-5 text-sm text-emerald-800">
              Completed on {i.completedOn ? formatIndiaDate(i.completedOn) : "—"}
              {i.performanceLabel ? ` · ${i.performanceLabel}` : ""}.{" "}
              <Link href={`/internships/${i.internshipId}/certificate`} className="font-semibold underline">
                View certificate {i.certificateNo}
              </Link>
            </div>
          ) : null}
          <section className="rounded-xl border border-slate-200 bg-white p-5">
            <h2 className="text-sm font-semibold text-slate-900">Postings</h2>
            {i.postings.length === 0 ? (
              <p className="mt-2 text-sm text-slate-500">No ward postings yet.</p>
            ) : (
              <ul className="mt-3 divide-y divide-slate-100 text-sm">
                {i.postings.map((p) => (
                  <li key={p.postingId} className="flex justify-between gap-3 py-2">
                    <span>
                      {p.areaName} · {p.hospitalName}
                    </span>
                    <span className="text-slate-500">
                      {p.startDate ? formatIndiaDate(p.startDate) : "—"} – {p.endDate ? formatIndiaDate(p.endDate) : "—"}
                    </span>
                  </li>
                ))}
              </ul>
            )}
            <p className="mt-3 text-xs text-slate-500">
              Duty hours count once your supervisor marks attendance. Log procedures in your{" "}
              <Link href="/clinical/logbook" className="text-teal-700 hover:underline">
                clinical log book
              </Link>
              .
            </p>
          </section>
        </>
      )}
    </div>
  );
}
