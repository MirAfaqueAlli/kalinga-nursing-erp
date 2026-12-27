import Link from "next/link";
import { notFound } from "next/navigation";

import { ProgramStatusBadge, RegistrationBadge, dangerBtn, primaryBtn } from "@/components/training/training-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { formatInrAmount } from "@/lib/fee-calc";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getMyProgram } from "@/lib/training";

import { cancelRegistrationAction, registerAction } from "../../actions";

export const dynamic = "force-dynamic";

export default async function MyTrainingProgramPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const user = await requirePermission("student.self.view");
  const { id } = await params;
  const programId = Number(id);
  if (!Number.isInteger(programId) || programId <= 0) notFound();
  const entry = await getMyProgram(user.userId, programId);
  if (!entry) notFound();
  const sp = await searchParams;
  const { program: p, registration: r } = entry;

  return (
    <div className="mx-auto max-w-3xl space-y-6">
      <PageHeader title={p.title} backHref="/training/my" />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-700">
        <div className="flex flex-wrap items-center gap-2">
          {r ? <RegistrationBadge status={r.status} /> : <ProgramStatusBadge status={p.status} />}
          {p.categoryLabel ? <span className="text-slate-500">{p.categoryLabel}</span> : null}
        </div>
        {p.description ? <p className="whitespace-pre-wrap">{p.description}</p> : null}
        <dl className="grid gap-3 sm:grid-cols-2">
          <div>
            <dt className="text-xs text-slate-500">Dates</dt>
            <dd>
              {formatIndiaDate(p.startDate)} – {formatIndiaDate(p.endDate)}
              {p.schedule ? ` · ${p.schedule}` : ""}
            </dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Fee</dt>
            <dd>{p.fee > 0 ? `${formatInrAmount(p.fee)}, added to your fee invoice when you get a seat` : "Free"}</dd>
          </div>
          {p.totalHours ? (
            <div>
              <dt className="text-xs text-slate-500">Hours</dt>
              <dd>{p.totalHours}</dd>
            </div>
          ) : null}
          {p.provider || p.trainer || p.venue ? (
            <div>
              <dt className="text-xs text-slate-500">By / where</dt>
              <dd>{[p.provider, p.trainer, p.venue].filter(Boolean).join(" · ")}</dd>
            </div>
          ) : null}
          <div>
            <dt className="text-xs text-slate-500">Seats</dt>
            <dd>{p.seats ? `${Math.max(0, p.seats - p.seatsTaken)} of ${p.seats} left` : "No limit"}</dd>
          </div>
          <div>
            <dt className="text-xs text-slate-500">Certificate</dt>
            <dd>{p.givesCertificate ? "Yes, on completion" : "No"}</dd>
          </div>
        </dl>
      </section>

      {r ? (
        <section className="space-y-3 rounded-xl border border-slate-200 bg-white p-5 text-sm">
          <h2 className="font-semibold text-slate-900">Your registration</h2>
          {r.status === "waitlisted" ? (
            <p className="text-amber-800">
              You are #{r.waitlistPosition} on the waiting list. If a seat frees up before the start you get it automatically{p.fee > 0 ? " and the fee is added to your invoice" : ""}.
            </p>
          ) : null}
          {r.status === "registered" ? <p className="text-slate-700">You have a seat.{r.feeAmount > 0 ? ` ${formatInrAmount(r.feeAmount)} is on your fee invoice.` : ""}</p> : null}
          {r.cancelReason && (r.status === "cancelled" || r.status === "withdrawn") ? <p className="text-slate-600">{r.cancelReason}</p> : null}
          {r.feeReversed ? <p className="text-emerald-700">The fee was reversed on your invoice.</p> : null}
          {r.outcomeNote ? <p className="text-slate-700">Note from the office: {r.outcomeNote}</p> : null}
          {r.certificateNo ? (
            <Link href={`/training/certificate/${r.id}`} className="inline-block font-medium text-teal-700 hover:underline">
              View certificate {r.certificateNo}
            </Link>
          ) : null}
          {entry.canCancel ? (
            <form action={cancelRegistrationAction}>
              <input type="hidden" name="programId" value={p.programId} />
              <button className={dangerBtn}>{r.status === "waitlisted" ? "Leave the waiting list" : "Cancel my registration"}</button>
            </form>
          ) : null}
        </section>
      ) : null}

      {entry.canRegister ? (
        <form action={registerAction} className="rounded-xl border border-slate-200 bg-white p-5">
          <input type="hidden" name="programId" value={p.programId} />
          <p className="mb-3 text-sm text-slate-600">
            Register by {formatIndiaDate(p.closesOn)}. You can cancel until the day before it starts{p.fee > 0 ? "; the fee is then reversed" : ""}.
          </p>
          <button className={primaryBtn}>{entry.willWaitlist ? "Join the waiting list" : "Register"}</button>
        </form>
      ) : entry.blockedReason ? (
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">{entry.blockedReason}</p>
      ) : null}
    </div>
  );
}
