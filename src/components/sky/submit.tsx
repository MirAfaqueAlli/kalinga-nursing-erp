"use client";

import type { ReactNode } from "react";
import { useFormStatus } from "react-dom";

import s from "./sky.module.css";

/**
 * A form's submit button that shows it is working: a spinner and `pendingLabel`,
 * and it can't be pressed twice. Must sit inside the <form> it submits.
 */
export function SkySubmit({
  children,
  pendingLabel,
  className,
}: {
  children: ReactNode;
  pendingLabel?: string;
  className: string;
}) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      className={className}
      disabled={pending}
      aria-busy={pending}
    >
      {pending ? (
        <>
          <span className={s.spinner} aria-hidden />
          {pendingLabel ?? children}
        </>
      ) : (
        children
      )}
    </button>
  );
}
