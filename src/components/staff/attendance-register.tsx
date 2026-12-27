"use client";

import { Search } from "lucide-react";
import { useActionState, useState, useTransition } from "react";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import r from "@/components/sky/rows.module.css";
import sky from "@/components/sky/sky.module.css";
import st from "@/components/students/students.module.css";
import { ATTENDANCE_MARKS, hasTimes, type AttendanceMark, type DayLeave } from "@/lib/staff-attendance-rules";

import s from "./attendance.module.css";

export type RegisterRow = {
  staffId: number;
  name: string;
  photoUrl: string | null;
  sub: string;
  saved: AttendanceMark | null;
  start: AttendanceMark | null;
  /** The marker's own row: shown, but somebody else marks it. */
  own: boolean;
  inTime: string | null;
  outTime: string | null;
  leave: DayLeave;
  leaveName: string | null;
  leaveWaiting: boolean;
};

type Entry = { mark: AttendanceMark | null; inTime: string; outTime: string };
type State = { error: string } | null;

const key = (e: Entry) => (hasTimes(e.mark) ? `${e.mark}|${e.inTime}|${e.outTime}` : `${e.mark ?? ""}||`);
const savedKey = (x: RegisterRow) => key({ mark: x.saved, inTime: x.inTime ?? "", outTime: x.outTime ?? "" });

/** One day's register: a mark per person, times if wanted, and one Save for all. */
export function AttendanceRegister({
  workDate,
  rows,
  action,
}: {
  workDate: string;
  rows: RegisterRow[];
  action: (prev: State, formData: FormData) => Promise<State>;
}) {
  const [state, run] = useActionState(action, null);
  const [pending, startTransition] = useTransition();
  const [q, setQ] = useState("");
  const [entries, setEntries] = useState<Record<number, Entry>>(() =>
    Object.fromEntries(
      rows.map((x) => [
        x.staffId,
        { mark: x.saved ?? (x.own ? null : x.start), inTime: x.inTime ?? "", outTime: x.outTime ?? "" },
      ]),
    ),
  );
  const set = (id: number, over: Partial<Entry>) => setEntries((e) => ({ ...e, [id]: { ...e[id], ...over } }));

  const needle = q.trim().toLowerCase();
  const hit = (x: RegisterRow) => !needle || `${x.name} ${x.sub}`.toLowerCase().includes(needle);
  const counts = ATTENDANCE_MARKS.map((m) => ({
    ...m,
    n: rows.filter((x) => entries[x.staffId].mark === m.code).length,
  })).filter((m) => m.n > 0);
  const unmarked = rows.filter((x) => !x.own && !entries[x.staffId].mark);
  const changed = rows.filter((x) => key(entries[x.staffId]) !== savedKey(x)).length;

  return (
    <form
      // Not `action=`: React would empty the form after a refusal.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        startTransition(() => run(data));
      }}
    >
      <input type="hidden" name="workDate" value={workDate} />
      {rows.length > 8 ? (
        <div className={a.filters}>
          <div className={a.search}>
            <Search size={15} aria-hidden />
            <input
              type="search"
              value={q}
              onChange={(e) => setQ(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
              placeholder="Name, code or designation"
              aria-label="Search staff"
              className={sky.input}
            />
          </div>
        </div>
      ) : null}

      <section className={`${sky.card} ${sky.rise}`}>
        <ul className={r.list}>
          {rows.map((x) => {
            const e = entries[x.staffId];
            const timed = hasTimes(e.mark);
            return (
              <li key={x.staffId} hidden={!hit(x)} className={`${r.row} ${s.regRow}`}>
                {x.own ? null : (
                  <>
                    <input type="hidden" name={`mark_${x.staffId}`} value={e.mark ?? ""} />
                    <input type="hidden" name={`was_${x.staffId}`} value={savedKey(x)} />
                  </>
                )}
                <div className={r.who}>
                  {x.photoUrl ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={x.photoUrl} alt="" className={a.photo} />
                  ) : (
                    <Avatar name={x.name} seed={x.staffId} size="lg" />
                  )}
                  <div className={st.cellText}>
                    <span className={r.name}>{x.name}</span>
                    <span className={r.sub}>{x.sub}</span>
                    {x.own ? <span className={r.sub}>You: somebody else marks this</span> : null}
                    {x.leave ? (
                      <span className={s.onLeave}>
                        {x.leaveName}
                        {x.leave === "half" ? ", half day" : ""}
                      </span>
                    ) : x.leaveWaiting ? (
                      <span className={s.warn}>Leave request waiting</span>
                    ) : e.mark === "leave" ? (
                      <span className={s.warn}>No approved leave</span>
                    ) : null}
                  </div>
                </div>
                <div className={s.marks} role="group" aria-label={`${x.name}'s attendance`}>
                  {ATTENDANCE_MARKS.map((m) => (
                    <button
                      key={m.code}
                      type="button"
                      aria-pressed={e.mark === m.code}
                      disabled={x.own}
                      // Pressing the chosen one again takes the mark away.
                      onClick={() => set(x.staffId, { mark: e.mark === m.code ? null : m.code })}
                      className={`${s.mark} ${s[m.code]}`}
                    >
                      {m.label}
                    </button>
                  ))}
                </div>
                <div className={`${s.times} ${timed ? "" : s.noTimes}`}>
                  <input
                    type="time"
                    name={`in_${x.staffId}`}
                    value={timed ? e.inTime : ""}
                    onChange={(ev) => set(x.staffId, { inTime: ev.target.value })}
                    disabled={!timed || x.own}
                    aria-label={`${x.name}: time in`}
                    className={sky.input}
                  />
                  <span aria-hidden>to</span>
                  <input
                    type="time"
                    name={`out_${x.staffId}`}
                    value={timed ? e.outTime : ""}
                    onChange={(ev) => set(x.staffId, { outTime: ev.target.value })}
                    disabled={!timed || x.own}
                    aria-label={`${x.name}: time out`}
                    className={sky.input}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {state?.error && !pending ? (
        <div className={`${sky.banner} ${sky.bannerError} ${s.error}`} role="alert">
          {state.error}
        </div>
      ) : null}
      <div className={s.bar}>
        <ul>
          {counts.map((c) => (
            <li key={c.code}>
              {c.label} <strong>{c.n}</strong>
            </li>
          ))}
          {unmarked.length > 0 ? (
            <li>
              Not marked <strong>{unmarked.length}</strong>
            </li>
          ) : null}
        </ul>
        <div>
          {unmarked.length > 1 ? (
            <button
              type="button"
              className={`${sky.button} ${sky.ghost}`}
              onClick={() =>
                setEntries((all) => {
                  const next = { ...all };
                  for (const x of unmarked) next[x.staffId] = { ...next[x.staffId], mark: x.leave === "full" ? "leave" : "present" };
                  return next;
                })
              }
            >
              Mark the rest present
            </button>
          ) : null}
          <button
            type="submit"
            className={`${sky.button} ${sky.primary}`}
            disabled={pending || changed === 0}
            aria-busy={pending}
          >
            {pending ? (
              <>
                <span className={sky.spinner} aria-hidden /> Saving…
              </>
            ) : changed === 0 ? (
              "Saved"
            ) : (
              "Save"
            )}
          </button>
        </div>
      </div>
    </form>
  );
}
