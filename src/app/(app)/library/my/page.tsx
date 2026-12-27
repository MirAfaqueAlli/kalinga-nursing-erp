import Link from "next/link";

import {
  Badge,
  DueDate,
  FineBadge,
  ReservationBadge,
  dangerBtn,
  inputCls,
  primaryBtn,
  secondaryBtn,
  theadRow,
} from "@/components/library/library-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { getMemberOverview, listCategories, searchCatalog } from "@/lib/library";
import { getMyReadingLists } from "@/lib/library-ops";
import { formatRupees } from "@/lib/library-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { formatIstDateTime } from "@/lib/notice-rules";

import { cancelMyReservationAction, renewMyLoanAction, reserveBookAction } from "../actions";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 20;

export default async function MyLibraryPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; categoryId?: string; page?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAuth();
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const categoryId = Number(sp.categoryId) || null;
  const page = Math.max(1, Number(sp.page) || 1);
  const isStaffDesk = hasAnyPermission(session, ["library.circulation.manage", "library.catalog.manage"]);

  const [overview, readingLists] = await Promise.all([getMemberOverview(session.userId), getMyReadingLists(session.userId)]);
  const searching = !!q || !!categoryId;
  const [categories, results] = await Promise.all([
    listCategories(),
    searching
      ? searchCatalog({ q, categoryId, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE })
      : Promise.resolve({ items: [], total: 0 }),
  ]);

  const qs = new URLSearchParams();
  if (q) qs.set("q", q);
  if (categoryId) qs.set("categoryId", String(categoryId));
  if (page > 1) qs.set("page", String(page));
  const path = `/library/my${qs.size ? `?${qs}` : ""}`;
  const pageHref = (p: number) => {
    const n = new URLSearchParams(qs);
    if (p > 1) n.set("page", String(p));
    else n.delete("page");
    return `/library/my?${n}`;
  };

  if (!overview) {
    return (
      <div className="mx-auto max-w-5xl space-y-6">
        <PageHeader title="My library" backHref={isStaffDesk ? "/library" : undefined} />
        <p className="rounded-xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
          Your login is not linked to a student or staff record, so you have no library account.
        </p>
      </div>
    );
  }

  const { person, member, rule, loans, history, reservations, fines, today, config } = overview;
  const ready = reservations.filter((r) => r.status === "ready");
  const waiting = reservations.filter((r) => r.status === "pending");
  const pendingFines = fines.filter((f) => f.status === "pending");
  const reservedIds = new Set(reservations.map((r) => r.bookId));
  const borrowedIds = new Set(loans.map((l) => l.bookId));
  const canBorrow = person.eligible && member?.status !== "blocked";

  return (
    <div className="mx-auto max-w-5xl space-y-6">
      <PageHeader
        title="My library"
        description={`${person.name} · ${person.code} · up to ${rule.maxBooks} book${rule.maxBooks === 1 ? "" : "s"} for ${rule.loanDays} days`}
        backHref={isStaffDesk ? "/library" : undefined}
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      {!person.eligible ? (
        <p className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-800">
          {person.kind === "student"
            ? "You have no active enrollment, so you cannot borrow or reserve books. Contact the office."
            : "Your staff record is not active, so you cannot borrow or reserve books."}
        </p>
      ) : member?.status === "blocked" ? (
        <p className="rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
          Your library membership is blocked. Please see the librarian.
        </p>
      ) : null}

      {ready.length > 0 ? (
        <section className="rounded-xl border border-emerald-200 bg-emerald-50 p-5">
          <h2 className="text-sm font-semibold text-emerald-900">Ready to collect</h2>
          <ul className="mt-2 space-y-2 text-sm text-emerald-900">
            {ready.map((r) => (
              <li key={r.reservationId} className="flex flex-wrap items-center justify-between gap-2">
                <span>
                  <strong>{r.title}</strong> is held for you at the desk until{" "}
                  {r.expiresOn ? formatIndiaDate(r.expiresOn) : "—"}.
                </span>
                <form action={cancelMyReservationAction}>
                  <input type="hidden" name="reservationId" value={r.reservationId} />
                  <button type="submit" className={dangerBtn}>
                    I don&apos;t need it
                  </button>
                </form>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">
          On loan ({loans.length} of {rule.maxBooks})
        </h2>
        {loans.length === 0 ? (
          <p className="rounded-xl border border-slate-200 bg-white p-4 text-sm text-slate-500">
            You have no books on loan.
          </p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className={theadRow}>
                  <th className="px-4 py-3">Book</th>
                  <th className="px-4 py-3">Issued</th>
                  <th className="px-4 py-3">Due back</th>
                  <th className="px-4 py-3 text-right">Renew</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {loans.map((l) => {
                  const canRenew = l.daysOverdue === 0 && l.renewCount < rule.maxRenewals;
                  return (
                    <tr key={l.issueId}>
                      <td className="px-4 py-3">
                        <div className="font-medium text-slate-900">{l.title}</div>
                        <div className="text-xs text-slate-500">
                          {l.author ? `${l.author} · ` : ""}
                          {l.accessionNo}
                        </div>
                      </td>
                      <td className="px-4 py-3">{formatIndiaDate(l.issuedOn)}</td>
                      <td className="px-4 py-3">
                        <DueDate dueOn={l.dueOn} daysOverdue={l.daysOverdue} today={today} />
                      </td>
                      <td className="px-4 py-3 text-right">
                        {canRenew ? (
                          <form action={renewMyLoanAction}>
                            <input type="hidden" name="issueId" value={l.issueId} />
                            <button type="submit" className={secondaryBtn}>
                              Renew ({rule.maxRenewals - l.renewCount} left)
                            </button>
                          </form>
                        ) : (
                          <span className="text-xs text-slate-500">
                            {l.daysOverdue > 0 ? "Return it to the desk" : "No renewals left"}
                          </span>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
        {loans.some((l) => l.daysOverdue > 0) && config.finePerDay > 0 && person.kind === "student" ? (
          <p className="mt-2 text-xs text-red-700">
            Overdue books are fined {formatRupees(config.finePerDay)} a day. The fine is added to your fee invoice when
            you return the book.
          </p>
        ) : null}
      </section>

      {waiting.length > 0 ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Reservations</h2>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
            {waiting.map((r) => (
              <li key={r.reservationId} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                <div>
                  <div className="font-medium text-slate-900">{r.title}</div>
                  <div className="mt-1 flex items-center gap-2 text-xs text-slate-500">
                    <ReservationBadge status={r.status} />
                    Reserved {formatIndiaDate(r.reservedOn)}
                    {r.queuePosition ? ` · you are #${r.queuePosition} in the queue` : ""}
                  </div>
                </div>
                <form action={cancelMyReservationAction}>
                  <input type="hidden" name="reservationId" value={r.reservationId} />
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
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Fines</h2>
          {pendingFines.length > 0 ? (
            <p className="mb-2 text-xs text-slate-500">
              Fines marked “Not billed” will appear on your fee invoice once the office adds them.
            </p>
          ) : null}
          <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full min-w-[600px] text-sm">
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
                    <td className="px-4 py-3">{f.title}</td>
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
          {fines.some((f) => f.status === "invoiced") ? (
            <p className="mt-2 text-xs text-slate-500">
              Billed fines are paid with your fees.{" "}
              <Link href="/fees/my" className="text-teal-700 underline">
                View fees
              </Link>
            </p>
          ) : null}
        </section>
      ) : null}

      {readingLists.length > 0 ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Reading lists for your courses this year</h2>
          <div className="space-y-3">
            {readingLists.map((c) => (
              <details key={c.courseId} className="rounded-xl border border-slate-200 bg-white" open={readingLists.length <= 3}>
                <summary className="cursor-pointer px-4 py-3 text-sm font-medium text-slate-900">
                  {c.code} · {c.title}{" "}
                  <span className="text-xs font-normal text-slate-500">
                    {c.books.filter((b) => b.kind === "required").length} required · {c.books.filter((b) => b.kind === "recommended").length}{" "}
                    recommended
                  </span>
                </summary>
                <ul className="divide-y divide-slate-100 border-t border-slate-100">
                  {c.books.map((b) => (
                    <li key={b.entryId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 text-sm">
                      <span>
                        <span className="font-medium text-slate-900">{b.title}</span>{" "}
                        <span className="text-xs text-slate-500">
                          {[b.author, b.edition ? `${b.edition} ed.` : null].filter(Boolean).join(" · ")}
                          {b.note ? ` · ${b.note}` : ""}
                        </span>{" "}
                        {b.kind === "required" ? <Badge color="sky">Required</Badge> : null}
                      </span>
                      <span className="flex items-center gap-2">
                        {b.onLoanToMe ? (
                          <Badge color="sky">On loan to you</Badge>
                        ) : b.reservedByMe ? (
                          <Badge color="amber">Reserved</Badge>
                        ) : b.availableCopies > 0 ? (
                          <Badge color="green">{b.availableCopies} on the shelf</Badge>
                        ) : b.totalCopies === 0 ? (
                          <Badge color="slate">No copies yet</Badge>
                        ) : (
                          <>
                            <span className="text-xs text-slate-500">None on the shelf</span>
                            {canBorrow ? (
                              <form action={reserveBookAction}>
                                <input type="hidden" name="bookId" value={b.bookId} />
                                <input type="hidden" name="returnTo" value={path} />
                                <button type="submit" className={secondaryBtn}>
                                  Reserve
                                </button>
                              </form>
                            ) : null}
                          </>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              </details>
            ))}
          </div>
        </section>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-5">
        <h2 className="text-sm font-semibold text-slate-900">Search the catalog</h2>
        <form method="get" className="mt-3 flex flex-wrap items-end gap-3">
          <input
            name="q"
            defaultValue={q}
            placeholder="Title, author, publisher or ISBN"
            className={`${inputCls} min-w-[240px] flex-1`}
          />
          <select name="categoryId" defaultValue={categoryId ?? ""} className={`${inputCls} w-auto`}>
            <option value="">All categories</option>
            {categories.map((c) => (
              <option key={c.categoryId} value={c.categoryId}>
                {c.name}
              </option>
            ))}
          </select>
          <button type="submit" className={primaryBtn}>
            Search
          </button>
        </form>

        {searching ? (
          results.items.length === 0 ? (
            <p className="mt-4 text-sm text-slate-500">No books match.</p>
          ) : (
            <>
              <ul className="mt-4 divide-y divide-slate-100 text-sm">
                {results.items.map((b) => {
                  const mineOnLoan = borrowedIds.has(b.bookId);
                  const reserved = reservedIds.has(b.bookId);
                  return (
                    <li key={b.bookId} className="flex flex-wrap items-center justify-between gap-3 py-3">
                      <div>
                        <div className="font-medium text-slate-900">{b.title}</div>
                        <div className="text-xs text-slate-500">
                          {[b.author, b.edition ? `${b.edition} ed.` : null, b.categoryName].filter(Boolean).join(" · ")}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {mineOnLoan ? (
                          <Badge color="sky">On loan to you</Badge>
                        ) : reserved ? (
                          <Badge color="amber">Reserved</Badge>
                        ) : b.availableCopies > 0 ? (
                          <Badge color="green">
                            {b.availableCopies} on the shelf{b.racks ? ` · ${b.racks}` : ""}
                          </Badge>
                        ) : b.loanableCopies === 0 ? (
                          <Badge color="slate">{b.referenceCopies > 0 ? "Reference only" : "Not available"}</Badge>
                        ) : (
                          <>
                            <span className="text-xs text-slate-500">
                              All {b.loanableCopies} out{b.waiting ? ` · ${b.waiting} waiting` : ""}
                            </span>
                            {canBorrow ? (
                              <form action={reserveBookAction}>
                                <input type="hidden" name="bookId" value={b.bookId} />
                                <input type="hidden" name="returnTo" value={path} />
                                <button type="submit" className={secondaryBtn}>
                                  Reserve
                                </button>
                              </form>
                            ) : null}
                          </>
                        )}
                      </div>
                    </li>
                  );
                })}
              </ul>
              {results.total > PAGE_SIZE ? (
                <div className="mt-3 flex items-center justify-between text-xs text-slate-500">
                  <span>
                    {(page - 1) * PAGE_SIZE + 1}–{Math.min(page * PAGE_SIZE, results.total)} of {results.total}
                  </span>
                  <span className="flex gap-2">
                    {page > 1 ? (
                      <Link href={pageHref(page - 1)} className={secondaryBtn}>
                        Previous
                      </Link>
                    ) : null}
                    {page * PAGE_SIZE < results.total ? (
                      <Link href={pageHref(page + 1)} className={secondaryBtn}>
                        Next
                      </Link>
                    ) : null}
                  </span>
                </div>
              ) : null}
            </>
          )
        ) : (
          <p className="mt-3 text-xs text-slate-500">
            Books on the shelf can be collected at the desk. When every copy is out you can reserve one, up to{" "}
            {config.maxReservations} at a time; a returned copy is held for you for {config.holdDays} day
            {config.holdDays === 1 ? "" : "s"}.
          </p>
        )}
      </section>

      {history.length > 0 ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Borrowing history</h2>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white text-sm">
            {history.map((h) => (
              <li key={h.issueId} className="flex flex-wrap justify-between gap-2 px-4 py-2">
                <span>{h.title}</span>
                <span className="text-slate-500">
                  {formatIndiaDate(h.issuedOn)} →{" "}
                  {h.status === "lost" ? "reported lost" : h.returnedOn ? formatIndiaDate(h.returnedOn) : "—"}
                </span>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </div>
  );
}
