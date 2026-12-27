"use client";

import { Send } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import s from "@/components/sky/sky.module.css";
import st from "@/components/students/students.module.css";
import { yearLabel } from "@/lib/counter-rules";
import { promisePassed, type DuesStudent } from "@/lib/dues-rules";
import { rupees } from "@/lib/fees-overview-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

import f from "./fees.module.css";
import { SendReminderDialog } from "./send-reminder";

const STEP = 50;

/** Who has to pay: tick some or all, then send them a reminder. `query` is the open filter. */
export function DuesList({ rows, today, canSend, query }: { rows: DuesStudent[]; today: string; canSend: boolean; query: string }) {
  const router = useRouter();
  const [ticked, setTicked] = useState<ReadonlySet<number>>(new Set());
  const [shown, setShown] = useState(STEP);
  const [sending, setSending] = useState<number[] | null>(null);
  const flip = (id: number) =>
    setTicked((old) => {
      const next = new Set(old);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <section className={`${s.card} ${s.rise}`}>
      <div className={st.head}>
        {canSend ? (
          <label className={s.check}>
            <input
              type="checkbox"
              checked={ticked.size === rows.length}
              onChange={(e) => setTicked(e.target.checked ? new Set(rows.map((r) => r.studentId)) : new Set())}
            />
            {ticked.size > 0 ? `${ticked.size} of ${rows.length} ticked` : `All ${rows.length}`}
          </label>
        ) : (
          <h2>
            {rows.length} {rows.length === 1 ? "student" : "students"}
          </h2>
        )}
        {canSend ? (
          <button type="button" className={`${s.button} ${s.primary} ${s.small}`} disabled={ticked.size === 0} onClick={() => setSending([...ticked])}>
            <Send size={15} aria-hidden />
            Send reminder
          </button>
        ) : null}
      </div>
      <div className={s.tableWrap}>
        <table className={`${s.table} ${f.dues}`}>
          <thead>
            <tr>
              {canSend ? <th scope="col" aria-label="Tick" /> : null}
              <th scope="col">Student</th>
              <th scope="col">Year</th>
              <th scope="col" className={s.num}>Overdue</th>
              <th scope="col" className={s.num}>To pay</th>
              <th scope="col">Last reminder</th>
            </tr>
          </thead>
          <tbody>
            {rows.slice(0, shown).map((r) => (
              <tr key={r.studentId}>
                {canSend ? (
                  <td className={f.tick}>
                    <input type="checkbox" aria-label={`Tick ${r.name}`} checked={ticked.has(r.studentId)} onChange={() => flip(r.studentId)} />
                  </td>
                ) : null}
                <td className={f.whoCell}>
                  <Link href={`/fees/dues/${r.studentId}`}>{r.name}</Link>
                  <small className={f.sub}>{r.numberText}</small>
                </td>
                <td className={f.yearCell}>
                  {r.programmeName}, {yearLabel(r.yearNo)}
                  {r.current ? null : <small className={f.sub}>Not studying now</small>}
                </td>
                <td className={`${s.num} ${f.lateCell}`}>
                  {r.overdue > 0 ? (
                    <>
                      <b>{rupees(r.overdue)}</b>
                      <small className={f.late}>
                        {r.lateDays} {r.lateDays === 1 ? "day" : "days"} late
                      </small>
                    </>
                  ) : (
                    "–"
                  )}
                </td>
                <td data-label="To pay" className={`${s.num} ${f.payCell}`}>
                  {rupees(r.totalDue)}
                </td>
                <td className={f.lastCell}>
                  {r.remindedOn ? formatIndiaDate(r.remindedOn) : <span className={f.never}>Never</span>}
                  {r.promisedOn ? (
                    <small className={promisePassed(r, today) ? f.late : f.sub}>Promised by {formatIndiaDate(r.promisedOn)}</small>
                  ) : null}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length > shown ? (
        <div className={f.pages}>
          <span>
            {shown} of {rows.length}
          </span>
          <button type="button" className={`${s.button} ${s.ghost} ${s.small}`} onClick={() => setShown((n) => n + STEP)}>
            Show more
          </button>
        </div>
      ) : null}
      {sending ? (
        <SendReminderDialog
          studentIds={sending}
          onClose={() => setSending(null)}
          onSent={(notice) => {
            setSending(null);
            setTicked(new Set());
            router.replace(`/fees/dues?${new URLSearchParams([...new URLSearchParams(query), ["notice", notice]])}`, { scroll: false });
          }}
        />
      ) : null}
    </section>
  );
}
