"use client";

import { useActionState, useTransition, type ReactNode } from "react";

import { closeDialog } from "./dialog-button";
import s from "./sky.module.css";

type State = { error: string } | null;

/**
 * A form for a sky window whose action returns `{ error }` when it refuses: the
 * window stays open with everything typed, and the message shows above the
 * buttons. When the action redirects, the window closes as usual.
 */
export function KeepForm({
  action,
  submitLabel,
  pendingLabel,
  cancelLabel = "Cancel",
  danger,
  className,
  children,
}: {
  action: (prev: State, formData: FormData) => Promise<State>;
  submitLabel: string;
  pendingLabel: string;
  cancelLabel?: string;
  /** A red submit button, e.g. for rejecting. */
  danger?: boolean;
  className?: string;
  children: ReactNode;
}) {
  const [state, run] = useActionState(action, null);
  const [pending, startTransition] = useTransition();
  return (
    <form
      className={className}
      // Not `action=`: React would empty the form after a refusal.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => run(data));
      }}
    >
      {children}
      {state?.error && !pending ? (
        <div className={`${s.banner} ${s.bannerError}`} style={{ marginTop: 18 }} role="alert">
          {state.error}
        </div>
      ) : null}
      <div className={s.dialogActions}>
        <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
          {cancelLabel}
        </button>
        <button
          type="submit"
          className={`${s.button} ${danger ? s.dangerSolid : s.primary}`}
          disabled={pending}
          aria-busy={pending}
        >
          {pending ? (
            <>
              <span className={s.spinner} aria-hidden /> {pendingLabel}
            </>
          ) : (
            submitLabel
          )}
        </button>
      </div>
    </form>
  );
}
