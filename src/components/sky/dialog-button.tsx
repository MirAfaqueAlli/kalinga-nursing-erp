"use client";

import { useSearchParams } from "next/navigation";
import {
  useEffect,
  useId,
  useRef,
  type MouseEvent,
  type ReactNode,
} from "react";

import s from "./sky.module.css";

/** For a Cancel button inside a SkyDialogButton: closes the window it sits in. */
export function closeDialog(e: MouseEvent<HTMLElement>) {
  e.currentTarget.closest("dialog")?.close();
}

/** A button that opens a small sky window (native <dialog>; backdrop click closes it). */
export function SkyDialogButton({
  label,
  icon,
  className,
  title,
  children,
  onClose,
  dialogClassName,
}: {
  label: string;
  icon?: ReactNode;
  className: string;
  title: string;
  children: ReactNode;
  /** Called when the window closes (Cancel, Escape, backdrop or after saving). */
  onClose?: () => void;
  /** Extra class on the <dialog>, e.g. to make it wider. */
  dialogClassName?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Actions redirect back with ?notice= / ?error=: close the window so the banner shows.
  const query = useSearchParams().toString();
  useEffect(() => {
    ref.current?.close();
  }, [query]);
  return (
    <>
      <button
        type="button"
        className={className}
        onClick={() => ref.current?.showModal()}
      >
        {icon}
        {label}
      </button>
      <dialog
        ref={ref}
        className={`${s.dialog} ${dialogClassName ?? ""}`}
        aria-labelledby={titleId}
        onClose={onClose}
        onClick={(e) => {
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className={s.dialogBody}>
          <h3 id={titleId}>{title}</h3>
          {children}
        </div>
      </dialog>
    </>
  );
}

/** A sky window without its own button: open while it is on the page; `onClose` should take it off. */
export function SkyDialog({
  title,
  children,
  onClose,
  dialogClassName,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
  dialogClassName?: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  const query = useSearchParams().toString();
  const openedAt = useRef(query);
  useEffect(() => {
    // Saved: the action came back with ?notice=.
    if (query !== openedAt.current) ref.current?.close();
    else if (ref.current && !ref.current.open) ref.current.showModal();
  }, [query]);
  return (
    <dialog
      ref={ref}
      className={`${s.dialog} ${dialogClassName ?? ""}`}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) e.currentTarget.close();
      }}
    >
      <div className={s.dialogBody}>
        <h3 id={titleId}>{title}</h3>
        {children}
      </div>
    </dialog>
  );
}

/** A Cancel / Close button for a window, usable from server components (which can't pass onClick). */
export function SkyCancel({ label = "Cancel", className }: { label?: string; className?: string }) {
  return (
    <button type="button" className={className ?? `${s.button} ${s.ghost}`} onClick={closeDialog}>
      {label}
    </button>
  );
}
