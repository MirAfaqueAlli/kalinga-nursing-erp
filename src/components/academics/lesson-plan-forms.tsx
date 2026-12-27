"use client";

import { ArrowDown, ArrowUp, Plus, X } from "lucide-react";
import Link from "next/link";
import { useActionState, useState, useTransition, type FormEvent, type ReactNode } from "react";

import {
  copyPlan,
  saveTaughtBefore,
  saveTopicDetails,
  saveUnitTopics,
  startPlan,
} from "@/app/(app)/academics/lesson-plan-actions";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import {
  DETAILS,
  hoursText,
  MOST_CLASSES,
  readRows,
  rowsKey,
  syllabusLines,
  TOPIC_LENGTH,
  type Details,
  type PlanKind,
  type TopicRow,
} from "@/lib/lesson-plan-rules";

import c from "./academics.module.css";
import p from "./lesson-plans.module.css";

type Result = { error: string } | null;

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Alert({ message }: { message?: string }) {
  return message ? (
    <div className={`${s.banner} ${s.bannerError}`} role="alert">
      {message}
    </div>
  ) : null;
}

function Submit({ pending, label, busy, small }: { pending: boolean; label: string; busy: string; small?: boolean }) {
  return (
    <button type="submit" className={`${s.button} ${s.primary} ${small ? s.small : ""}`} disabled={pending} aria-busy={pending}>
      {pending ? (
        <>
          <span className={s.spinner} aria-hidden /> {busy}
        </>
      ) : (
        label
      )}
    </button>
  );
}

/** Sends a form and keeps what was typed when it is refused. */
function useForm(action: (prev: Result, data: FormData) => Promise<Result>) {
  const [state, run] = useActionState(action, null);
  const [pending, start] = useTransition();
  return {
    error: pending ? undefined : state?.error,
    pending,
    onSubmit: (e: FormEvent<HTMLFormElement>) => {
      e.preventDefault();
      const data = new FormData(e.currentTarget);
      start(() => run(data));
    },
  };
}

// ---- No plan yet ---------------------------------------------------------------------

/** Makes the plan from the syllabus; a subject of two years lets the units be chosen. */
export function StartForm({
  offeringId,
  units,
  needed = 0,
}: {
  offeringId: number;
  /** Null: all units are taken. */
  units: Array<{ unitId: number; label: string; hours: number }> | null;
  /** Hours the Curriculum has for this year. */
  needed?: number;
}) {
  const { error, pending, onSubmit } = useForm(startPlan);
  const [ticked, setTicked] = useState<number[]>([]);
  const hours = (units ?? []).reduce((n, x) => n + (ticked.includes(x.unitId) ? x.hours : 0), 0);
  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="offeringId" value={offeringId} />
      {units ? (
        <>
          <input type="hidden" name="choose" value="1" />
          <ul className={p.choose} aria-label="Units">
            {units.map((x) => (
              <li key={x.unitId}>
                <label className={s.check}>
                  <input
                    type="checkbox"
                    name="unitId"
                    value={x.unitId}
                    checked={ticked.includes(x.unitId)}
                    onChange={(e) => setTicked((t) => (e.target.checked ? [...t, x.unitId] : t.filter((id) => id !== x.unitId)))}
                  />
                  {x.label}
                </label>
              </li>
            ))}
          </ul>
          <p aria-live="polite">
            {needed > 0 ? `${hours} of ${plural(needed, "hour")}` : plural(hours, "hour")} ticked
          </p>
        </>
      ) : null}
      <Alert message={error} />
      <Submit pending={pending} label="Make the plan" busy="Making…" />
    </form>
  );
}

export function CopyForm({ offeringId, plans }: { offeringId: number; plans: Array<{ offeringId: number; label: string; topics: number }> }) {
  const { error, pending, onSubmit } = useForm(copyPlan);
  return (
    <form onSubmit={onSubmit}>
      <input type="hidden" name="offeringId" value={offeringId} />
      <select name="fromId" className={s.select} aria-label="Plan to copy" defaultValue={plans[0]?.offeringId}>
        {plans.map((x) => (
          <option key={x.offeringId} value={x.offeringId}>
            {x.label} ({plural(x.topics, "topic")})
          </option>
        ))}
      </select>
      <Alert message={error} />
      <Submit pending={pending} label="Copy the plan" busy="Copying…" />
    </form>
  );
}

// ---- The topics of a unit ------------------------------------------------------------

type Draft = TopicRow & { key: string };
let made = 0;
const newRow = (topic: string, kind: PlanKind): Draft => ({ key: `n${++made}`, planId: null, topic, kind, classes: 1 });

/** All topics of a unit at once: words, kind, number of classes and order. */
export function UnitEditor({
  offeringId,
  unitId,
  rows,
  taught,
  content,
  hours,
  minutes,
  backHref,
}: {
  offeringId: number;
  unitId: number;
  rows: TopicRow[];
  /** Topics taught already: they can be changed, not taken out. */
  taught: number[];
  /** What the syllabus prints under the unit. */
  content: string | null;
  hours: number;
  minutes: Record<PlanKind, number>;
  backHref: string;
}) {
  const [list, setList] = useState<Draft[]>(() =>
    rows.length > 0 ? rows.map((x) => ({ ...x, key: `p${x.planId}` })) : [newRow("", "theory")],
  );
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const plain = list.map(({ planId, topic, kind, classes }) => ({ planId, topic, kind, classes }));
  const read = readRows(plain);
  const was = rowsKey(rows);
  const dirty = !read.ok || rowsKey(read.rows) !== was;
  useLeaveWarning(dirty && !pending, "Leave without saving the topics?");

  const change = (key: string, value: Partial<TopicRow>) => {
    setError("");
    setList((l) => l.map((x) => (x.key === key ? { ...x, ...value } : x)));
  };
  const move = (i: number, by: number) =>
    setList((l) => {
      const next = [...l];
      [next[i], next[i + by]] = [next[i + by], next[i]];
      return next;
    });
  const all = list.map((x) => x.topic.toLowerCase()).join("\n");
  const lines = syllabusLines(content);
  const unused = lines.filter((x) => !all.includes(x.topic.toLowerCase()));
  const planned = list.reduce((n, x) => n + (x.topic.trim() ? (x.classes || 0) * minutes[x.kind] : 0), 0);

  const save = () => {
    if (!read.ok) return setError(read.error);
    start(async () => {
      const done = await saveUnitTopics({ offeringId, unitId, was, rows: read.rows });
      if (done?.error) setError(done.error);
    });
  };

  return (
    <>
      <div className={`${p.editor} ${lines.length === 0 ? p.alone : ""}`}>
        <section className={s.card}>
          <div className={p.editHead} aria-hidden>
            <span />
            <span>Topic</span>
            <span>Type</span>
            <span>Classes</span>
            <span />
          </div>
          <ol className={p.editRows}>
            {list.map((x, i) => (
              <li key={x.key} className={p.editRow}>
                <span className={p.moves}>
                  <button type="button" disabled={i === 0} onClick={() => move(i, -1)} aria-label={`Move topic ${i + 1} up`}>
                    <ArrowUp size={15} aria-hidden />
                  </button>
                  <button type="button" disabled={i === list.length - 1} onClick={() => move(i, 1)} aria-label={`Move topic ${i + 1} down`}>
                    <ArrowDown size={15} aria-hidden />
                  </button>
                </span>
                <textarea
                  rows={1}
                  className={s.textarea}
                  value={x.topic}
                  maxLength={TOPIC_LENGTH}
                  aria-label={`Topic ${i + 1}`}
                  autoFocus={x.planId === null && x.topic === "" && i === list.length - 1}
                  onChange={(e) => change(x.key, { topic: e.target.value.replace(/\n/g, " ") })}
                />
                <select
                  className={s.select}
                  value={x.kind}
                  aria-label={`Type of topic ${i + 1}`}
                  onChange={(e) => change(x.key, { kind: e.target.value as PlanKind })}
                >
                  <option value="theory">Theory</option>
                  <option value="practical">Practical</option>
                </select>
                <input
                  type="number"
                  min={1}
                  max={MOST_CLASSES}
                  className={s.input}
                  value={x.classes || ""}
                  aria-label={`Classes for topic ${i + 1}`}
                  onChange={(e) => change(x.key, { classes: Number(e.target.value) })}
                />
                {x.planId !== null && taught.includes(x.planId) ? (
                  <span className={p.wasTaught}>Taught</span>
                ) : (
                  <button
                    type="button"
                    className={p.remove}
                    aria-label={`Remove topic ${i + 1}`}
                    onClick={() => setList((l) => l.filter((y) => y.key !== x.key))}
                  >
                    <X size={17} aria-hidden />
                  </button>
                )}
              </li>
            ))}
          </ol>
          <div className={p.addRow}>
            <button
              type="button"
              className={`${s.button} ${s.ghost} ${s.small}`}
              onClick={() => setList((l) => [...l, newRow("", l.at(-1)?.kind ?? "theory")])}
            >
              <Plus size={15} aria-hidden /> Add topic
            </button>
          </div>
        </section>
        {lines.length > 0 ? (
          <aside className={`${s.card} ${p.fromSyllabus}`}>
            <h2>In the syllabus</h2>
            {unused.length > 0 ? (
              <>
                <p>Not in the plan yet. Click one to add it.</p>
                <ul>
                  {unused.map((x) => (
                    <li key={`${x.kind} ${x.topic}`}>
                      <button type="button" onClick={() => setList((l) => [...l.filter((y) => y.topic || y.planId !== null), newRow(x.topic, x.kind)])}>
                        <Plus size={15} aria-hidden />
                        <span>
                          {x.kind === "practical" ? "Practical: " : ""}
                          {x.topic}
                        </span>
                      </button>
                    </li>
                  ))}
                </ul>
              </>
            ) : (
              <p style={{ marginBottom: 0 }}>Everything is in the plan.</p>
            )}
          </aside>
        ) : null}
      </div>
      <div className={c.saveBar}>
        <Alert message={error} />
        <div>
          <span aria-live="polite">
            {hoursText(planned)} {planned === 60 ? "hour" : "hours"} planned{hours > 0 ? `, ${hours} in the syllabus` : ""}
          </span>
          <Link href={backHref} className={`${s.button} ${s.ghost}`}>
            Cancel
          </Link>
          <button type="button" className={`${s.button} ${s.primary}`} disabled={pending || !dirty} aria-busy={pending} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </>
  );
}

// ---- Taught already ------------------------------------------------------------------

export type TickUnit = {
  unitId: number;
  label: string;
  topics: Array<{
    planId: number;
    topic: string;
    /** "Taught 05/01/2027" for topics with a day already. */
    note: string | null;
    /** Marked here before, so the tick can be taken away. */
    marked: boolean;
    /** Taught in a class with attendance: nothing to tick. */
    fixed: boolean;
  }>;
};

/** For topics taught before the plan or without attendance in the ERP: ticked together with one day. */
export function TaughtBefore({
  offeringId,
  units,
  today,
  from,
  backHref,
}: {
  offeringId: number;
  units: TickUnit[];
  today: string;
  from: string | null;
  backHref: string;
}) {
  const topics = units.flatMap((x) => x.topics);
  const [ticked, setTicked] = useState(() => new Set(topics.filter((x) => x.marked).map((x) => x.planId)));
  const [date, setDate] = useState("");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const free = topics.filter((x) => !x.fixed);
  const mark = free.filter((x) => ticked.has(x.planId) && !x.marked).map((x) => x.planId);
  const undo = free.filter((x) => !ticked.has(x.planId) && x.marked).map((x) => x.planId);
  const changed = mark.length + undo.length;
  useLeaveWarning(changed > 0 && !pending, "Leave without saving?");

  const tick = (ids: number[], on: boolean) => {
    setError("");
    setTicked((t) => {
      const next = new Set(t);
      for (const id of ids) {
        if (on) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };
  const save = () => {
    if (mark.length > 0 && !date) return setError("Choose the day up to which these topics were taught.");
    start(async () => {
      const done = await saveTaughtBefore({ offeringId, date, mark, undo });
      if (done?.error) setError(done.error);
    });
  };
  return (
    <>
      <div className={`${s.card} ${p.taughtBar}`}>
        <label className={s.label} htmlFor="taught-date" style={{ margin: 0 }}>
          Taught up to
        </label>
        <input
          id="taught-date"
          type="date"
          className={s.input}
          value={date}
          min={from ?? undefined}
          max={today}
          onChange={(e) => {
            setError("");
            setDate(e.target.value);
          }}
        />
        <p>Tick the topics that were taught without attendance in the ERP.</p>
      </div>
      <section className={s.card}>
        {units.map((u) => {
          const own = u.topics.filter((x) => !x.fixed).map((x) => x.planId);
          const on = own.filter((id) => ticked.has(id)).length;
          return (
            <div key={u.unitId} className={p.tickUnit}>
              <label className={s.check}>
                <input
                  type="checkbox"
                  checked={own.length === 0 || on === own.length}
                  disabled={own.length === 0}
                  ref={(el) => {
                    if (el) el.indeterminate = on > 0 && on < own.length;
                  }}
                  onChange={(e) => tick(own, e.target.checked)}
                />
                {u.label}
              </label>
              <ul>
                {u.topics.map((x) => (
                  <li key={x.planId}>
                    <label className={s.check}>
                      <input
                        type="checkbox"
                        checked={x.fixed || ticked.has(x.planId)}
                        disabled={x.fixed}
                        onChange={(e) => tick([x.planId], e.target.checked)}
                      />
                      <span>
                        {x.topic}
                        {x.note ? <small>{x.note}</small> : null}
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            </div>
          );
        })}
      </section>
      <div className={c.saveBar}>
        <Alert message={error} />
        <div>
          <span aria-live="polite">{changed > 0 ? `${plural(changed, "topic")} changed` : "Nothing changed"}</span>
          <Link href={backHref} className={`${s.button} ${s.ghost}`}>
            Cancel
          </Link>
          <button type="button" className={`${s.button} ${s.primary}`} disabled={pending || changed === 0} aria-busy={pending} onClick={save}>
            {pending ? "Saving…" : "Save"}
          </button>
        </div>
      </div>
    </>
  );
}

// ---- One topic -----------------------------------------------------------------------

export function DetailsForm({ offeringId, planId, value, after }: { offeringId: number; planId: number; value: Details; after?: ReactNode }) {
  const { error, pending, onSubmit } = useForm(saveTopicDetails);
  const [changed, setChanged] = useState(false);
  useLeaveWarning(changed && !pending, "Leave without saving the lesson plan?");
  return (
    <form className={`${s.card} ${p.details}`} onSubmit={onSubmit} onChange={() => setChanged(true)}>
      <input type="hidden" name="offeringId" value={offeringId} />
      <input type="hidden" name="planId" value={planId} />
      {DETAILS.map((x) => (
        <div key={x.name} className={x.big ? p.big : undefined}>
          <label className={s.label} htmlFor={`d-${x.name}`}>
            {x.label} <span className={s.optional}>Optional</span>
          </label>
          <textarea
            id={`d-${x.name}`}
            name={x.name}
            maxLength={x.max}
            defaultValue={value[x.name] ?? ""}
            placeholder={x.example}
            className={s.textarea}
          />
        </div>
      ))}
      <div className={p.wide}>
        <Alert message={error} />
        <div className={p.detailsFoot}>
          <Submit pending={pending} label="Save" busy="Saving…" />
          {after}
        </div>
      </div>
    </form>
  );
}
