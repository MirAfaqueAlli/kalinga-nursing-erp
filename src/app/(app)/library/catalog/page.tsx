import Link from "next/link";

import { BookFields } from "@/components/library/book-fields";
import { inputCls, primaryBtn, secondaryBtn, theadRow } from "@/components/library/library-ui";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { listCategories, listCourseOptions, searchCatalog } from "@/lib/library";

import { createBookAction, saveCategoryAction } from "../actions";

export const dynamic = "force-dynamic";

const PAGE_SIZE = 50;

export default async function CatalogPage({
  searchParams,
}: {
  searchParams: Promise<{
    q?: string;
    categoryId?: string;
    courseId?: string;
    show?: string;
    page?: string;
    error?: string;
    notice?: string;
  }>;
}) {
  const session = await requireAnyPermission(["library.catalog.view", "library.catalog.manage"]);
  const sp = await searchParams;
  const canManage = hasPermission(session, "library.catalog.manage");
  const categoryId = Number(sp.categoryId) || null;
  const courseId = Number(sp.courseId) || null;
  const page = Math.max(1, Number(sp.page) || 1);
  const includeInactive = sp.show === "all";

  const [{ items, total }, categories, courses] = await Promise.all([
    searchCatalog({ q: sp.q, categoryId, courseId, includeInactive, limit: PAGE_SIZE, offset: (page - 1) * PAGE_SIZE }),
    listCategories(true),
    listCourseOptions(),
  ]);
  const activeCategories = categories.filter((c) => c.isActive === 1);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const qs = (p: number) =>
    `/library/catalog?${new URLSearchParams(
      Object.entries({ q: sp.q, categoryId: sp.categoryId, courseId: sp.courseId, show: sp.show, page: String(p) }).filter(
        ([, v]) => v,
      ) as [string, string][],
    ).toString()}`;

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader title="Library Catalog" description={`${total} title${total === 1 ? "" : "s"}`} backHref="/library" />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />

      {canManage ? (
        <div className="mb-6 grid grid-cols-1 gap-4 lg:grid-cols-3">
          <details className="rounded-xl border border-slate-200 bg-white p-4 lg:col-span-2" open={total === 0 && !sp.q}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">Add a book</summary>
            {activeCategories.length === 0 ? (
              <p className="mt-3 text-sm text-amber-700">Add a category first (on the right).</p>
            ) : (
              <form action={createBookAction} className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-2">
                <BookFields categories={activeCategories} courses={courses} />
                <div className="sm:col-span-2">
                  <button type="submit" className={primaryBtn}>
                    Add book
                  </button>
                </div>
              </form>
            )}
          </details>
          <details className="rounded-xl border border-slate-200 bg-white p-4" open={categories.length === 0}>
            <summary className="cursor-pointer text-sm font-semibold text-slate-900">
              Categories ({activeCategories.length})
            </summary>
            <form action={saveCategoryAction} className="mt-3 flex gap-2">
              <input type="hidden" name="returnTo" value="/library/catalog" />
              <input name="name" required minLength={2} maxLength={150} placeholder="e.g. Medical-Surgical Nursing" aria-label="New category" className={inputCls} />
              <button type="submit" className={secondaryBtn}>
                Add
              </button>
            </form>
            <ul className="mt-3 space-y-1">
              {categories.map((c) => (
                <li key={c.categoryId}>
                  <form action={saveCategoryAction} className="flex items-center gap-2">
                    <input type="hidden" name="returnTo" value="/library/catalog" />
                    <input type="hidden" name="categoryId" value={c.categoryId} />
                    <input
                      name="name"
                      defaultValue={c.name}
                      aria-label={`Category ${c.name}`}
                      className="w-full rounded border border-slate-200 px-2 py-1 text-xs"
                    />
                    <select
                      name="isActive"
                      defaultValue={c.isActive === 1 ? "1" : "0"}
                      aria-label={`Status of ${c.name}`}
                      className="rounded border border-slate-200 px-1 py-1 text-xs"
                    >
                      <option value="1">Active</option>
                      <option value="0">Inactive</option>
                    </select>
                    <button type="submit" className="text-xs font-medium text-teal-700 hover:underline">
                      Save
                    </button>
                  </form>
                </li>
              ))}
            </ul>
          </details>
        </div>
      ) : null}

      <form method="GET" className="mb-4 flex flex-wrap gap-2">
        <input
          name="q"
          defaultValue={sp.q ?? ""}
          placeholder="Title, author, publisher, ISBN, call or accession no."
          aria-label="Search the catalog"
          className="w-full max-w-sm rounded-lg border border-slate-300 px-3 py-2 text-sm"
        />
        <select name="categoryId" defaultValue={sp.categoryId ?? ""} aria-label="Category" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
          <option value="">All categories</option>
          {categories.map((c) => (
            <option key={c.categoryId} value={c.categoryId}>
              {c.name}
            </option>
          ))}
        </select>
        <select name="courseId" defaultValue={sp.courseId ?? ""} aria-label="Course" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
          <option value="">Any course</option>
          {courses.map((c) => (
            <option key={c.courseId} value={c.courseId}>
              {c.code} {c.title}
            </option>
          ))}
        </select>
        <select name="show" defaultValue={sp.show ?? ""} aria-label="Withdrawn titles" className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
          <option value="">Current titles</option>
          <option value="all">Include withdrawn</option>
        </select>
        <button type="submit" className="rounded-lg bg-slate-900 px-4 py-2 text-sm font-semibold text-white">
          Search
        </button>
      </form>

      <div className="overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full min-w-[820px] text-sm">
          <thead>
            <tr className={theadRow}>
              <th className="px-4 py-3">Title</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3 text-right">Copies</th>
              <th className="px-4 py-3 text-right">On shelf</th>
              <th className="px-4 py-3 text-right">On loan</th>
              <th className="px-4 py-3 text-right">Waiting</th>
            </tr>
          </thead>
          <tbody>
            {items.length === 0 ? (
              <tr>
                <td colSpan={6} className="px-4 py-8 text-center text-slate-400">
                  {sp.q || categoryId || courseId ? "No books match." : "The catalog is empty."}
                </td>
              </tr>
            ) : (
              items.map((b) => (
                <tr key={b.bookId} className="border-b border-slate-100 last:border-0">
                  <td className="px-4 py-3">
                    <Link href={`/library/catalog/${b.bookId}`} className="font-medium text-slate-900 hover:text-teal-700">
                      {b.title}
                    </Link>
                    {b.isActive !== 1 ? <span className="ml-2 text-xs text-slate-400">(withdrawn)</span> : null}
                    <div className="text-xs text-slate-500">
                      {[b.author, b.edition ? `${b.edition} ed.` : null, b.publisher, b.publicationYear].filter(Boolean).join(" · ")}
                      {b.callNo ? ` · ${b.callNo}` : ""}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-xs text-slate-600">
                    {b.categoryName}
                    {b.courseCode ? <div>{b.courseCode}</div> : null}
                  </td>
                  <td className="px-4 py-3 text-right">{b.totalCopies}</td>
                  <td className="px-4 py-3 text-right">
                    <span className={b.availableCopies > 0 ? "font-medium text-emerald-700" : "text-slate-400"}>
                      {b.availableCopies}
                    </span>
                    {b.referenceCopies > 0 ? <div className="text-xs text-slate-500">+{b.referenceCopies} ref.</div> : null}
                  </td>
                  <td className="px-4 py-3 text-right">{b.onLoan}</td>
                  <td className="px-4 py-3 text-right">{b.waiting || ""}</td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>

      {pages > 1 ? (
        <nav className="mt-4 flex items-center justify-between text-sm" aria-label="Pages">
          {page > 1 ? <Link href={qs(page - 1)} className={secondaryBtn}>← Previous</Link> : <span />}
          <span className="text-slate-600">
            Page {page} of {pages}
          </span>
          {page < pages ? <Link href={qs(page + 1)} className={secondaryBtn}>Next →</Link> : <span />}
        </nav>
      ) : null}
    </div>
  );
}
