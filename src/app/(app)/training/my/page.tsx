import Link from "next/link";

import { RegistrationBadge } from "@/components/training/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { formatInrAmount } from "@/lib/fee-calc";
import { formatIndiaDate } from "@/lib/leave-rules";
import { listProgramsForStudent, type StudentProgramEntry } from "@/lib/training";

export const dynamic = "force-dynamic";

function ProgramCard({ entry }: { entry: StudentProgramEntry }) {
  const { program: p, registration: r } = entry;
  return (
    <li className="rounded-xl border border-slate-200 bg-white p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <Link href={`/training/my/${p.programId}`} className="text-base font-semibold text-slate-900 hover:text-teal-700">
            {p.title}
          </Link>
          <div className="mt-1 text-sm text-slate-600">
            {formatIndiaDate(p.startDate)} – {formatIndiaDate(p.endDate)}
            {p.totalHours ? ` · ${p.totalHours} h` : ""} · {p.fee > 0 ? formatInrAmount(p.fee) : "Free"}
            {p.categoryLabel ? ` · ${p.categoryLabel}` : ""}
          </div>
        </div>
        <div className="flex items-center gap-2">
          {r ? <RegistrationBadge status={r.status} /> : null}
          {r?.waitlistPosition ? <span className="text-xs text-amber-700">#{r.waitlistPosition} on the list</span> : null}
          {!r ? (
            <Link href={`/training/my/${p.programId}`} className="rounded-lg bg-teal-600 px-3 py-1.5 text-sm font-semibold text-white hover:bg-teal-700">
              {entry.willWaitlist ? "Join waiting list" : "Register"}
            </Link>
          ) : null}
          {r?.certificateNo ? (
            <Link href={`/training/certificate/${r.id}`} className="text-sm font-medium text-teal-700 hover:underline">
              Certificate
            </Link>
          ) : null}
        </div>
      </div>
      {!r ? <p className="mt-2 text-xs text-slate-500">Register by {formatIndiaDate(p.closesOn)}{p.seats ? ` · ${Math.max(0, p.seats - p.seatsTaken)} seats left` : ""}</p> : null}
    </li>
  );
}

export default async function MyTrainingPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const user = await requirePermission("student.self.view");
  const sp = await searchParams;
  const { context, open, mine } = await listProgramsForStudent(user.userId);

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <PageHeader title="Add-on Training" description="Certification and skills programmes you can register for, and the ones you have joined." />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />
      {!context ? (
        <div className="rounded-xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-500">Registering for training needs an active enrollment linked to your account.</div>
      ) : (
        <>
          <section className="space-y-3">
            <h2 className="text-sm font-semibold text-slate-900">Open for registration</h2>
            {open.length === 0 ? (
              <p className="rounded-xl border border-slate-200 bg-white p-6 text-center text-sm text-slate-500">No programmes are open for you right now.</p>
            ) : (
              <ul className="space-y-3">
                {open.map((e) => (
                  <ProgramCard key={e.program.programId} entry={e} />
                ))}
              </ul>
            )}
          </section>
          {mine.length ? (
            <section className="space-y-3">
              <h2 className="text-sm font-semibold text-slate-900">My programmes</h2>
              <ul className="space-y-3">
                {mine.map((e) => (
                  <ProgramCard key={e.program.programId} entry={e} />
                ))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
