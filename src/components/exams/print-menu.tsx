"use client";

import { FileSpreadsheet, Printer } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";

import { sky } from "@/components/sky/kit";

import x from "./exams.module.css";

export type PrintItem = { label: string; href: string; excel?: boolean };

/** What can be printed or saved as an Excel file; a single one is a plain button. */
export function PrintMenu({ items }: { items: PrintItem[] }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const key = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", away);
    document.addEventListener("keydown", key);
    return () => {
      document.removeEventListener("pointerdown", away);
      document.removeEventListener("keydown", key);
    };
  }, [open]);
  if (items.length === 0) return null;
  const entry = (i: PrintItem, className?: string) =>
    i.excel ? (
      // A file, not a page: no client navigation.
      <a key={i.href} href={i.href} download className={className} onClick={() => setOpen(false)}>
        <FileSpreadsheet size={15} aria-hidden /> {i.label}
      </a>
    ) : (
      <Link key={i.href} href={i.href} prefetch={false} className={className}>
        <Printer size={15} aria-hidden /> {i.label}
      </Link>
    );
  if (items.length === 1) return entry(items[0], `${sky.button} ${sky.ghost}`);
  return (
    <div className={sky.more} ref={ref}>
      <button type="button" className={`${sky.button} ${sky.ghost}`} aria-expanded={open} onClick={() => setOpen((v) => !v)}>
        <Printer size={15} aria-hidden /> {items.some((i) => i.excel) ? "Print and Excel" : "Print"}
      </button>
      {open ? <div className={`${sky.moreList} ${x.files}`}>{items.map((i) => entry(i))}</div> : null}
    </div>
  );
}
