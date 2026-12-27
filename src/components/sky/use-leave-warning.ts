"use client";

import { useEffect } from "react";

/** Leaving with something unsaved asks first: closing the tab, following a link, or choosing something else in a filter. */
export function useLeaveWarning(dirty: boolean, question: string) {
  useEffect(() => {
    if (!dirty) return;
    const unload = (e: BeforeUnloadEvent) => e.preventDefault();
    const click = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (!link || e.ctrlKey || e.metaKey || link.getAttribute("target") === "_blank") return;
      if (!window.confirm(question)) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const submit = (e: SubmitEvent) => {
      const form = e.target as HTMLFormElement;
      if (!form.hasAttribute("data-leaves") || window.confirm(question)) return;
      e.preventDefault();
      e.stopPropagation();
      // The dropdown shows again what is open.
      form.reset();
    };
    window.addEventListener("beforeunload", unload);
    document.addEventListener("click", click, true);
    document.addEventListener("submit", submit, true);
    return () => {
      window.removeEventListener("beforeunload", unload);
      document.removeEventListener("click", click, true);
      document.removeEventListener("submit", submit, true);
    };
  }, [dirty, question]);
}
