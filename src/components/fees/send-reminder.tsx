"use client";

import { useRouter } from "next/navigation";
import { useEffect, useState, useTransition } from "react";

import { previewReminderAction, sendReminderAction } from "@/app/(app)/fees/dues/actions";
import { SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { formatIndiaDate } from "@/lib/leave-rules";
import type { ReminderPreview } from "@/lib/reminders";

import f from "./fees.module.css";

const people = (n: number) => `${n} ${n === 1 ? "student" : "students"}`;

/** Who gets it, the text to read first, then Send. */
export function SendReminderDialog({ studentIds, onClose, onSent }: { studentIds: number[]; onClose: () => void; onSent: (notice: string) => void }) {
  const [choice, setChoice] = useState({ student: true, guardian: true, again: false });
  const [seen, setSeen] = useState<ReminderPreview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, load] = useTransition();
  const [sending, send] = useTransition();

  useEffect(() => {
    let old = false;
    load(async () => {
      const res = await previewReminderAction({ studentIds, ...choice });
      if (old) return;
      setSeen("preview" in res ? res.preview : null);
      setError("error" in res ? res.error : null);
    });
    return () => {
      old = true;
    };
  }, [studentIds, choice]);

  const tick = (name: keyof typeof choice, label: string) => (
    <label className={s.check}>
      <input type="checkbox" checked={choice[name]} disabled={sending} onChange={(e) => setChoice((old) => ({ ...old, [name]: e.target.checked }))} />
      {label}
    </label>
  );
  const can = !loading && !sending && seen !== null && seen.students > 0;
  const count = seen ? [seen.emails > 0 ? `${seen.emails} email${seen.emails === 1 ? "" : "s"}` : null, seen.sms > 0 ? `${seen.sms} SMS` : null].filter(Boolean).join(" and ") : "";

  return (
    <SkyDialog title={`Remind ${people(studentIds.length)}`} onClose={onClose} dialogClassName={f.mail}>
      <div className={f.fields}>
        <div className={f.ticks}>
          {tick("student", "Student")}
          {tick("guardian", "Main guardian")}
        </div>
        {seen && seen.lately.length > 0 ? (
          <div className={`${s.banner} ${f.warn} ${f.message}`}>
            {seen.lately.length === 1 && studentIds.length === 1
              ? `Already reminded on ${formatIndiaDate(seen.lately[0].on)}.`
              : `${people(seen.lately.length)} got a reminder in the last 3 days${choice.again ? "." : " and will be left out."}`}
            {tick("again", "Remind again")}
          </div>
        ) : null}
        {seen && seen.noAddress.length > 0 ? (
          <div className={`${s.banner} ${f.warn} ${f.message}`}>
            No email address{studentIds.length === 1 ? " to send to." : `: ${seen.noAddress.slice(0, 5).join(", ")}${seen.noAddress.length > 5 ? ` and ${seen.noAddress.length - 5} more` : ""}`}
          </div>
        ) : null}
        {seen?.sample ? (
          <div className={f.letter} aria-busy={loading}>
            <small>
              To {seen.sample.to}
              {seen.students > 1
                ? ", and the others with their own name and amount"
                : seen.emails + seen.sms > 1
                  ? `, and ${seen.emails + seen.sms - 1} more`
                  : ""}
            </small>
            {seen.sample.subject ? <b>{seen.sample.subject}</b> : null}
            <p>{seen.sample.body}</p>
          </div>
        ) : loading ? (
          <p className={s.hint}>Writing the message…</p>
        ) : null}
        {error && !loading ? (
          <p role="alert" className={`${s.banner} ${s.bannerError} ${f.message}`}>
            {error}
          </p>
        ) : null}
      </div>
      <div className={s.dialogActions}>
        <button type="button" className={`${s.button} ${s.ghost}`} disabled={sending} onClick={onClose}>
          Cancel
        </button>
        <button
          type="button"
          className={`${s.button} ${s.primary}`}
          disabled={!can}
          onClick={() =>
            send(async () => {
              const res = await sendReminderAction({ studentIds, ...choice });
              if ("error" in res) setError(res.error);
              else onSent(res.notice);
            })
          }
        >
          {sending ? "Sending…" : can ? `Send ${count}` : "Send"}
        </button>
      </div>
    </SkyDialog>
  );
}

/** The button on one student's page. */
export function SendReminderButton({ studentId }: { studentId: number }) {
  const router = useRouter();
  const [ids] = useState([studentId]);
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className={`${s.button} ${s.ghost}`} onClick={() => setOpen(true)}>
        Send reminder
      </button>
      {open ? (
        <SendReminderDialog
          studentIds={ids}
          onClose={() => setOpen(false)}
          onSent={(notice) => {
            setOpen(false);
            router.replace(`/fees/dues/${studentId}?notice=${encodeURIComponent(notice)}`);
          }}
        />
      ) : null}
    </>
  );
}
