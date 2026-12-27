import Link from "next/link";
import { notFound } from "next/navigation";

import {
  ProgramFields,
  ProgramStatusBadge,
  RegistrationBadge,
  Stat,
  dangerBtn,
  inputCls,
  primaryBtn,
  secondaryBtn,
  theadRow,
} from "@/components/training/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formatInrAmount } from "@/lib/fee-calc";
import { formatIndiaDate } from "@/lib/leave-rules";
import { formatIstDateTime } from "@/lib/notice-rules";
import { getProgram, getProgrammeOptions, getRoster, getTrainingCategories } from "@/lib/training";

import { programStatusAction, recordOutcomeAction, updateProgramAction, withdrawRegistrationAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function TrainingProgramPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const user = await requireAnyPermission(["training.program.view", "training.program.manage"]);
  const { id } = await params;
  const programId = Number(id);
  if (!Number.isInteger(programId) || programId <= 0) notFound();
  const program = await getProgram(programId);
  if (!program) notFound();
  const sp = await searchParams;
  const canManage = hasPermission(user, "training.program.manage");
  const [roster, categories, programmes] = await Promise.all([
    getRoster(programId),
    canManage ? getTrainingCategories() : Promise.resolve([]),
    canManage ? getProgrammeOptions() : Promise.resolve([]),
  ]);
  const p = program;
  const running = p.status === "open" || p.status === "closed";
  const editable = canManage && (p.status === "draft" || running);
  const statusButton = (op: string, label: string, cls = secondaryBtn) => (
    <form action={programStatusAction}>
      <input type="hidden" name="programId" value={p.programId} />
      <input type="hidden" name="op" value={op} />
      <button className={cls}>{label}</button>
    </form>
  );

  return (
    <div className="space-y-6">
      <PageHeader
        title={p.title}
        backHref="/training"
        action={
          canManage ? (
            <div className="flex flex-wrap gap-2">
              {p.status === "draft" ? statusButton("publish", "Publish and open registration", primaryBtn) : null}
              {p.status === "open" ? statusButton("close", "Close registration") : null}
              {p.status === "closed" ? statusButton("reopen", "Reopen registration") : null}
              {running ? statusButton("complete", "Mark completed") : null}
            </div>
          ) : undefined
        }
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="flex flex-wrap items-center gap-2 text-sm text-slate-600">
        <ProgramStatusBadge status={p.status} />
        {p.categoryLabel ? <span>{p.categoryLabel}</span> : null}
        <span>
          · {formatIndiaDate(p.startDate)} – {formatIndiaDate(p.endDate)}
        </span>
        {p.status !== "draft" && p.status !== "cancelled" ? <span>· register by {formatIndiaDate(p.closesOn)}</span> : null}
        {p.programmeName || p.minYearNo ? (
          <span>
            · for {p.programmeName ?? "all programmes"}
            {p.minYearNo ? `, year ${p.minYearNo} onwards` : ""}
          </span>
        ) : null}
      </div>
      {p.status === "cancelled" && p.cancelReason ? <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">Cancelled: {p.cancelReason}</p> : null}

      <div className="grid gap-4 sm:grid-cols-4">
        <Stat label="Seats taken" value={p.seats ? `${p.seatsTaken} / ${p.seats}` : String(p.seatsTaken)} />
        <Stat label="Waiting list" value={p.waitlisted} />
        <Stat label="Fee" value={p.fee > 0 ? formatInrAmount(p.fee) : "Free"} />
        <Stat label="Hours" value={p.totalHours} />
      </div>

      <section className="rounded-xl border border-slate-200 bg-white">
        <h2 className="border-b border-slate-100 px-4 py-3 text-sm font-semibold text-slate-900">Students ({roster.length})</h2>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className={theadRow}>
                <th className="px-4 py-3">Student</th>
                <th className="px-4 py-3">Registered</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Fee</th>
                {canManage ? <th className="px-4 py-3">Action</th> : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {roster.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 5 : 4} className="px-4 py-8 text-center text-slate-500">
                    No registrations yet.
                  </td>
                </tr>
              ) : (
                roster.map((r) => (
                  <tr key={r.id} className="align-top">
                    <td className="px-4 py-3">
                      <div className="font-medium text-slate-900">{r.studentName}</div>
                      <div className="text-xs text-slate-500">
                        {[r.admissionNo, `${r.batchName} · Year ${r.yearNo}`].filter(Boolean).join(" · ")}
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{formatIstDateTime(r.registeredAt)}</td>
                    <td className="px-4 py-3">
                      <RegistrationBadge status={r.status} />
                      {r.certificateNo ? (
                        <div className="mt-1 text-xs">
                          <Link href={`/training/certificate/${r.id}`} className="text-teal-700 hover:underline">
                            {r.certificateNo}
                          </Link>
                        </div>
                      ) : null}
                      {r.outcomeNote ? <div className="mt-1 text-xs text-slate-500">{r.outcomeNote}</div> : null}
                      {r.cancelReason ? <div className="mt-1 text-xs text-slate-500">{r.cancelReason}</div> : null}
                    </td>
                    <td className="px-4 py-3 text-slate-600">
                      {r.feeAmount > 0 ? formatInrAmount(r.feeAmount) : "—"}
                      {r.feeReversed ? <div className="text-xs text-emerald-700">Reversed</div> : null}
                    </td>
                    {canManage ? (
                      <td className="space-y-2 px-4 py-3">
                        {r.status === "registered" && running ? (
                          <form action={recordOutcomeAction} className="flex flex-wrap items-center gap-2">
                            <input type="hidden" name="programId" value={p.programId} />
                            <input type="hidden" name="registrationId" value={r.id} />
                            <select name="outcome" className={`${inputCls} w-36`} defaultValue="completed">
                              <option value="completed">Completed</option>
                              <option value="not_completed">Not completed</option>
                            </select>
                            <input name="note" placeholder="Score or note (optional)" className={`${inputCls} w-48`} />
                            <button className={secondaryBtn}>Record</button>
                          </form>
                        ) : null}
                        {(r.status === "registered" || r.status === "waitlisted") && running ? (
                          <form action={withdrawRegistrationAction} className="flex flex-wrap items-center gap-2">
                            <input type="hidden" name="programId" value={p.programId} />
                            <input type="hidden" name="registrationId" value={r.id} />
                            <input name="reason" placeholder="Reason for removing" className={`${inputCls} w-48`} />
                            <button className={dangerBtn}>Remove</button>
                          </form>
                        ) : null}
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {editable ? (
        <form action={updateProgramAction} className="space-y-4 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Details</h2>
          {p.status !== "draft" ? (
            <p className="text-xs text-slate-500">Published: fee, dates, hours and who can register are fixed. Seats, the last date to register and the descriptive details can still change.</p>
          ) : null}
          <input type="hidden" name="programId" value={p.programId} />
          <ProgramFields values={p} categories={categories} programmes={programmes} locked={p.status !== "draft"} />
          <button className={primaryBtn}>Save</button>
        </form>
      ) : (
        <section className="space-y-2 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
          {p.description ? <p className="whitespace-pre-wrap">{p.description}</p> : null}
          <p className="text-slate-500">{[p.provider, p.trainer, p.venue, p.schedule].filter(Boolean).join(" · ")}</p>
        </section>
      )}

      {canManage && p.status !== "completed" && p.status !== "cancelled" ? (
        <form action={programStatusAction} className="space-y-3 rounded-xl border border-red-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-red-700">Cancel the programme</h2>
          <p className="text-xs text-slate-500">Everyone registered or waiting is removed and any fees charged are reversed on their invoices.</p>
          <input type="hidden" name="programId" value={p.programId} />
          <input type="hidden" name="op" value="cancel" />
          <input name="reason" placeholder="Reason (students will see it)" className={inputCls} />
          <button className={dangerBtn}>Cancel programme</button>
        </form>
      ) : null}
    </div>
  );
}
