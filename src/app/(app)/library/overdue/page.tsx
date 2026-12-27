import Link from "next/link";

import {
  DueDate,
  FineBadge,
  Stat,
  inputCls,
  primaryBtn,
  secondaryBtn,
  theadRow,
} from "@/components/library/library-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getLibraryConfig, listFines, listOverdueLoans } from "@/lib/library";
import { formatRupees } from "@/lib/library-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { formatIstDateTime } from "@/lib/notice-rules";

import { billFineAction, waiveFineAction } from "../actions";

export const dynamic = "force-dynamic";

export default async function OverduePage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([
    "library.report.view",
    "library.fine.waive",
    "library.circulation.manage",
  ]);
  const sp = await searchParams;
  const canDesk = hasPermission(session, "library.circulation.manage");
  const canWaive = hasPermission(session, "library.fine.waive");
  const today = todayKolkataIso();

  const [overdue, pending, recent, config] = await Promise.all([
    listOverdueLoans(),
    listFines({ status: "pending" }),
    listFines({ limit: 30 }),
    getLibraryConfig(),
  ]);
  const settled = recent.filter((f) => f.status !== "pending");
  const estimatedTotal = overdue.reduce((s, r) => s + r.estimatedFine, 0);
  const pendingTotal = pending.reduce((s, f) => s + Number(f.amount), 0);
  const path = "/library/overdue";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Overdue & fines"
        description={`Fines are ${formatRupees(config.finePerDay)} per day late${
          config.graceDays ? ` after ${config.graceDays} grace day${config.graceDays === 1 ? "" : "s"}` : ""
        }${config.maxFinePerBook ? `, capped at ${formatRupees(config.maxFinePerBook)} a book` : ""}. Sundays count.`}
        backHref="/library"
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="grid grid-cols-2 gap-4 sm:grid-cols-4">
        <Stat label="Overdue loans" value={overdue.length} />
        <Stat label="Fine so far if returned today" value={formatRupees(estimatedTotal)} hint="Charged on return" />
        <Stat label="Fines not yet billed" value={pending.length} />
        <Stat label="Unbilled amount" value={formatRupees(pendingTotal)} />
      </div>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Overdue loans</h2>
        {overdue.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">Nothing is overdue.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[820px] text-sm">
              <thead>
                <tr className={theadRow}>
                  <th className="px-4 py-3">Member</th>
                  <th className="px-4 py-3">Book</th>
                  <th className="px-4 py-3">Accession</th>
                  <th className="px-4 py-3">Due</th>
                  <th className="px-4 py-3 text-right">Fine so far</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {overdue.map((l) => (
                  <tr key={l.issueId}>
                    <td className="px-4 py-3">
                      {canDesk ? (
                        <Link
                          href={`/library/circulation?user=${l.memberUserId}`}
                          className="font-medium text-teal-700 hover:underline"
                        >
                          {l.memberName}
                        </Link>
                      ) : (
                        <span className="font-medium">{l.memberName}</span>
                      )}
                      <div className="text-xs text-slate-500">{l.memberType === "staff" ? "Staff" : "Student"}</div>
                    </td>
                    <td className="px-4 py-3">{l.title}</td>
                    <td className="px-4 py-3 font-mono text-xs">{l.accessionNo}</td>
                    <td className="px-4 py-3">
                      <DueDate dueOn={l.dueOn} daysOverdue={l.daysOverdue} today={today} />
                    </td>
                    <td className="px-4 py-3 text-right">{l.estimatedFine ? formatRupees(l.estimatedFine) : "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section>
        <h2 className="mb-1 text-sm font-semibold text-slate-900">Fines not yet billed</h2>
        <p className="mb-2 text-xs text-slate-500">
          A fine stays here when it could not be added to the fee invoice (for example, the student had no active
          enrollment or the “{config.feeHeadName}” fee head is missing). Bill it once that is fixed, or waive it with a
          reason.
        </p>
        {pending.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">None.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[900px] text-sm">
              <thead>
                <tr className={theadRow}>
                  <th className="px-4 py-3">Member</th>
                  <th className="px-4 py-3">Book</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {pending.map((f) => (
                  <tr key={f.fineId} className="align-top">
                    <td className="px-4 py-3 font-medium">{f.memberName}</td>
                    <td className="px-4 py-3">
                      {f.title} <span className="font-mono text-xs text-slate-500">{f.accessionNo}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{f.reason ?? "—"}</td>
                    <td className="px-4 py-3 text-right">{formatRupees(Number(f.amount))}</td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-end gap-2">
                        {canDesk ? (
                          <form action={billFineAction}>
                            <input type="hidden" name="fineId" value={f.fineId} />
                            <input type="hidden" name="returnTo" value={path} />
                            <button type="submit" className={secondaryBtn}>
                              Add to fee invoice
                            </button>
                          </form>
                        ) : null}
                        {canWaive ? (
                          <form action={waiveFineAction} className="flex items-center gap-2">
                            <input type="hidden" name="fineId" value={f.fineId} />
                            <input type="hidden" name="returnTo" value={path} />
                            <input
                              name="reason"
                              placeholder="Reason for waiving"
                              className={`${inputCls} w-48`}
                              required
                              minLength={3}
                            />
                            <button type="submit" className={primaryBtn}>
                              Waive
                            </button>
                          </form>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {settled.length > 0 ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Recent fines</h2>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className={theadRow}>
                  <th className="px-4 py-3">Recorded</th>
                  <th className="px-4 py-3">Member</th>
                  <th className="px-4 py-3">Book</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {settled.map((f) => (
                  <tr key={f.fineId}>
                    <td className="px-4 py-3">{formatIstDateTime(f.createdAt)}</td>
                    <td className="px-4 py-3">{f.memberName}</td>
                    <td className="px-4 py-3">{f.title}</td>
                    <td className="px-4 py-3 text-right">{formatRupees(Number(f.amount))}</td>
                    <td className="px-4 py-3">
                      <FineBadge status={f.status} />
                      {f.status === "waived" && f.waiveReason ? (
                        <div className="mt-1 text-xs text-slate-500">{f.waiveReason}</div>
                      ) : null}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
    </div>
  );
}
