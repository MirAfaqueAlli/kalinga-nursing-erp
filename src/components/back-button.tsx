"use client";

import { ArrowLeft } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

import s from "@/components/sky/sky.module.css";
import { backTarget, pathOf, visit, withoutMessage, type Arrival } from "@/lib/back-rules";

const KEY = "erp.visited";
type Visited = { userId: number; pages: string[] };

function read(): Visited | null {
  try {
    const v = JSON.parse(sessionStorage.getItem(KEY) ?? "null") as Visited | null;
    return v && Array.isArray(v.pages) ? v : null;
  } catch {
    return null;
  }
}

/** How the next page is being reached; "link" unless something says otherwise. */
let arriving: Arrival = "link";

/** Remembers the pages visited in this browser tab. Sits once in the app's layout. */
export function VisitedPages({ userId }: { userId: number }) {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  useEffect(() => {
    const onPop = () => {
      // A jump within the page shown isn't an arrival.
      if (pathOf(window.location.pathname) !== pathOf(read()?.pages.at(-1) ?? "/")) arriving = "browser";
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);
  useEffect(() => {
    const before = read();
    // Someone else signing in on this computer starts afresh.
    const pages = before?.userId === userId ? before.pages : [];
    // A page already loaded is shown during the popstate event itself, before the listener above has run.
    const how = arriving === "link" && window.event?.type === "popstate" ? "browser" : arriving;
    const next: Visited = { userId, pages: visit(pages, search ? `${pathname}?${search}` : pathname, how) };
    arriving = "link";
    try {
      sessionStorage.setItem(KEY, JSON.stringify(next));
    } catch {
      // Without storage the arrow goes one level up.
    }
  }, [pathname, search, userId]);
  return null;
}

/** The round arrow beside a page's title: to the page one was on before, else one level up (`href`). */
export function BackButton({ href }: { href: string }) {
  const router = useRouter();
  return (
    <Link
      href={href}
      className={s.back}
      aria-label="Back"
      title="Back"
      onClick={(e) => {
        if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
        e.preventDefault();
        const here = withoutMessage(`${window.location.pathname}${window.location.search}`);
        arriving = "arrow";
        router.push(backTarget(read()?.pages ?? [], here, href));
      }}
    >
      <ArrowLeft size={18} aria-hidden />
    </Link>
  );
}
