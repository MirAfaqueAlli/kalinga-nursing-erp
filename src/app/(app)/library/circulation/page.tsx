import Link from "next/link";
import { redirect } from "next/navigation";

import {
  Badge,
  DueDate,
  FineBadge,
  ReservationBadge,
  dangerBtn,
  inputCls,
  labelCls,
  primaryBtn,
  secondaryBtn,
  theadRow,
} from "@/components/library/library-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getMemberOverview, searchPeople } from "@/lib/library";
import { formatRupees } from "@/lib/library-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { formatIstDateTime } from "@/lib/notice-rules";

import {
  issueBookAction,
  markLostAction,
  renewLoanAction,
  returnBookAction,
  staffCancelReservationAction,
  updateMemberAction,
} from "../actions";

export const dynamic = "force-dynamic";

export default async function CirculationPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; user?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("library.circulation.manage");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const userId = Number(sp.user) || 0;
  const canMember = hasPermission(session, "library.member.manage");

  const [people, overview] = await Promise.all([
    q && !userId ? searchPeople(q) : Promise.resolve([]),
    userId ? getMemberOverview(userId) : Promise.resolve(null),
  ]);
  // A scanned ID card (admission no. / employee code) that matches one person exactly opens them directly.
  if (q && !userId) {
    const exact = people.filter((p) => p.code.toLowerCase() === q.toLowerCase());
    if (exact.length === 1) redirect(`/library/circulation?user=${exact[0].userId}`);
  }
  const path = userId ? `/library/circulation?user=${userId}` : "/library/circulation";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Issue & return"
        description="Scan an accession number to take a book back, or find a member to lend to."
        backHref="/library"
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <form action={returnBookAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Return a book</h2>
          <input type="hidden" name="returnTo" value={path} />
          <div>
            <label className={labelCls} htmlFor="ret-acc">
              Accession number
            </label>
            <input id="ret-acc" name="accessionNo" className={inputCls} autoComplete="off" required autoFocus={!userId} />
          </div>
          <details className="rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
            <summary className="cursor-pointer text-xs font-medium text-slate-600">Returned damaged?</summary>
            <div className="mt-2 space-y-2">
              <label className="flex items-center gap-2">
                <input type="checkbox" name="damaged" /> Damaged: take the copy out of circulation
              </label>
              <div className="flex flex-wrap items-end gap-2">
                <label className="space-y-1">
                  <span className={labelCls}>Charge the student</span>
                  <select name="damageCharge" defaultValue="none" className={inputCls}>
                    <option value="none">No charge</option>
                    <option value="amount">Repair charge (enter amount)</option>
                    <option value="replacement">Replacement price of the copy</option>
                  </select>
                </label>
                <label className="space-y-1">
                  <span className={labelCls}>Repair charge (₹)</span>
                  <input name="damageAmount" inputMode="decimal" className={`${inputCls} w-28`} />
                </label>
              </div>
              <p className="text-xs text-slate-500">
                Replacement uses the copy&apos;s recorded price, else the lost-book charge. Like other fines, only the member types set
                in library settings (students by default) are charged; it goes on the fee invoice.
              </p>
            </div>
          </details>
          <button type="submit" className={primaryBtn}>
            Return
          </button>
          <p className="text-xs text-slate-500">
            Late returns are fined automatically and the fine goes on the student&apos;s fee invoice.
          </p>
        </form>

        <form method="get" className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <h2 className="text-sm font-semibold text-slate-900">Find a member</h2>
          <div>
            <label className={labelCls} htmlFor="q">
              Name, admission no., roll no. or employee code (scan the ID card)
            </label>
            <input id="q" name="q" defaultValue={userId ? "" : q} className={inputCls} minLength={2} required />
          </div>
          <button type="submit" className={secondaryBtn}>
            Search
          </button>
        </form>
      </div>

      {q && !userId ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Matches for “{q}”</h2>
          {people.length === 0 ? (
            <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-500">
              No student or staff login matches. Only people with a login account can borrow.
            </p>
          ) : (
            <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
              {people.map((p) => (
                <li key={`${p.kind}-${p.userId}`}>
                  <Link
                    href={`/library/circulation?user=${p.userId}`}
                    className="flex items-center justify-between px-4 py-3 text-sm hover:bg-slate-50"
                  >
                    <span className="font-medium text-slate-900">{p.name}</span>
                    <span className="text-slate-500">
                      {p.code} · {p.detail}
                    </span>
                  </Link>
                </li>
              ))}
            </ul>
          )}
        </section>
      ) : null}

      {userId && !overview ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-800">
          This login is not linked to a student or staff record, so it cannot borrow books.
        </p>
      ) : null}

      {overview ? <MemberPanel overview={overview} path={path} canMember={canMember} /> : null}
    </div>
  );
}

type Overview = NonNullable<Awaited<ReturnType<typeof getMemberOverview>>>;

function MemberPanel({ overview, path, canMember }: { overview: Overview; path: string; canMember: boolean }) {
  const { person, member, rule, loans, history, reservations, fines, today } = overview;
  const pendingFines = fines.filter((f) => f.status === "pending");
  const blocked = member?.status === "blocked";
  const expired = !!member?.validTill && member.validTill < today;

  return (
    <div className="space-y-6">
      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">{person.name}</h2>
            <p className="text-sm text-slate-500">
              {person.code} · {person.kind === "student" ? "Student" : "Staff"}
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            {!person.eligible ? (
              <Badge color="red">{person.kind === "student" ? "No active enrollment" : "Staff not active"}</Badge>
            ) : null}
            {blocked ? <Badge color="red">Membership blocked</Badge> : null}
            {expired ? <Badge color="red">Membership expired {formatIndiaDate(member!.validTill!)}</Badge> : null}
            {!member ? <Badge color="slate">Not yet a member (created on first issue)</Badge> : null}
            <Badge color="sky">
              {loans.length} of {rule.maxBooks} books · {rule.loanDays}-day loans · {rule.maxRenewals} renewal
              {rule.maxRenewals === 1 ? "" : "s"}
            </Badge>
          </div>
        </div>

        <form action={issueBookAction} className="mt-4 flex flex-wrap items-end gap-3 border-t border-slate-100 pt-4">
          <input type="hidden" name="memberUserId" value={person.userId} />
          <div className="min-w-[220px] flex-1">
            <label className={labelCls} htmlFor="issue-acc">
              Issue a book: accession number
            </label>
            <input id="issue-acc" name="accessionNo" className={inputCls} autoComplete="off" required autoFocus />
          </div>
          <button type="submit" className={primaryBtn}>
            Issue
          </button>
        </form>
      </section>

      <section>
        <h3 className="mb-2 text-sm font-semibold text-slate-900">On loan ({loans.length})</h3>
        {loans.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">Nothing on loan.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className={theadRow}>
                  <th className="px-4 py-3">Book</th>
                  <th className="px-4 py-3">Accession</th>
                  <th className="px-4 py-3">Issued</th>
                  <th className="px-4 py-3">Due</th>
                  <th className="px-4 py-3">Renewed</th>
                  <th className="px-4 py-3 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loans.map((l) => (
                  <tr key={l.issueId} className="align-top">
                    <td className="px-4 py-3">
                      <Link href={`/library/catalog/${l.bookId}`} className="font-medium text-teal-700 hover:underline">
                        {l.title}
                      </Link>
                      {l.author ? <div className="text-xs text-slate-500">{l.author}</div> : null}
                    </td>
                    <td className="px-4 py-3 font-mono text-xs">{l.accessionNo}</td>
                    <td className="px-4 py-3">{formatIndiaDate(l.issuedOn)}</td>
                    <td className="px-4 py-3">
                      <DueDate dueOn={l.dueOn} daysOverdue={l.daysOverdue} today={today} />
                    </td>
                    <td className="px-4 py-3">
                      {l.renewCount} / {rule.maxRenewals}
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex flex-col items-end gap-2">
                        <form action={renewLoanAction}>
                          <input type="hidden" name="issueId" value={l.issueId} />
                          <input type="hidden" name="returnTo" value={path} />
                          <button type="submit" className={secondaryBtn}>
                            Renew
                          </button>
                        </form>
                        <form action={markLostAction} className="flex items-center gap-2">
                          <input type="hidden" name="issueId" value={l.issueId} />
                          <input type="hidden" name="returnTo" value={path} />
                          <label className="flex items-center gap-1 text-xs text-slate-600">
                            <input type="checkbox" name="confirm" /> confirm
                          </label>
                          <button type="submit" className={dangerBtn}>
                            Mark lost
                          </button>
                        </form>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {reservations.length > 0 ? (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Reservations</h3>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
            {reservations.map((r) => (
              <li key={r.reservationId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <Link href={`/library/catalog/${r.bookId}`} className="font-medium text-teal-700 hover:underline">
                    {r.title}
                  </Link>
                  <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-slate-500">
                    <ReservationBadge status={r.status} />
                    {r.status === "ready" ? (
                      <span>
                        Copy {r.accessionNo} on the hold shelf until {r.expiresOn ? formatIndiaDate(r.expiresOn) : "—"}. Issue
                        it with the accession number above.
                      </span>
                    ) : (
                      <span>
                        Reserved {formatIndiaDate(r.reservedOn)}
                        {r.queuePosition ? ` · #${r.queuePosition} in the queue` : ""}
                      </span>
                    )}
                  </div>
                </div>
                <form action={staffCancelReservationAction}>
                  <input type="hidden" name="reservationId" value={r.reservationId} />
                  <input type="hidden" name="returnTo" value={path} />
                  <button type="submit" className={dangerBtn}>
                    Cancel
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {fines.length > 0 ? (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">
            Fines
            {pendingFines.length > 0 ? (
              <span className="ml-2 font-normal text-amber-700">
                {pendingFines.length} not yet billed ·{" "}
                <Link href="/library/overdue" className="underline">
                  review
                </Link>
              </span>
            ) : null}
          </h3>
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className={theadRow}>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Book</th>
                  <th className="px-4 py-3">Reason</th>
                  <th className="px-4 py-3 text-right">Amount</th>
                  <th className="px-4 py-3">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {fines.map((f) => (
                  <tr key={f.fineId}>
                    <td className="px-4 py-3">{formatIstDateTime(f.createdAt).split(",")[0]}</td>
                    <td className="px-4 py-3">
                      {f.title} <span className="font-mono text-xs text-slate-500">{f.accessionNo}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-600">{f.reason ?? "—"}</td>
                    <td className="px-4 py-3 text-right">{formatRupees(Number(f.amount))}</td>
                    <td className="px-4 py-3">
                      <FineBadge status={f.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}

      {history.length > 0 ? (
        <section>
          <h3 className="mb-2 text-sm font-semibold text-slate-900">Recent history</h3>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
            {history.map((h) => (
              <li key={h.issueId} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                <span>
                  {h.title} <span className="font-mono text-xs text-slate-500">{h.accessionNo}</span>
                </span>
                <span className="text-slate-500">
                  {formatIndiaDate(h.issuedOn)} →{" "}
                  {h.status === "lost" ? "lost" : h.returnedOn ? formatIndiaDate(h.returnedOn) : "—"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {canMember ? (
        <form action={updateMemberAction} className="space-y-3 rounded-xl border border-slate-200 bg-white p-5">
          <h3 className="text-sm font-semibold text-slate-900">Membership</h3>
          <input type="hidden" name="memberUserId" value={person.userId} />
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div>
              <label className={labelCls} htmlFor="m-status">
                Status
              </label>
              <select id="m-status" name="status" defaultValue={member?.status ?? "active"} className={inputCls}>
                <option value="active">Active</option>
                <option value="blocked">Blocked</option>
              </select>
            </div>
            <div>
              <label className={labelCls} htmlFor="m-max">
                Book limit (0 = default for {person.kind})
              </label>
              <input
                id="m-max"
                name="maxBooks"
                type="number"
                min={0}
                max={50}
                defaultValue={member?.maxBooks ?? 0}
                className={inputCls}
              />
            </div>
            <div>
              <label className={labelCls} htmlFor="m-valid">
                Valid till (blank = no expiry)
              </label>
              <input id="m-valid" name="validTill" type="date" defaultValue={member?.validTill ?? ""} className={inputCls} />
            </div>
          </div>
          <button type="submit" className={secondaryBtn}>
            Save membership
          </button>
        </form>
      ) : null}
    </div>
  );
}
