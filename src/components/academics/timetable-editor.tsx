"use client";

import { ArrowDown, ArrowUp, Check, Coffee, Plus, Trash2, Undo2, Users } from "lucide-react";
import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";

import a from "@/components/admissions/admissions.module.css";
import { SkyMore } from "@/components/sky/more-menu";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import st from "@/components/students/students.module.css";
import {
  addRow,
  breaksOf,
  changeEnd,
  changeLength,
  changeMinutes,
  changeStart,
  classesWanted,
  classNumbers,
  closeFree,
  copyRows,
  emptyRow,
  freeTimes,
  inOrder,
  LONGEST_NAME,
  minutesLong,
  missingIn,
  sameRow,
  swapRow,
  weekProblems,
  type ClassLengths,
  type DayRow,
  type Missing,
  type OtherClass,
} from "@/lib/day-list-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { studentWeek } from "@/lib/timetable-grid-rules";
import { WEEKDAYS } from "@/lib/timetable-rules";

import c from "./academics.module.css";
import type { FormAction } from "./timetable-forms";

type Kind = { valueId: number; code: string; label: string; part: string | null };
export type EditorSubject = {
  offeringId: number;
  code: string;
  title: string;
  /** Who teaches each part ("theory"). */
  teachers: Record<string, number[]>;
  /** Hours each part needs, and what each section had so far (0 when the batch has none). */
  needs: Array<{ part: string; label: string; needed: number; sections: Record<number, { held: number; weeks: number }> }>;
};
type Week = { rows: DayRow[]; lengths: ClassLengths };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A time that counts once it is typed in full: on leaving the box, or Enter. */
function TimeBox({ label, value, bad, onDone }: { label: string; value: string; bad: boolean; onDone: (v: string) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      type="time"
      aria-label={label}
      aria-invalid={bad || undefined}
      value={typed ?? value}
      className={s.input}
      onChange={(e) => setTyped(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      onBlur={() => {
        if (typed !== null && typed !== value) onDone(typed);
        setTyped(null);
      }}
    />
  );
}

function MinutesBox({ label, value, onDone }: { label: string; value: number | null; onDone: (n: number | null) => void }) {
  const [typed, setTyped] = useState<string | null>(null);
  return (
    <input
      type="number"
      inputMode="numeric"
      min={1}
      max={480}
      aria-label={label}
      value={typed ?? value ?? ""}
      className={s.input}
      onChange={(e) => setTyped(e.target.value)}
      onKeyDown={(e) => {
        if (e.key === "Enter") e.currentTarget.blur();
      }}
      onBlur={() => {
        const n = Number(typed);
        if (typed === "" && value !== null) onDone(null);
        else if (typed !== null && Number.isInteger(n) && n > 0 && n <= 480 && n !== value) onDone(n);
        setTyped(null);
      }}
    />
  );
}

/** A batch's week as one list per day: classes and breaks in order, times filled in, saved once. */
export function TimetableEditor({
  action,
  returnTo,
  batchId,
  ayId,
  course,
  stamp,
  rows: savedRows,
  lengths: savedLengths,
  subjects,
  kinds,
  teachers,
  ownOnly,
  sections,
  others,
  today,
}: {
  action: FormAction;
  returnTo: string;
  batchId: number;
  ayId: number;
  course: string;
  stamp: string;
  rows: DayRow[];
  lengths: ClassLengths;
  subjects: EditorSubject[];
  kinds: Kind[];
  /** `left`: no longer works here, but still has a class. */
  teachers: Array<{ staffId: number; name: string; left: boolean }>;
  /** Only the teachers already chosen for a subject: somebody else chooses them. */
  ownOnly: boolean;
  sections: Array<{ sectionId: number; name: string }>;
  others: OtherClass[];
  today: string;
}) {
  const [week, setWeek] = useState<Week>({ rows: savedRows, lengths: savedLengths });
  const [past, setPast] = useState<Week[]>([]);
  const [asked, setAsked] = useState(false);
  const [focus, setFocus] = useState<string | null>(null);
  const nextKey = useRef(0);
  const [state, run] = useActionState(action, null);
  const [pending, startTransition] = useTransition();
  const { rows, lengths } = week;

  // A row just added is where the typing goes on.
  useEffect(() => {
    if (!focus) return;
    document.getElementById(focus)?.querySelector<HTMLElement>("select, input")?.focus();
  }, [focus]);

  const newKey = () => `n${(nextKey.current += 1)}`;
  const set = (next: Week) => {
    setPast((all) => [...all, week]);
    setWeek(next);
  };
  const dayRows = (day: number) => rows.filter((x) => x.day === day);
  const setDay = (day: number, next: DayRow[]) => set({ ...week, rows: [...rows.filter((x) => x.day !== day), ...next] });

  const kindOf = (typeId: number | null) => kinds.find((k) => k.valueId === typeId);
  const usual = (typeId: number | null) => lengths[kindOf(typeId)?.code ?? ""] ?? null;
  const titleOf = (id: number | null) => subjects.find((x) => x.offeringId === id)?.title ?? "Another class";

  const saved = useMemo(() => new Map(savedRows.map((x) => [x.key, x])), [savedRows]);
  const isChanged = (x: DayRow) => {
    const was = saved.get(x.key);
    return !was || !sameRow(was, x);
  };
  const missing = new Map(
    rows
      .filter(isChanged)
      .map((x) => [
        x.key,
        missingIn(x, {
          canTeach: (id) => teachers.some((t) => t.staffId === id && !t.left),
          needsTeacher: (id) => kindOf(id)?.code !== "free",
        }),
      ]),
  );
  const problems = weekProblems({
    rows,
    isChanged,
    others,
    names: {
      subject: titleOf,
      teacher: (id) => teachers.find((t) => t.staffId === id)?.name ?? "The teacher",
      section: (id) => sections.find((x) => x.sectionId === id)?.name ?? "",
    },
  });
  const open = [...missing].filter(([, m]) => m.length > 0).map(([key]) => key);
  const gone = savedRows.filter((x) => !rows.some((y) => y.key === x.key));
  const dirty = gone.length > 0 || rows.some(isChanged) || JSON.stringify(lengths) !== JSON.stringify(savedLengths);
  useLeaveWarning(dirty && !pending, "Leave without saving the timetable?");

  // ---- What the buttons do

  const add = (day: number, isBreak: boolean, after?: string) => {
    const key = newKey();
    const theory = kinds.find((k) => k.code === "theory") ?? kinds[0];
    // A new day starts when the day before it on the list does.
    const before = WEEKDAYS.filter((d) => d.day < day).findLast((d) => dayRows(d.day).length > 0) ?? WEEKDAYS.find((d) => dayRows(d.day).length > 0);
    const first = dayRows(day).length === 0 && before ? (inOrder(dayRows(before.day)).find((x) => x.start)?.start ?? "") : "";
    const row = emptyRow(key, day, isBreak ? { isBreak } : { typeId: theory?.valueId ?? null, start: first });
    setDay(day, addRow(dayRows(day), row, isBreak ? null : usual(row.typeId), after));
    setFocus(key);
  };
  const edit = (x: DayRow, more: Partial<DayRow>) => setDay(x.day, dayRows(x.day).map((y) => (y.key === x.key ? { ...y, ...more } : y)));
  /** The only teacher of a part is chosen by itself. */
  const teacherFor = (offeringId: number | null, typeId: number | null) => {
    const own = subjects.find((x) => x.offeringId === offeringId)?.teachers[kindOf(typeId)?.part ?? ""] ?? [];
    return own.length === 1 ? own[0] : null;
  };
  const chooseSubject = (x: DayRow, offeringId: number) => edit(x, { offeringId, staffId: teacherFor(offeringId, x.typeId) });
  const chooseKind = (x: DayRow, typeId: number) => {
    const next = dayRows(x.day).map((y) => (y.key === x.key ? { ...y, typeId, staffId: teacherFor(y.offeringId, typeId) ?? y.staffId } : y));
    const long = minutesLong(x);
    const minutes = usual(typeId);
    setDay(x.day, minutes && (long === null || long === usual(x.typeId)) ? changeMinutes(next, x.key, minutes) : next);
  };
  const setLength = (kind: Kind, minutes: number | null) => {
    const next = { ...lengths };
    if (minutes === null) delete next[kind.code];
    else next[kind.code] = minutes;
    set({
      lengths: next,
      rows: minutes === null ? rows : WEEKDAYS.flatMap((d) => changeLength(dayRows(d.day), kind.valueId, lengths[kind.code] ?? null, minutes)),
    });
  };
  const beside = (x: DayRow) => {
    const key = newKey();
    const taken = dayRows(x.day).filter((y) => !y.isBreak && y.start === x.start).map((y) => y.sectionId);
    const free = sections.find((y) => !taken.includes(y.sectionId));
    const row = emptyRow(key, x.day, { typeId: x.typeId, sectionId: free?.sectionId ?? null, start: x.start, end: x.end });
    setDay(x.day, addRow(dayRows(x.day), row, null, x.key));
    setFocus(key);
  };
  const copyDay = (from: number, to: number[]) =>
    set({ ...week, rows: [...rows.filter((x) => !to.includes(x.day)), ...to.flatMap((day) => copyRows(dayRows(from), day, newKey))] });

  const save = () => {
    const first = inOrder(rows).find((x) => problems.has(x.key) || open.includes(x.key));
    if (first) {
      setAsked(true);
      document.getElementById(first.key)?.scrollIntoView({ block: "center", behavior: "smooth" });
      return;
    }
    const data = new FormData();
    data.set("returnTo", returnTo);
    data.set("batchId", String(batchId));
    data.set("ayId", String(ayId));
    data.set(
      "plan",
      JSON.stringify({
        stamp,
        lengths,
        breaks: breaksOf(rows),
        rows: rows
          .filter((x) => !x.isBreak)
          .map(({ slotId, day, offeringId, typeId, staffId, sectionId, start, end }) => ({ slotId, day, offeringId, typeId, staffId, sectionId, start, end })),
      }),
    );
    startTransition(() => run(data));
  };

  // ---- Classes each subject still needs

  const everyone = sections.length > 0 ? sections.map((x) => x.sectionId) : [0];
  const counts = subjects.flatMap((x) => {
    const mine = rows.filter((y) => !y.isBreak && y.offeringId === x.offeringId && y.start && y.end);
    const parts = [
      ...x.needs,
      // On the week, though the curriculum asks for no hours.
      ...[...new Set(mine.map((y) => kindOf(y.typeId)?.part))].flatMap((part) =>
        part && !x.needs.some((n) => n.part === part)
          ? [{ part, label: kinds.find((k) => k.part === part)?.label ?? "", needed: null, sections: {} as EditorSubject["needs"][number]["sections"] }]
          : [],
      ),
    ];
    return parts.map((n) => {
      const here = mine.filter((y) => kindOf(y.typeId)?.part === n.part);
      const minutes = kinds.map((k) => (k.part === n.part ? lengths[k.code] : undefined)).find((m) => m) ?? null;
      const long = minutes ?? (here.length > 0 ? here.reduce((sum, y) => sum + (minutesLong(y) ?? 0), 0) / here.length : null);
      const all = everyone.map((id) => {
        const hours = studentWeek(here.map((y) => ({ startTime: y.start, endTime: y.end, sectionId: y.sectionId })), id === 0 ? [] : [id]).least;
        const of = n.sections[id];
        const want = n.needed === null || !of ? null : classesWanted({ needed: n.needed, held: of.held, weeks: of.weeks, minutes: long });
        return {
          // Too few hours for a class every week.
          few: want === 0 && n.needed !== null && of && n.needed > of.held ? Math.round(n.needed - of.held) : null,
          has: long ? Math.round((hours * 60) / long) : 0,
          want,
        };
      });
      // The section that lacks most.
      const [least] = all.sort((p, q) => (q.want ?? 0) - q.has - ((p.want ?? 0) - p.has));
      return { key: `${x.offeringId}:${n.part}`, title: x.title, label: n.label, isTheory: n.part === "theory", ...least };
    });
  });

  // ---- One row

  const teacherOption = (t: { staffId: number; name: string; left: boolean }) => (
    <option key={t.staffId} value={t.staffId} disabled={t.left}>
      {t.name}
      {t.left ? " (left)" : ""}
    </option>
  );
  const teacherList = (x: DayRow) => {
    const own = subjects.find((y) => y.offeringId === x.offeringId)?.teachers[kindOf(x.typeId)?.part ?? ""] ?? [];
    const listed = teachers.filter((t) => !t.left || t.staffId === x.staffId);
    const mine = listed.filter((t) => own.includes(t.staffId));
    const rest = listed.filter((t) => !own.includes(t.staffId) && (!ownOnly || t.staffId === x.staffId));
    const nobody = ownOnly && x.offeringId !== null && mine.length + rest.length === 0;
    return (
      <>
        <option value="" disabled>
          {nobody ? "No teacher yet" : "Teacher…"}
        </option>
        {mine.length > 0 ? <optgroup label="Teaches this subject">{mine.map(teacherOption)}</optgroup> : null}
        {rest.length > 0 ? <optgroup label={mine.length > 0 ? "Other teachers" : "Teachers"}>{rest.map(teacherOption)}</optgroup> : null}
      </>
    );
  };

  const line = (x: DayRow, i: number, list: DayRow[], number: number | undefined) => {
    const wrong = problems.get(x.key) ?? [];
    const lacks = (m: Missing) => asked && !!missing.get(x.key)?.includes(m);
    const need = asked && (missing.get(x.key)?.length ?? 0) > 0;
    const name = x.isBreak ? x.name || "Break" : x.offeringId ? titleOf(x.offeringId) : "New class";
    const dates = [x.validFrom && x.validFrom > today ? `From ${formatIndiaDate(x.validFrom)}` : "", x.validTo ? `Until ${formatIndiaDate(x.validTo)}` : ""]
      .filter(Boolean)
      .join(", ");
    const day = dayRows(x.day);
    const times = (
      <>
        <TimeBox
          label={`${name} starts`}
          value={x.start}
          bad={lacks("start")}
          onDone={(v) => setDay(x.day, changeStart(day, x.key, v, x.isBreak ? null : usual(x.typeId)))}
        />
        <TimeBox label={`${name} ends`} value={x.end} bad={lacks("end")} onDone={(v) => setDay(x.day, changeEnd(day, x.key, v))} />
      </>
    );
    return (
      <li key={x.key} id={x.key} className={`${c.lesson} ${x.isBreak ? c.lessonBreak : ""} ${wrong.length > 0 ? c.lessonWrong : ""}`}>
        {x.isBreak ? (
          <>
            <Coffee size={16} aria-hidden />
            <input
              type="text"
              aria-label="Name of the break"
              placeholder="Name of the break"
              maxLength={LONGEST_NAME}
              aria-invalid={lacks("name") || undefined}
              value={x.name}
              className={`${s.input} ${c.lessonName}`}
              onChange={(e) => setWeek({ ...week, rows: rows.map((y) => (y.key === x.key ? { ...y, name: e.target.value } : y)) })}
            />
            <label className={c.lessonMinutes}>
              <MinutesBox
                label={`Minutes of ${name}`}
                value={minutesLong(x)}
                onDone={(n) => (n ? setDay(x.day, changeMinutes(day, x.key, n)) : undefined)}
              />
              min
            </label>
          </>
        ) : (
          <>
            <b className={c.lessonNo}>{number}</b>
            <select
              aria-label="Subject"
              aria-invalid={lacks("subject") || undefined}
              value={x.offeringId ?? ""}
              onChange={(e) => chooseSubject(x, Number(e.target.value))}
              className={`${s.select} ${c.lessonSubject}`}
            >
              <option value="" disabled>
                Subject…
              </option>
              {subjects.map((y) => (
                <option key={y.offeringId} value={y.offeringId}>
                  {y.code} {y.title}
                </option>
              ))}
            </select>
            <select
              aria-label="Type"
              aria-invalid={lacks("type") || undefined}
              value={x.typeId ?? ""}
              onChange={(e) => chooseKind(x, Number(e.target.value))}
              className={`${s.select} ${c.lessonKind}`}
            >
              {x.typeId === null ? (
                <option value="" disabled>
                  Type…
                </option>
              ) : null}
              {kinds
                .filter((k) => k.code !== "free" || k.valueId === x.typeId)
                .map((k) => (
                  <option key={k.valueId} value={k.valueId}>
                    {k.label}
                  </option>
                ))}
            </select>
            <select
              aria-label="Teacher"
              aria-invalid={lacks("teacher") || undefined}
              value={x.staffId ?? ""}
              onChange={(e) => edit(x, { staffId: Number(e.target.value) })}
              className={`${s.select} ${c.lessonTeacher}`}
            >
              {teacherList(x)}
            </select>
            {sections.length > 0 ? (
              <select
                aria-label="For"
                value={x.sectionId ?? ""}
                onChange={(e) => edit(x, { sectionId: Number(e.target.value) || null })}
                className={`${s.select} ${c.lessonFor}`}
              >
                <option value="">All</option>
                {sections.map((y) => (
                  <option key={y.sectionId} value={y.sectionId}>
                    Section {y.name}
                  </option>
                ))}
              </select>
            ) : null}
          </>
        )}
        <span className={c.lessonTimes}>{times}</span>
        <SkyMore
          label={`More for ${name}`}
          items={[
            { key: "class", label: "Add class after", icon: <Plus size={16} aria-hidden />, onPress: () => add(x.day, false, x.key) },
            { key: "break", label: "Add break after", icon: <Coffee size={16} aria-hidden />, onPress: () => add(x.day, true, x.key) },
            ...(!x.isBreak && sections.length > 1 && x.sectionId !== null
              ? [{ key: "beside", label: "Same time, other section", icon: <Users size={16} aria-hidden />, onPress: () => beside(x) }]
              : []),
            ...(i > 0 ? [{ key: "up", label: "Move up", icon: <ArrowUp size={16} aria-hidden />, onPress: () => setDay(x.day, swapRow(day, x.key, -1)) }] : []),
            ...(i < list.length - 1
              ? [{ key: "down", label: "Move down", icon: <ArrowDown size={16} aria-hidden />, onPress: () => setDay(x.day, swapRow(day, x.key, 1)) }]
              : []),
            {
              key: "remove",
              label: "Remove",
              icon: <Trash2 size={16} aria-hidden />,
              onPress: () => setDay(x.day, day.filter((y) => y.key !== x.key)),
            },
          ]}
        />
        {wrong.length > 0 || need || dates ? (
          <p className={c.lessonNote}>
            {dates ? <span>{dates}</span> : null}
            {wrong.map((w) => (
              <strong key={w}>{w}</strong>
            ))}
            {need ? <strong>Fill in the empty boxes</strong> : null}
          </p>
        ) : null}
      </li>
    );
  };

  const filled = WEEKDAYS.filter((d) => dayRows(d.day).length > 0);
  const ghost = `${s.button} ${s.ghost} ${s.small}`;
  const wrongN = problems.size;
  const changedN = rows.filter(isChanged).length;

  return (
    <>
      <section className={`${s.card} ${s.rise} ${c.lengths}`}>
        <h2>
          Class length
          <small>{course}, all years</small>
        </h2>
        <div>
          {kinds
            .filter((k) => k.code !== "free")
            .map((k) => (
              <label key={k.valueId}>
                <span>{k.label}</span>
                <span className={c.lessonMinutes}>
                  <MinutesBox label={`Minutes of a ${k.label} class`} value={lengths[k.code] ?? null} onDone={(n) => setLength(k, n)} />
                  min
                </span>
              </label>
            ))}
        </div>
      </section>

      <div className={c.editor}>
        <div className={c.dayCards}>
          {WEEKDAYS.map((d) => {
            const mine = inOrder(dayRows(d.day));
            const numbers = classNumbers(mine);
            const free = new Map(freeTimes(mine).map((x) => [x.after, x]));
            const targets = WEEKDAYS.filter((x) => x.day !== d.day);
            const empty = targets.filter((x) => x.day !== 7 && dayRows(x.day).length === 0);
            return (
              <section key={d.day} className={`${s.card} ${c.dayCard} ${sections.length > 0 ? c.withSections : ""}`} aria-label={d.label}>
                <header>
                  <h2>{d.label}</h2>
                  {mine.length > 0 ? <small>{plural(numbers.size, "class", "classes")}</small> : null}
                  <span />
                  <button type="button" className={ghost} onClick={() => add(d.day, false)}>
                    <Plus size={15} aria-hidden /> Add class
                  </button>
                  {mine.length > 0 ? (
                    <>
                      <button type="button" className={ghost} onClick={() => add(d.day, true)}>
                        <Coffee size={15} aria-hidden /> Add break
                      </button>
                      <select
                        aria-label={`Copy ${d.label} to`}
                        value=""
                        onChange={(e) => copyDay(d.day, e.target.value === "all" ? empty.map((x) => x.day) : [Number(e.target.value)])}
                        className={`${s.select} ${c.copyFrom}`}
                      >
                        <option value="" disabled>
                          Copy to…
                        </option>
                        {empty.length > 1 ? <option value="all">All empty days ({empty.map((x) => x.short).join(", ")})</option> : null}
                        {targets.map((x) => {
                          const n = dayRows(x.day).filter((y) => !y.isBreak).length;
                          return (
                            <option key={x.day} value={x.day}>
                              {x.label}
                              {n > 0 ? ` (replaces ${plural(n, "class", "classes")})` : ""}
                            </option>
                          );
                        })}
                      </select>
                    </>
                  ) : filled.length > 0 ? (
                    <select
                      aria-label={`Copy another day to ${d.label}`}
                      value=""
                      onChange={(e) => copyDay(Number(e.target.value), [d.day])}
                      className={`${s.select} ${c.copyFrom}`}
                    >
                      <option value="" disabled>
                        Copy from…
                      </option>
                      {filled.map((x) => (
                        <option key={x.day} value={x.day}>
                          {x.label}
                        </option>
                      ))}
                    </select>
                  ) : null}
                </header>
                {mine.length > 0 ? (
                  <>
                    <div className={`${c.lesson} ${c.lessonHead}`} aria-hidden>
                      <span>No.</span>
                      <span>Subject</span>
                      <span>Type</span>
                      <span>Teacher</span>
                      {sections.length > 0 ? <span>For</span> : null}
                      <span className={c.lessonTimes}>
                        <span>Start</span>
                        <span>End</span>
                      </span>
                    </div>
                    <ol>
                      {mine.flatMap((x, i) => {
                        const gap = free.get(x.key);
                        return [
                          line(x, i, mine, numbers.get(x.key)),
                          gap ? (
                            <li key={`f${x.key}`} className={c.freeTime}>
                              <span>
                                Free {gap.start}–{gap.end}
                              </span>
                              <button type="button" onClick={() => setDay(d.day, closeFree(dayRows(d.day), gap))}>
                                Move the rest up
                              </button>
                            </li>
                          ) : null,
                        ];
                      })}
                    </ol>
                  </>
                ) : null}
              </section>
            );
          })}
        </div>

        <aside className={`${s.card} ${c.needs}`}>
          <div className={`${a.cardHead} ${st.pad}`}>
            <h2>Classes a week</h2>
          </div>
          <ul>
            {counts.map((x) => (
              <li key={x.key}>
                <span>
                  <strong>{x.title}</strong>
                  {x.isTheory ? null : <small>{x.label}</small>}
                </span>
                <span className={x.want === null || (x.few && !x.has) ? c.quiet : x.has === x.want ? c.needsDone : c.missing}>
                  {x.want !== null && x.has === x.want && !x.few ? <Check size={14} aria-hidden /> : null}
                  {x.want === null || (x.few && !x.has) ? x.has || (x.few ? `${plural(x.few, "hour")} in all` : "–") : `${x.has} of ${x.want}`}
                </span>
              </li>
            ))}
          </ul>
          <p>On the list, of those needed each week</p>
        </aside>
      </div>

      <div className={c.saveBar}>
        {state?.error && !pending ? (
          <div className={`${s.banner} ${s.bannerError}`} role="alert">
            {state.error}
          </div>
        ) : null}
        <div>
          <strong role="status" className={wrongN > 0 ? c.saveWrong : undefined}>
            {wrongN > 0
              ? `${plural(wrongN, "row")} to fix`
              : asked && open.length > 0
                ? `${plural(open.length, "row")} not filled in yet`
                : dirty
                  ? [changedN > 0 ? `${plural(changedN, "row")} new or changed` : "", gone.length > 0 ? `${gone.length} removed` : ""].filter(Boolean).join(", ") ||
                    "Class length changed"
                  : "No changes yet"}
          </strong>
          <button
            type="button"
            className={`${s.button} ${s.ghost}`}
            disabled={past.length === 0 || pending}
            onClick={() => {
              setWeek(past[past.length - 1]);
              setPast(past.slice(0, -1));
            }}
          >
            <Undo2 size={16} aria-hidden /> Undo
          </button>
          <button type="button" className={`${s.button} ${s.primary}`} disabled={!dirty || pending} onClick={save}>
            {pending ? "Saving…" : "Save timetable"}
          </button>
        </div>
      </div>
    </>
  );
}
