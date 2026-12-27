"use client";

import { useId, useRef, type ReactNode } from "react";

import s from "./sky.module.css";
import { SkySubmit } from "./submit";

/**
 * A submit button that asks first. Put it inside the <form> it submits:
 * the trigger opens a dialog, and the dialog's confirm button submits that form.
 */
export function ConfirmSubmit({
  children,
  title,
  message,
  confirmLabel,
  triggerClassName,
}: {
  children: ReactNode;
  title: string;
  message: string;
  confirmLabel: string;
  triggerClassName: string;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  return (
    <>
      <button
        type="button"
        className={triggerClassName}
        onClick={() => ref.current?.showModal()}
      >
        {children}
      </button>
      <dialog
        ref={ref}
        className={s.dialog}
        aria-labelledby={titleId}
        onClick={(e) => {
          // A click on the backdrop (the dialog element itself) closes it.
          if (e.target === e.currentTarget) e.currentTarget.close();
        }}
      >
        <div className={s.dialogBody}>
          <h3 id={titleId}>{title}</h3>
          <p>{message}</p>
          <div className={s.dialogActions}>
            <button
              type="button"
              className={`${s.button} ${s.ghost}`}
              onClick={() => ref.current?.close()}
              autoFocus
            >
              Cancel
            </button>
            <SkySubmit
              className={`${s.button} ${s.dangerSolid}`}
              pendingLabel={`${confirmLabel}…`}
            >
              {confirmLabel}
            </SkySubmit>
          </div>
        </div>
      </dialog>
    </>
  );
}
