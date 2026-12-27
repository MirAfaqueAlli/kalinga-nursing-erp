import Link from "next/link";

import { Badge, dangerBtn, inputCls, labelCls, secondaryBtn, theadRow } from "@/components/library/library-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getReadingList, listReadingListCourses, searchBooksForList } from "@/lib/library-ops";
import { READING_KIND_LABELS } from "@/lib/library-ops-rules";

import { removeReadingListAction, saveReadingListAction } from "../ops-actions";

export const dynamic = "force-dynamic";

export default async function ReadingListsPage({
  searchParams,
}: {
  searchParams: Promise<{ course?: string; q?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission(["library.catalog.view", "library.catalog.manage"]);
  const canManage = hasPermission(session, "library.catalog.manage");
  const sp = await searchParams;
  const courseId = Number(sp.course) || 0;
  const q = (sp.q ?? "").trim();

  const courses = await listReadingListCourses();
  const selected = courses.find((c) => c.courseId === courseId) ?? null;
  const [entries, matches] = await Promise.all([
    selected ? getReadingList(selected.courseId) : Promise.resolve([]),
    selected && canManage && q ? searchBooksForList(q) : Promise.resolve([]),
  ]);
  const listed = new Set(entries.map((e) => e.bookId));
  const path = selected ? `/library/reading-lists?course=${selected.courseId}` : "/library/reading-lists";

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title="Reading lists"
        description="Required and recommended books for each course. Students see the lists for their current year under My Library."
        backHref="/library"
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[18rem_1fr]">
        <nav className="max-h-[70vh] overflow-y-auto rounded-xl border border-slate-200 bg-white">
          <ul className="divide-y divide-slate-100 text-sm">
            {courses.map((c) => (
              <li key={c.courseId}>
                <Link
                  href={`/library/reading-lists?course=${c.courseId}`}
                  className={`block px-4 py-2.5 hover:bg-slate-50 ${c.courseId === selected?.courseId ? "bg-teal-50 font-semibold text-teal-800" : "text-slate-700"}`}
                >
                  <span className="block truncate">
                    {c.code} · {c.title}
                  </span>
                  <span className="text-xs font-normal text-slate-500">
                    {c.required + c.recommended === 0 ? "No books yet" : `${c.required} required · ${c.recommended} recommended`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </nav>

        {selected ? (
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-slate-900">
              {selected.code} · {selected.title}
            </h2>
            <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
              <table className="w-full text-sm">
                <thead>
                  <tr className={theadRow}>
                    <th className="px-4 py-3">Book</th>
                    <th className="px-4 py-3">List</th>
                    <th className="px-4 py-3 text-right">On shelf / copies</th>
                    {canManage ? <th className="px-4 py-3" /> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {entries.length === 0 ? (
                    <tr>
                      <td colSpan={canManage ? 4 : 3} className="px-4 py-8 text-center text-slate-400">
                        No books on this course&apos;s reading list yet.
                      </td>
                    </tr>
                  ) : (
                    entries.map((e) => (
                      <tr key={e.entryId}>
                        <td className="px-4 py-3">
                          <Link href={`/library/catalog/${e.bookId}`} className="font-medium text-teal-700 hover:underline">
                            {e.title}
                          </Link>
                          <div className="text-xs text-slate-500">
                            {[e.author, e.edition ? `${e.edition} ed.` : null].filter(Boolean).join(" · ")}
                            {e.note ? ` · ${e.note}` : ""}
                            {!e.bookActive ? " · withdrawn" : ""}
                          </div>
                        </td>
                        <td className="px-4 py-3">
                          {canManage ? (
                            <form action={saveReadingListAction} className="flex items-center gap-1">
                              <input type="hidden" name="courseId" value={selected.courseId} />
                              <input type="hidden" name="bookId" value={e.bookId} />
                              <input type="hidden" name="note" value={e.note ?? ""} />
                              <input type="hidden" name="returnTo" value={path} />
                              <select name="kind" defaultValue={e.kind} className="rounded-md border border-slate-300 px-2 py-1 text-xs">
                                <option value="required">Required</option>
                                <option value="recommended">Recommended</option>
                              </select>
                              <button type="submit" className={secondaryBtn}>
                                Save
                              </button>
                            </form>
                          ) : (
                            <Badge color={e.kind === "required" ? "sky" : "slate"}>{READING_KIND_LABELS[e.kind]}</Badge>
                          )}
                        </td>
                        <td className={`px-4 py-3 text-right ${e.availableCopies === 0 ? "font-semibold text-amber-700" : ""}`}>
                          {e.availableCopies} / {e.totalCopies}
                        </td>
                        {canManage ? (
                          <td className="px-4 py-3 text-right">
                            <form action={removeReadingListAction}>
                              <input type="hidden" name="entryId" value={e.entryId} />
                              <input type="hidden" name="returnTo" value={path} />
                              <button type="submit" className={dangerBtn}>
                                Remove
                              </button>
                            </form>
                          </td>
                        ) : null}
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {canManage ? (
              <div className="space-y-3 rounded-xl border border-slate-200 bg-white p-4">
                <form method="get" className="flex flex-wrap items-end gap-2">
                  <input type="hidden" name="course" value={selected.courseId} />
                  <label className="min-w-64 flex-1 space-y-1">
                    <span className={labelCls}>Add a book: search title, author or ISBN</span>
                    <input name="q" defaultValue={q} minLength={2} required className={inputCls} />
                  </label>
                  <button type="submit" className={secondaryBtn}>
                    Search
                  </button>
                </form>
                {q ? (
                  matches.length === 0 ? (
                    <p className="text-sm text-slate-500">No books match “{q}”. Add the book to the catalog first.</p>
                  ) : (
                    <ul className="divide-y divide-slate-100 text-sm">
                      {matches.map((m) => (
                        <li key={m.bookId} className="flex flex-wrap items-center justify-between gap-2 py-2">
                          <span>
                            <span className="font-medium text-slate-900">{m.title}</span>{" "}
                            <span className="text-xs text-slate-500">{[m.author, m.edition ? `${m.edition} ed.` : null].filter(Boolean).join(" · ")}</span>
                          </span>
                          {listed.has(m.bookId) ? (
                            <span className="text-xs text-slate-500">Already listed</span>
                          ) : (
                            <form action={saveReadingListAction} className="flex items-center gap-1">
                              <input type="hidden" name="courseId" value={selected.courseId} />
                              <input type="hidden" name="bookId" value={m.bookId} />
                              <input type="hidden" name="returnTo" value={path} />
                              <select name="kind" defaultValue="required" className="rounded-md border border-slate-300 px-2 py-1 text-xs">
                                <option value="required">Required</option>
                                <option value="recommended">Recommended</option>
                              </select>
                              <input name="note" maxLength={255} placeholder="Note" className="w-32 rounded-md border border-slate-300 px-2 py-1 text-xs" />
                              <button type="submit" className={secondaryBtn}>
                                Add
                              </button>
                            </form>
                          )}
                        </li>
                      ))}
                    </ul>
                  )
                ) : null}
              </div>
            ) : null}
          </section>
        ) : (
          <p className="rounded-xl border border-slate-200 bg-white p-6 text-sm text-slate-500">
            Choose a course to see or edit its reading list.
          </p>
        )}
      </div>
    </div>
  );
}
