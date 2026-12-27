import Link from "next/link";
import { redirect } from "next/navigation";

import { FilterTabs, ProgramFields, ProgramStatusBadge, primaryBtn, theadRow } from "@/components/training/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { formatInrAmount } from "@/lib/fee-calc";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getProgrammeOptions, getTrainingCategories, listPrograms } from "@/lib/training";
import { PROGRAM_STATUSES, PROGRAM_STATUS_LABELS } from "@/lib/training-rules";

import { createProgramAction } from "./actions";

export const dynamic = "force-dynamic";

export default async function TrainingProgramsPage({
  searchParams,
}: {
  searchParams: Promise<{ status?: string; error?: string; notice?: string }>;
}) {
  const user = await requireAuth();
  if (!hasAnyPermission(user, ["training.program.view", "training.program.manage"])) {
    if (hasPermission(user, "student.self.view")) redirect("/training/my");
    redirect("/403");
  }
  const canManage = hasPermission(user, "training.program.manage");
  const sp = await searchParams;
  const status = (PROGRAM_STATUSES as readonly string[]).includes(sp.status ?? "") ? sp.status! : null;
  const [programs, categories, programmes] = await Promise.all([
    listPrograms({ status }),
    canManage ? getTrainingCategories() : Promise.resolve([]),
    canManage ? getProgrammeOptions() : Promise.resolve([]),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Add-on Training" description="Certification and skills programmes students can register for: BLS, ACLS, NCLEX, IELTS, OET and others." />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <FilterTabs
        active={status ?? "all"}
        items={[
          { key: "all", label: "All", href: "/training" },
          ...PROGRAM_STATUSES.map((s) => ({ key: s, label: PROGRAM_STATUS_LABELS[s], href: `/training?status=${s}` })),
        ]}
      />

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-sm">
          <thead>
            <tr className={theadRow}>
              <th className="px-4 py-3">Programme</th>
              <th className="px-4 py-3">Dates</th>
              <th className="px-4 py-3">Seats</th>
              <th className="px-4 py-3">Fee</th>
              <th className="px-4 py-3">Status</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {programs.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-8 text-center text-slate-500">
                  No training programmes{status ? " with this status" : " yet"}.
                </td>
              </tr>
            ) : (
              programs.map((p) => (
                <tr key={p.programId} className="hover:bg-slate-50">
                  <td className="px-4 py-3">
                    <Link href={`/training/${p.programId}`} className="font-medium text-teal-700 hover:underline">
                      {p.title}
                    </Link>
                    <div className="text-xs text-slate-500">{[p.categoryLabel, p.provider].filter(Boolean).join(" · ")}</div>
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {formatIndiaDate(p.startDate)} – {formatIndiaDate(p.endDate)}
                  </td>
                  <td className="px-4 py-3 text-slate-600">
                    {p.seatsTaken}
                    {p.seats ? ` / ${p.seats}` : ""}
                    {p.waitlisted ? <span className="text-amber-700"> · {p.waitlisted} waiting</span> : null}
                  </td>
                  <td className="px-4 py-3 text-slate-600">{p.fee > 0 ? formatInrAmount(p.fee) : "Free"}</td>
                  <td className="px-4 py-3">
                    <ProgramStatusBadge status={p.status} />
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {canManage ? (
        <form action={createProgramAction} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">New training programme</h2>
          <ProgramFields values={{ givesCertificate: true, seats: 0, fee: 0 }} categories={categories} programmes={programmes} />
          <button className={primaryBtn}>Create draft</button>
        </form>
      ) : null}
    </div>
  );
}
