"use client";

import { Ellipsis } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

import { SkyDialog } from "./dialog-button";
import s from "./sky.module.css";

type Item = { key: string; label: string; icon?: ReactNode } & (
  | { title: string; content: ReactNode }
  | { onPress: () => void }
);

/** The "…" button for things seldom done. An item opens a window with its content, or does something at once. */
export function SkyMore({
  label = "More",
  items,
}: {
  label?: string;
  items: Item[];
}) {
  const [open, setOpen] = useState(false);
  const [shown, setShown] = useState<string | null>(null);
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
  const item = items.find((x) => x.key === shown) ?? null;
  return (
    <div className={s.more} ref={ref}>
      <button
        type="button"
        className={`${s.button} ${s.ghost} ${s.moreButton}`}
        aria-label={label}
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <Ellipsis size={18} aria-hidden />
      </button>
      {open ? (
        <div className={s.moreList}>
          {items.map((x) => (
            <button
              key={x.key}
              type="button"
              onClick={() => {
                setOpen(false);
                if ("onPress" in x) x.onPress();
                else setShown(x.key);
              }}
            >
              {x.icon}
              {x.label}
            </button>
          ))}
        </div>
      ) : null}
      {item && "content" in item ? (
        <SkyDialog title={item.title} onClose={() => setShown(null)}>
          {item.content}
        </SkyDialog>
      ) : null}
    </div>
  );
}
