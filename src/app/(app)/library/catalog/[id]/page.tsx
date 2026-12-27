import Link from "next/link";
import { notFound } from "next/navigation";

import { BookFields } from "@/components/library/book-fields";
import {
  CopyStatusBadge,
  ReservationBadge,
  dangerBtn,
  inputCls,
  labelCls,
  primaryBtn,
  secondaryBtn,
  theadRow,
} from "@/components/library/library-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getBookDetail, listCategories, listCourseOptions } from "@/lib/library";
import { getBookReadingLists } from "@/lib/library-ops";
import { READING_KIND_LABELS } from "@/lib/library-ops-rules";
import { COPY_STATUS_LABELS, MANUAL_COPY_STATUSES, formatRupees } from "@/lib/library-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

import {
  addCopiesAction,
  staffCancelReservationAction,
  toggleBookAction,
  updateBookAction,
  updateCopyAction,
} from "../../actions";
import { removeReadingListAction, saveReadingListAction } from "../../ops-actions";

export const dynamic = "force-dynamic";

export default async function BookDetailPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission(["library.catalog.view", "library.catalog.manage"]);
  const { id } = await params;
  const sp = await searchParams;
  const bookId = Number(id);
  if (!Number.isInteger(bookId) || bookId <= 0) notFound();
  const detail = await getBookDetail(bookId);
  if (!detail) notFound();
  const { book: b, copies, reservations } = detail;
  const canManage = hasPermission(session, "library.catalog.manage");
  const canDesk = hasPermission(session, "library.circulation.manage");
  const [categories, courses, readingLists] = await Promise.all([
    canManage ? listCategories(true) : Promise.resolve([]),
    canManage ? listCourseOptions() : Promise.resolve([]),
    getBookReadingLists(bookId),
  ]);
  const path = `/library/catalog/${bookId}`;
  const meta = [b.author, b.edition ? `${b.edition} edition` : null, b.publisher, b.publicationYear].filter(Boolean).join(" · ");

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader title={b.title} description={meta || undefined} backHref="/library/catalog" />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="grid grid-cols-1 gap-4 rounded-xl border border-slate-200 bg-white p-5 text-sm sm:grid-cols-4">
        <Info label="Category">{b.categoryName}</Info>
        <Info label="Course">{b.courseCode ? `${b.courseCode} ${b.courseTitle}` : "—"}</Info>
        <Info label="ISBN">{b.isbn ?? "—"}</Info>
        <Info label="Call number">{b.callNo ?? "—"}</Info>
        {b.isActive !== 1 ? (
          <div className="sm:col-span-4 text-amber-700">This title is withdrawn from the catalog and cannot be borrowed.</div>
        ) : null}
      </div>

      <section>
        <h2 className="mb-2 text-sm font-semibold text-slate-900">Copies ({copies.length})</h2>
        <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
          <table className="w-full min-w-[820px] text-sm">
            <thead>
              <tr className={theadRow}>
                <th className="px-4 py-3">Accession no.</th>
                <th className="px-4 py-3">Rack</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Borrower / hold</th>
                <th className="px-4 py-3">Price</th>
                {canManage ? <th className="px-4 py-3 text-right">Edit</th> : null}
              </tr>
            </thead>
            <tbody>
              {copies.length === 0 ? (
                <tr>
                  <td colSpan={canManage ? 6 : 5} className="px-4 py-8 text-center text-slate-400">
                    No copies yet.
                  </td>
                </tr>
              ) : (
                copies.map((c) => (
                  <tr key={c.copyId} className="border-b border-slate-100 align-top last:border-0">
                    <td className="px-4 py-3 font-medium text-slate-900">
                      {c.accessionNo}
                      {c.isReference ? <div className="text-xs font-normal text-slate-500">Reference only</div> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{c.rackLocation ?? "—"}</td>
                    <td className="px-4 py-3">
                      <CopyStatusBadge status={c.status} />
                      {c.remarks ? <div className="mt-1 text-xs text-slate-500">{c.remarks}</div> : null}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">
                      {c.borrowerName ? (
                        <>
                          {canDesk ? (
                            <Link href={`/library/circulation?user=${c.borrowerUserId}`} className="hover:text-teal-700">
                              {c.borrowerName}
                            </Link>
                          ) : (
                            c.borrowerName
                          )}
                          <div>due {formatIndiaDate(c.dueOn)}</div>
                        </>
                      ) : c.holdFor ? (
                        <>
                          Held for {c.holdFor}
                          <div>until {formatIndiaDate(c.holdExpires)}</div>
                        </>
                      ) : (
                        "—"
                      )}
                    </td>
                    <td className="px-4 py-3 text-xs text-slate-600">{c.price ? formatRupees(c.price) : "—"}</td>
                    {canManage ? (
                      <td className="px-4 py-3 text-right">
                        <details className="inline-block text-left">
                          <summary className="cursor-pointer text-xs font-medium text-teal-700">Edit</summary>
                          <form action={updateCopyAction} className="mt-2 grid w-64 gap-2">
                            <input type="hidden" name="copyId" value={c.copyId} />
                            <input type="hidden" name="returnTo" value={path} />
                            <label className={labelCls}>
                              Status
                              <select name="status" defaultValue={c.status} className={inputCls}>
                                {(c.status === "issued" || c.status === "on_hold"
                                  ? [c.status]
                                  : [...MANUAL_COPY_STATUSES]
                                ).map((s) => (
                                  <option key={s} value={s}>
                                    {COPY_STATUS_LABELS[s as keyof typeof COPY_STATUS_LABELS]}
                                  </option>
                                ))}
                              </select>
                            </label>
                            <label className={labelCls}>
                              Rack
                              <input name="rackLocation" maxLength={100} defaultValue={c.rackLocation ?? ""} className={inputCls} />
                            </label>
                            <label className={labelCls}>
                              Price (₹)
                              <input name="price" type="number" min="0" step="0.01" defaultValue={c.price ?? ""} className={inputCls} />
                            </label>
                            <label className={labelCls}>
                              Remarks
                              <input name="remarks" maxLength={255} defaultValue={c.remarks ?? ""} className={inputCls} />
                            </label>
                            <label className="flex items-center gap-2 text-xs text-slate-700">
                              <input type="checkbox" name="isReference" defaultChecked={c.isReference === 1} className="h-4 w-4 rounded border-slate-300" />
                              Reference only (not for loan)
                            </label>
                            <button type="submit" className={secondaryBtn}>
                              Save copy
                            </button>
                          </form>
                        </details>
                      </td>
                    ) : null}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </section>

      {reservations.length > 0 ? (
        <section>
          <h2 className="mb-2 text-sm font-semibold text-slate-900">Reservations</h2>
          <ul className="divide-y divide-slate-100 rounded-xl border border-slate-200 bg-white">
            {reservations.map((r) => (
              <li key={r.reservationId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <div>
                  <span className="font-medium text-slate-900">{r.memberName}</span>{" "}
                  <span className="text-xs text-slate-500">
                    reserved {formatIndiaDate(r.reservedOn)}
                    {r.queuePosition ? ` · #${r.queuePosition} in queue` : ""}
                    {r.status === "ready" ? ` · copy ${r.accessionNo} held until ${formatIndiaDate(r.expiresOn)}` : ""}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <ReservationBadge status={r.status} />
                  {canDesk ? (
                    <form action={staffCancelReservationAction}>
                      <input type="hidden" name="reservationId" value={r.reservationId} />
                      <input type="hidden" name="returnTo" value={path} />
                      <button type="submit" className={dangerBtn}>
                        Cancel
                      </button>
                    </form>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      <section className="rounded-xl border border-slate-200 bg-white p-4">
        <h2 className="text-sm font-semibold text-slate-900">Reading lists</h2>
        {readingLists.length === 0 ? (
          <p className="mt-1 text-xs text-slate-500">Not on any course reading list.</p>
        ) : (
          <ul className="mt-2 divide-y divide-slate-100 text-sm">
            {readingLists.map((r) => (
              <li key={r.entryId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                <span>
                  <Link href={`/library/reading-lists?course=${r.courseId}`} className="font-medium text-teal-700 hover:underline">
                    {r.code} · {r.title}
                  </Link>{" "}
                  <span className={`text-xs ${r.kind === "required" ? "font-semibold text-slate-900" : "text-slate-500"}`}>
                    {READING_KIND_LABELS[r.kind]}
                  </span>
                  {r.note ? <span className="ml-1 text-xs text-slate-500">· {r.note}</span> : null}
                </span>
                {canManage ? (
                  <form action={removeReadingListAction}>
                    <input type="hidden" name="entryId" value={r.entryId} />
                    <input type="hidden" name="returnTo" value={path} />
                    <button type="submit" className={dangerBtn}>
                      Remove
                    </button>
                  </form>
                ) : null}
              </li>
            ))}
          </ul>
        )}
        {canManage && b.isActive ? (
          <form action={saveReadingListAction} className="mt-3 flex flex-wrap items-end gap-2 border-t border-slate-100 pt-3">
            <input type="hidden" name="bookId" value={bookId} />
            <input type="hidden" name="returnTo" value={path} />
            <label className="min-w-64 flex-1 space-y-1">
              <span className={labelCls}>Add to a course&apos;s reading list</span>
              <select name="courseId" required defaultValue="" className={inputCls}>
                <option value="" disabled>
                  Choose a course
                </option>
                {courses.map((c) => (
                  <option key={c.courseId} value={c.courseId}>
                    {c.code} · {c.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1">
              <span className={labelCls}>As</span>
              <select name="kind" defaultValue="required" className={inputCls}>
                <option value="required">Required</option>
                <option value="recommended">Recommended</option>
              </select>
            </label>
            <label className="space-y-1">
              <span className={labelCls}>Note (optional)</span>
              <input name="note" maxLength={255} placeholder="e.g. chapters 3–7" className={inputCls} />
            </label>
            <button type="submit" className={secondaryBtn}>
              Add
            </button>
          </form>
        ) : null}
      </section>

      {canManage ? (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          <details className="rounded-xl border border-slate-200 bg-white p-4" open={copies.length === 0}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">Add copies</summary>
            <form action={addCopiesAction} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input type="hidden" name="bookId" value={bookId} />
              <div>
                <label htmlFor="startAccession" className={labelCls}>
                  First accession no.
                </label>
                <input id="startAccession" name="startAccession" required maxLength={100} placeholder="e.g. LIB-0101" className={inputCls} />
              </div>
              <div>
                <label htmlFor="count" className={labelCls}>
                  Number of copies
                </label>
                <input id="count" name="count" type="number" min="1" max="200" defaultValue="1" className={inputCls} />
              </div>
              <div>
                <label htmlFor="rackLocation" className={labelCls}>
                  Rack
                </label>
                <input id="rackLocation" name="rackLocation" maxLength={100} className={inputCls} />
              </div>
              <div>
                <label htmlFor="price" className={labelCls}>
                  Price per copy (₹)
                </label>
                <input id="price" name="price" type="number" min="0" step="0.01" className={inputCls} />
              </div>
              <div>
                <label htmlFor="acquiredOn" className={labelCls}>
                  Acquired on
                </label>
                <input id="acquiredOn" name="acquiredOn" type="date" className={inputCls} />
              </div>
              <label className="flex items-center gap-2 self-end text-sm text-slate-700">
                <input type="checkbox" name="isReference" className="h-4 w-4 rounded border-slate-300" />
                Reference only
              </label>
              <p className="text-xs text-slate-500 sm:col-span-2">
                For several copies the numbers continue from the first one (LIB-0101, LIB-0102, …). New copies go to the
                first waiting reservation, if any.
              </p>
              <div className="sm:col-span-2">
                <button type="submit" className={primaryBtn}>
                  Add copies
                </button>
              </div>
            </form>
          </details>

          <details className="rounded-xl border border-slate-200 bg-white p-4">
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">Edit book details</summary>
            <form action={updateBookAction} className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
              <input type="hidden" name="bookId" value={bookId} />
              <BookFields categories={categories} courses={courses} values={b} />
              <div className="sm:col-span-2">
                <button type="submit" className={secondaryBtn}>
                  Save details
                </button>
              </div>
            </form>
            <form action={toggleBookAction} className="mt-4 border-t border-slate-100 pt-3">
              <input type="hidden" name="bookId" value={bookId} />
              <input type="hidden" name="active" value={b.isActive === 1 ? "0" : "1"} />
              <button type="submit" className={b.isActive === 1 ? dangerBtn : secondaryBtn}>
                {b.isActive === 1 ? "Withdraw title from catalog" : "Restore title to catalog"}
              </button>
            </form>
          </details>
        </div>
      ) : null}
    </div>
  );
}

function Info({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <div className="text-xs font-medium text-slate-500">{label}</div>
      <div className="mt-0.5 text-slate-900">{children}</div>
    </div>
  );
}
