"use client";

import { Check, Play } from "lucide-react";
import { useRouter } from "next/navigation";
import { useActionState, useCallback, useEffect, useId, useRef, useState, useTransition } from "react";

import { finishCheckAction, numberAction, type NumberState, saveTicksAction, startCheckAction, stopCheckAction } from "@/app/(app)/library/stock/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";

import b from "./books.module.css";
import c from "./stock.module.css";

const primary = `${s.button} ${s.primary}`;
const ghost = `${s.button} ${s.ghost}`;
const small = `${ghost} ${s.small}`;

// ---- Starting and stopping -------------------------------------------------------------------

export function StartCheck({ classes }: { classes: Array<{ categoryId: number; label: string; copies: number }> }) {
  const [some, setSome] = useState(false);
  return (
    <SkyDialogButton label="Start a check" icon={<Play size={16} aria-hidden />} title="Start a stock check" className={primary}>
      <KeepForm action={startCheckAction} submitLabel="Start" pendingLabel="Starting…">
        <div className={c.scope}>
          <label className={s.check}>
            <input type="radio" name="scope" value="all" checked={!some} onChange={() => setSome(false)} /> The whole library
          </label>
          <label className={s.check}>
            <input type="radio" name="scope" value="some" checked={some} onChange={() => setSome(true)} /> Only some classes
          </label>
        </div>
        {some ? (
          <div className={b.choices}>
            {classes.map((x) => (
              <label key={x.categoryId}>
                <input type="checkbox" name="classId" value={x.categoryId} />
                <span className={c.grow}>{x.label}</span>
                {x.copies.toLocaleString("en-IN")}
              </label>
            ))}
          </div>
        ) : null}
      </KeepForm>
    </SkyDialogButton>
  );
}

export function StopCheck({ checkId }: { checkId: number }) {
  return (
    <SkyDialogButton label="Stop" title="Stop this stock check?" className={ghost}>
      <KeepForm action={stopCheckAction} submitLabel="Stop the check" pendingLabel="Stopping…" danger>
        <input type="hidden" name="checkId" value={checkId} />
        <p>There will be no result, and the ticks are not used. No book is changed.</p>
      </KeepForm>
    </SkyDialogButton>
  );
}

// ---- Ticking ---------------------------------------------------------------------------------

/** Others tick at the same time: their ticks come in by themselves while the page is looked at. */
export function KeepFresh() {
  const router = useRouter();
  useEffect(() => {
    const look = () => {
      if (document.visibilityState === "visible" && !document.querySelector("dialog[open]")) router.refresh();
    };
    const every = setInterval(look, 30_000);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", look);
    };
  }, [router]);
  return null;
}

/** Ticks a book by its number; the last part is enough, so a phone shows the number keys. */
export function NumberBox({ checkId }: { checkId: number }) {
  const id = useId();
  const [state, run] = useActionState<NumberState, FormData>(numberAction, null);
  const [pending, start] = useTransition();
  const [no, setNo] = useState("");
  const box = useRef<HTMLInputElement>(null);
  const send = (more: Record<string, string>) => {
    const f = new FormData();
    for (const [k, v] of Object.entries({ checkId: String(checkId), no, ...more })) f.set(k, v);
    start(() => run(f));
    setNo("");
    box.current?.focus();
  };
  return (
    <div className={c.numberBox}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (no.trim() && !pending) send({});
        }}
      >
        <label className={s.label} htmlFor={id}>
          Number of the book <span className={s.optional}>(the last part is enough: 1419)</span>
        </label>
        <div className={c.line}>
          <input ref={box} id={id} value={no} onChange={(e) => setNo(e.target.value)} inputMode="numeric" enterKeyHint="done" autoComplete="off" maxLength={100} className={s.input} />
          <button type="submit" className={primary} disabled={pending}>
            Tick
          </button>
        </div>
      </form>
      <div role="status" className={c.answer}>
        {pending || !state ? null : state.kind === "ticked" ? (
          <>
            <p className={c.good}>
              <Check size={16} aria-hidden /> {state.text}
            </p>
            {state.warn ? <p className={c.warn}>{state.warn}</p> : null}
          </>
        ) : state.kind === "choose" ? (
          <>
            <p>Several books have this number. Which one?</p>
            <div className={c.choose}>
              {state.copies.map((x) => (
                <button key={x.copyId} type="button" className={small} onClick={() => send({ copyId: String(x.copyId) })}>
                  {x.accessionNo}, {x.title}
                </button>
              ))}
            </div>
          </>
        ) : state.kind === "none" ? (
          <div className={c.choose}>
            <p className={c.bad}>No book has the number {state.no}.</p>
            <button type="button" className={small} onClick={() => send({ no: state.no, keep: "1" })}>
              Write it down
            </button>
          </div>
        ) : state.kind === "kept" ? (
          <p>{state.no} is written down under “To look at”.</p>
        ) : (
          <p className={c.bad}>{state.text}</p>
        )}
      </div>
    </div>
  );
}

export type TickRow = { copyId: number; accessionNo: string; title: string; author: string | null; ticked: boolean; note: string | null; missed: string | null };
type Group = { key: string; title: string; hint: string | null; rows: TickRow[] };

const WAIT = 500;
const AGAIN = 5000;

/** The books of a class. Ticks are saved by themselves, a few at a time. */
export function TickList({ checkId, groups, canTick }: { checkId: number; groups: Group[]; canTick: boolean }) {
  // Ticked here and not yet in what the page has from the database.
  const [mine, setMine] = useState<ReadonlyMap<number, boolean>>(new Map());
  const [problem, setProblem] = useState<string | null>(null);
  const [left, setLeft] = useState(false);
  const [, start] = useTransition();
  const queue = useRef(new Map<number, boolean>());
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const busy = useRef(false);

  /** Sends what waits, one lot after the other; what was not saved for want of a connection is sent again. */
  const flush = useCallback(async () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    if (busy.current) return;
    busy.current = true;
    while (queue.current.size > 0) {
      const sent = new Map([...queue.current].slice(0, 200));
      for (const id of sent.keys()) queue.current.delete(id);
      try {
        const r = await saveTicksAction(checkId, [...sent].map(([copyId, on]) => ({ copyId, on })));
        setProblem(r?.error ?? null);
        start(() => setMine((m) => new Map([...m].filter(([id, on]) => sent.get(id) !== on || queue.current.has(id)))));
      } catch {
        for (const [id, on] of sent) if (!queue.current.has(id)) queue.current.set(id, on);
        setProblem("Not saved: there is no connection. It is tried again by itself.");
        await new Promise((ok) => setTimeout(ok, AGAIN));
      }
    }
    busy.current = false;
  }, [checkId]);

  useEffect(() => {
    const hide = () => void flush();
    const stay = (e: BeforeUnloadEvent) => {
      if (queue.current.size > 0 || busy.current) e.preventDefault();
    };
    document.addEventListener("visibilitychange", hide);
    window.addEventListener("beforeunload", stay);
    return () => {
      document.removeEventListener("visibilitychange", hide);
      window.removeEventListener("beforeunload", stay);
      void flush();
    };
  }, [flush]);

  const set = (copyId: number, on: boolean) => {
    setMine((m) => new Map(m).set(copyId, on));
    queue.current.set(copyId, on);
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => void flush(), WAIT);
  };

  return (
    <>
      {problem ? (
        <div className={`${s.banner} ${s.bannerError} ${c.stick}`} role="alert">
          {problem}
        </div>
      ) : null}
      {groups.map((g) => {
        const rows = g.rows.map((r) => ({ ...r, on: mine.get(r.copyId) ?? r.ticked }));
        const open = rows.filter((r) => !r.on).length;
        const first = g.key === "shelf";
        if (rows.length === 0) return null;
        return (
          <section key={g.key} className={`${s.card} ${b.card}`}>
            <div className={b.head}>
              <h2>{g.title}</h2>
              {first ? (
                <label className={s.check}>
                  <input type="checkbox" checked={left} onChange={(e) => setLeft(e.target.checked)} /> Only not ticked ({open.toLocaleString("en-IN")})
                </label>
              ) : (
                <span className={c.muted}>{rows.length.toLocaleString("en-IN")}</span>
              )}
            </div>
            {g.hint ? <p className={b.note}>{g.hint}</p> : null}
            {first && left && open === 0 ? <p className={b.note}>All are ticked.</p> : null}
            <ul className={c.ticks}>
              {rows
                .filter((r) => !first || !left || !r.on)
                .map((r) => (
                  <li key={r.copyId}>
                    <label data-on={r.on || undefined}>
                      {canTick ? <input type="checkbox" checked={r.on} onChange={(e) => set(r.copyId, e.target.checked)} /> : r.on ? <Check size={18} aria-label="Found" /> : <span className={c.blank} />}
                      <b>{r.accessionNo}</b>
                      <span className={c.grow}>
                        {r.title}
                        <small>
                          {r.author}
                          {r.note ? <em>{r.note}</em> : null}
                          {r.missed ? <em className={c.warn}>{r.missed}</em> : null}
                        </small>
                      </span>
                    </label>
                  </li>
                ))}
            </ul>
          </section>
        );
      })}
    </>
  );
}

// ---- Finishing -------------------------------------------------------------------------------

export type FinishRow = { copyId: number; accessionNo: string; title: string; className: string; canLose: boolean; missed: string | null };

export function FinishForm({ checkId, sign, rows, back }: { checkId: number; sign: string; rows: FinishRow[]; back: string }) {
  const note = useId();
  const router = useRouter();
  const [state, run] = useActionState(finishCheckAction, null);
  const [pending, start] = useTransition();
  const [lost, setLost] = useState<ReadonlySet<number>>(new Set());
  return (
    <form
      className={b.stack}
      onSubmit={(e) => {
        e.preventDefault();
        const f = new FormData(e.currentTarget);
        start(() => run(f));
      }}
    >
      <input type="hidden" name="checkId" value={checkId} />
      <input type="hidden" name="sign" value={sign} />
      {rows.length > 0 ? (
        <section className={`${s.card} ${b.card}`} style={{ marginTop: 0 }}>
          <div className={b.head}>
            <h2>
              {rows.length.toLocaleString("en-IN")} {rows.length === 1 ? "book" : "books"} not found
            </h2>
            <span className={c.muted}>{lost.size > 0 ? `${lost.size.toLocaleString("en-IN")} marked lost` : null}</span>
          </div>
          <p className={b.note}>Tick “Lost” for a book that is really gone. The others stay in the library, and the next check looks for them again.</p>
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th scope="col">Number</th>
                  <th scope="col">Book</th>
                  <th scope="col">Class</th>
                  <th scope="col">Lost</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.copyId}>
                    <td>
                      <span className={b.no}>{r.accessionNo}</span>
                    </td>
                    <td>
                      {r.title}
                      {r.missed ? <span className={`${b.sub} ${c.warn}`}>{r.missed}</span> : null}
                    </td>
                    <td data-label="Class">{r.className}</td>
                    <td data-label="Lost">
                      {r.canLose ? (
                        <input
                          type="checkbox"
                          name="lost"
                          value={r.copyId}
                          aria-label={`${r.accessionNo} is lost`}
                          className={c.box}
                          checked={lost.has(r.copyId)}
                          onChange={(e) => {
                            const next = new Set(lost);
                            if (e.target.checked) next.add(r.copyId);
                            else next.delete(r.copyId);
                            setLost(next);
                          }}
                        />
                      ) : (
                        <span className={c.muted}>Kept for a reservation</span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ) : null}
      <section className={`${s.card} ${c.pad}`}>
        <label className={s.label} htmlFor={note}>
          Note <span className={s.optional}>(can stay empty)</span>
        </label>
        <input id={note} name="note" maxLength={255} autoComplete="off" className={s.input} />
      </section>
      {state?.error && !pending ? (
        <div className={`${s.banner} ${s.bannerError}`} role="alert">
          {state.error}
        </div>
      ) : null}
      <div className={b.footer}>
        <p className={c.muted}>After this the result can’t be changed any more.</p>
        <button type="button" className={ghost} onClick={() => router.push(back)}>
          Go on checking
        </button>
        <button type="submit" className={primary} disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Finish the check"}
        </button>
      </div>
    </form>
  );
}
