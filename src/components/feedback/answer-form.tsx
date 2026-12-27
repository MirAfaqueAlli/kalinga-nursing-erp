"use client";

import { useActionState, useTransition, type ReactNode } from "react";

import { submitFeedbackAction } from "@/app/(app)/feedback/actions";
import s from "@/components/sky/sky.module.css";

import f from "./feedback.module.css";

/** One student's answers about one teacher or subject; what was filled stays when something is missing. */
export function AnswerForm({ formId, target, children }: { formId: number; target: string; children: ReactNode }) {
  const [state, run] = useActionState(submitFeedbackAction, null);
  const [pending, start] = useTransition();
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(() => run(data));
      }}
    >
      <input type="hidden" name="formId" value={formId} />
      <input type="hidden" name="target" value={target} />
      {children}
      {state?.error && !pending ? (
        <div className={`${s.banner} ${s.bannerError}`} style={{ marginTop: 18 }} role="alert">
          {state.error}
        </div>
      ) : null}
      <div className={f.send}>
        <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending} aria-busy={pending}>
          {pending ? "Sending…" : "Send"}
        </button>
        <span className={f.muted}>It can&rsquo;t be changed after sending.</span>
      </div>
    </form>
  );
}
