"use client";

import { type ReactNode, useLayoutEffect, useRef } from "react";

import { usePaper } from "@/components/print/use-paper";
import { largestThatFits, pageOf } from "@/lib/paper-rules";

import f from "./form.module.css";

/** The margin of the page on every side. */
const MARGIN_MM = 7;
/** Left free at the bottom, so nothing slips onto a second page. */
const SPARE_MM = 3;

/**
 * The docbooks, one page each. On A4 they are as the college's form; on other paper everything
 * grows (or shrinks) as far as the fullest one still fits its page, then the rows get taller.
 */
export function DocbookSheets({ children }: { children: ReactNode }) {
  const paper = usePaper("docbook");
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const stack = ref.current;
    if (!stack) return;
    const set = (scale: number, tall: number) => {
      stack.style.setProperty("--scale", String(scale));
      stack.style.setProperty("--tall", String(tall));
    };
    const fit = () => {
      if (paper.id === "a4") return set(1, 1);
      const page = pageOf("docbook", paper);
      const shape = (page.height - 2 * MARGIN_MM - SPARE_MM) / (page.width - 2 * MARGIN_MM);
      const sheets = [...stack.children] as HTMLElement[];
      const fits = () =>
        sheets.every((x) => {
          const box = x.getBoundingClientRect();
          return box.height <= shape * box.width && x.scrollWidth <= x.clientWidth;
        });
      stack.dataset.measuring = "";
      const scale = largestThatFits(0.4, 4, 0.01, (n) => (set(n, 1), fits()));
      const tall = largestThatFits(1, 4, 0.02, (n) => (set(scale, n), fits()));
      set(scale, tall);
      delete stack.dataset.measuring;
    };
    fit();
    // Letters of another width until the college's font is there.
    let gone = false;
    if (document.fonts.status !== "loaded") void document.fonts.ready.then(() => (gone ? undefined : fit()));
    return () => {
      gone = true;
    };
  }, [paper]);
  return (
    <div ref={ref} className={f.stack}>
      {children}
    </div>
  );
}
