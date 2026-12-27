"use client";

import { Menu, X } from "lucide-react";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";

import { AppSidebar } from "@/components/app-sidebar";

/**
 * The menu button and slide-in menu for phones and tablets, where the sidebar
 * is hidden. Closes on navigation, on the backdrop and on Escape.
 */
export function MobileNav(props: {
  institutionName?: string | null;
  institutionLogoUrl?: string | null;
  unreadNotices?: number;
}) {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [lastPath, setLastPath] = useState(pathname);
  if (lastPath !== pathname) {
    setLastPath(pathname);
    setOpen(false);
  }

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("keydown", onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = prev;
    };
  }, [open]);

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        aria-label="Open menu"
        aria-expanded={open}
        className="rounded-lg p-2 text-slate-600 hover:bg-slate-100 lg:hidden"
      >
        <Menu className="h-5 w-5" />
      </button>
      {/* Rendered at page level: the header's blur would otherwise trap a fixed overlay inside it. */}
      {open
        ? createPortal(
            <div
              className="fixed inset-0 z-50 flex lg:hidden"
              role="dialog"
              aria-modal="true"
              aria-label="Menu"
            >
              <AppSidebar {...props} variant="drawer" />
              <button
                type="button"
                aria-label="Close menu"
                onClick={() => setOpen(false)}
                className="flex flex-1 items-start justify-end bg-slate-900/50 p-3"
              >
                <X className="h-6 w-6 text-white" />
              </button>
            </div>,
            document.body,
          )
        : null}
    </>
  );
}
