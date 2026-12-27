import Link from "next/link";

import { cn } from "@/lib/utils";

function buildHref(
  pathname: string,
  page: number,
  query: Record<string, string>,
): string {
  const sp = new URLSearchParams(query);
  if (page > 1) sp.set("page", String(page));
  else sp.delete("page");
  const qs = sp.toString();
  return qs ? `${pathname}?${qs}` : pathname;
}

function pageNumbers(page: number, totalPages: number): Array<number | "ellipsis"> {
  const pages: Array<number | "ellipsis"> = [];
  const start = Math.max(1, page - 2);
  const end = Math.min(totalPages, page + 2);
  if (start > 1) pages.push(1);
  if (start > 2) pages.push("ellipsis");
  for (let i = start; i <= end; i++) pages.push(i);
  if (end < totalPages - 1) pages.push("ellipsis");
  if (end < totalPages) pages.push(totalPages);
  return pages;
}

export function Pagination({
  pathname,
  page,
  totalPages,
  query = {},
}: {
  pathname: string;
  page: number;
  totalPages: number;
  query?: Record<string, string>;
}) {
  if (totalPages <= 1) return null;

  const baseLink = "rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors";
  const disabledLink = "border border-slate-200 text-slate-300";

  return (
    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 px-4 py-3">
      <span className="text-xs text-slate-500">
        Page {page} of {totalPages}
      </span>
      <div className="flex items-center gap-1">
        {page > 1 ? (
          <Link
            href={buildHref(pathname, page - 1, query)}
            className={cn(baseLink, "border border-slate-200 text-slate-600 hover:bg-slate-50")}
          >
            Prev
          </Link>
        ) : (
          <span className={cn(baseLink, disabledLink)}>Prev</span>
        )}

        {pageNumbers(page, totalPages).map((p, i) =>
          p === "ellipsis" ? (
            <span key={`e${i}`} className="px-1.5 text-xs text-slate-400">
              …
            </span>
          ) : (
            <Link
              key={p}
              href={buildHref(pathname, p, query)}
              className={cn(
                baseLink,
                p === page ? "bg-teal-600 text-white" : "text-slate-600 hover:bg-slate-100",
              )}
            >
              {p}
            </Link>
          ),
        )}

        {page < totalPages ? (
          <Link
            href={buildHref(pathname, page + 1, query)}
            className={cn(baseLink, "border border-slate-200 text-slate-600 hover:bg-slate-50")}
          >
            Next
          </Link>
        ) : (
          <span className={cn(baseLink, disabledLink)}>Next</span>
        )}
      </div>
    </div>
  );
}
