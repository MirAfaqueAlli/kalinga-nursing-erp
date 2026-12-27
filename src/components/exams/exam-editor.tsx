"use client";

import { Check, Plus } from "lucide-react";
import Link from "next/link";
import { useMemo, useState, useTransition } from "react";

import { closeDialog, SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import { saveExamAction } from "@/app/(app)/exams/schedule-actions";
import { ordinalYear } from "@/lib/batch-rules";
import type { MarksBy } from "@/lib/exam-rules";
import {
  dayNotes,
  examName,
  looksFinal,
  NO_DAYS,
  paperClashes,
  paperError,
  paperId,
  shortList,
  spreadDates,
  weekday,
  type DraftPaper,
  type ExamDraft,
} from "@/lib/exam-schedule-rules";
import type { ExamBatch, ExamSubject } from "@/lib/exam-schedule";
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";

import x from "./exams.module.css";

type Saved = Omit<ExamDraft, "kind"> & { kind: ExamDraft["kind"] | "supplementary"; status: string; examTypeIds: number[]; locked: string[] };
type Typed = Partial<Pick<DraftPaper, "date" | "start" | "end" | "max" | "pass">> & { on?: boolean };
type Row = DraftPaper & { id: string; on: boolean; fixed: boolean; hasMarks: boolean; subject: ExamSubject; inCurriculum: boolean };

const EMPTY = { first: "", every: "1", start: "", end: "", max: "", pass: "" };
const lowerFirst = (t: string) => t.charAt(0).toLowerCase() + t.slice(1);
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

/** Make or change an exam: type, batch, choices, and all its papers on one page. */
export function ExamEditor({
  batches,
  types,
  exam,
  today,
  typesHref,
  ready,
}: {
  batches: ExamBatch[];
  types: Array<{ examTypeId: number; name: string }>;
  exam: Saved | null;
  today: string;
  /** Where exam types are added; null when this person may not. */
  typesHref: string | null;
  ready: boolean;
}) {
  const again = exam?.kind === "supplementary";
  const live = !!exam && exam.status !== "draft";
  const [batchId, setBatchId] = useState(exam?.batchId ?? (batches.length === 1 ? batches[0].batchId : 0));
  const batch = batches.find((b) => b.batchId === batchId) ?? null;
  const [termKey, setTermKey] = useState(exam ? `${exam.ayId}:${exam.yearNo}` : "");
  const term = batch?.terms.find((t) => `${t.ayId}:${t.yearNo}` === termKey) ?? batch?.terms[0] ?? null;
  const [typeIds, setTypeIds] = useState<number[]>(exam?.examTypeIds ?? []);
  const [name, setName] = useState<string | null>(exam?.name ?? null);
  const [kind, setKind] = useState<ExamDraft["kind"] | null>(exam ? (exam.kind === "final" ? "final" : "internal") : null);
  const [noClasses, setNoClasses] = useState(exam?.noClasses ?? false);
  const [ticket, setTicket] = useState<boolean | null>(exam?.hallTicket ?? null);
  const [marksBy, setMarksBy] = useState<MarksBy>(exam?.marksBy ?? "teachers");
  const [counts, setCounts] = useState<boolean | null>(exam?.counts ?? null);
  const [internal, setInternal] = useState<boolean | null>(exam?.marksBy === "office" ? exam.withInternal : null);
  const [typed, setTyped] = useState<Record<string, Typed>>(() =>
    Object.fromEntries((exam?.papers ?? []).map(({ date, start, end, max, pass, ...p }) => [paperId(p), { on: true, date, start, end, max, pass }])),
  );
  const [all, setAll] = useState(EMPTY);
  const [dirty, setDirty] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const [asking, setAsking] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();
  useLeaveWarning(dirty && !pending, "Leave without saving this exam?");

  const chosen = types.filter((t) => typeIds.includes(t.examTypeId));
  const names = chosen.map((t) => t.name);
  const days = batch?.days ?? NO_DAYS;
  const isFinal = again || (kind ?? (chosen.some((t) => looksFinal(t.name)) ? "final" : "internal")) === "final";
  // A board gives its own hall ticket.
  const hallTicket = ticket ?? (isFinal && marksBy === "teachers");
  const partOf = (sub: ExamSubject, typeId: number) => sub.parts.find((p) => p.examTypeId === typeId && p.max > 0);
  const canCount = !!term && chosen.some((t) => term.subjects.some((sub) => partOf(sub, t.examTypeId)));
  const already = term?.counted.filter((c) => typeIds.includes(c.examTypeId)) ?? [];
  const counting = canCount && (counts ?? already.length === 0);
  // A board gives one total with the internal marks, unless those are a paper of this exam themselves.
  const totalOf = (sub: ExamSubject, typeId: number) => {
    const total = partOf(sub, typeId)?.total;
    return total && !typeIds.includes(total.internalTypeId) ? total : null;
  };
  const canTotal = !again && marksBy === "office" && counting && !!term && chosen.some((t) => term.subjects.some((sub) => totalOf(sub, t.examTypeId)));
  const withInternal = canTotal && (internal ?? true);
  const shownName = name ?? (term && chosen.length ? examName(names, ordinalYear(term.yearNo), term.ayLabel) : "");

  const saved = useMemo(() => new Set((exam?.papers ?? []).map(paperId)), [exam]);
  const groups = chosen.map((t) => {
    const some = !!term?.subjects.some((sub) => partOf(sub, t.examTypeId));
    const rows = (term?.subjects ?? []).flatMap((sub): Row[] => {
      const id = paperId({ offeringId: sub.offeringId, examTypeId: t.examTypeId });
      if (again && !saved.has(id)) return [];
      const own = typed[id] ?? {};
      const single = partOf(sub, t.examTypeId);
      const part = (withInternal && totalOf(sub, t.examTypeId)) || single;
      const fixed = again || (counting && !!part);
      return [
        {
          id,
          offeringId: sub.offeringId,
          examTypeId: t.examTypeId,
          subject: sub,
          inCurriculum: !!part,
          fixed,
          hasMarks: exam?.locked.includes(id) ?? false,
          on: own.on ?? (exam?.examTypeIds.includes(t.examTypeId) ? false : some ? !!part : true),
          date: own.date ?? "",
          start: own.start ?? "",
          end: own.end ?? "",
          max: fixed && part && !again ? String(part.max) : (own.max ?? (part ? String(part.max) : "")),
          pass: fixed && part && !again ? String(part.pass) : (own.pass ?? (part ? String(part.pass) : "")),
        },
      ];
    });
    return { ...t, rows };
  });
  const rows = groups.flatMap((g) => g.rows).filter((r) => r.on);
  const label = (r: { offeringId: number; examTypeId: number }) => {
    const title = term?.subjects.find((sub) => sub.offeringId === r.offeringId)?.title ?? "";
    return chosen.length > 1 ? `${title} (${types.find((t) => t.examTypeId === r.examTypeId)?.name})` : title;
  };
  const clashes = paperClashes(rows, days.others, label);
  const wrongOf = (r: Row, full: boolean) => paperError(r, full) ?? clashes.get(r.id) ?? null;
  const wrong = rows.filter((r) => wrongOf(r, showMissing || live));
  const notes = rows.flatMap((r) => dayNotes(r.date, days, today).map((n) => `${label(r)}, ${formatIndiaDate(r.date)}: ${n}`));
  const dated = rows.map((r) => r.date).filter(isValidIsoDate).sort();

  const change = <T,>(set: (v: T) => void) => (v: T) => {
    set(v);
    setDirty(true);
    setError(null);
  };
  const type = (id: string, v: Typed) => change(setTyped)({ ...typed, [id]: { ...typed[id], ...v } });
  const fillAll = () => {
    const dates = spreadDates(all.first, Number(all.every), rows.length, days);
    const next = { ...typed };
    rows.forEach((r, i) => {
      next[r.id] = {
        ...next[r.id],
        ...(all.first && dates[i] ? { date: dates[i] } : {}),
        ...(all.start ? { start: all.start } : {}),
        ...(all.end ? { end: all.end } : {}),
        ...(all.max && !r.fixed && !r.hasMarks ? { max: all.max } : {}),
        ...(all.pass && !r.fixed && !r.hasMarks ? { pass: all.pass } : {}),
      };
    });
    change(setTyped)(next);
    setAll(EMPTY);
  };

  const missing = !batch ? "Choose a batch" : chosen.length === 0 ? "Choose the exam type" : rows.length === 0 ? "Tick at least one subject" : shownName.trim().length < 3 ? "Give the exam a name" : null;
  const save = (publish: boolean) => {
    if (missing || !batch || !term) return setError(`${missing}.`);
    startTransition(async () => {
      const res = await saveExamAction(
        {
          examId: exam?.examId ?? null,
          was: exam?.was ?? null,
          batchId: batch.batchId,
          ayId: term.ayId,
          yearNo: term.yearNo,
          name: shownName,
          kind: isFinal ? "final" : "internal",
          noClasses,
          hallTicket,
          marksBy,
          counts: counting,
          withInternal,
          papers: rows.map(({ offeringId, examTypeId, date, start, end, max, pass }) => ({ offeringId, examTypeId, date, start, end, max, pass })),
        },
        publish,
      );
      // Only a refusal comes back; saving leads to the exam's page.
      if (res?.error) {
        setError(res.error);
        setAsking(false);
      }
    });
  };
  const askPublish = () => {
    setShowMissing(true);
    if (missing) return setError(`${missing}.`);
    const bad = rows.filter((r) => wrongOf(r, true));
    if (bad.length) {
      setError(`${plural(bad.length, "paper")} not ready: ${shortList(bad.map((r) => `${label(r)}: ${lowerFirst(wrongOf(r, true)!)}`))}.`);
      return;
    }
    setError(null);
    setAsking(true);
  };

  const text = (r: Row, field: "max" | "pass", aria: string) =>
    r.fixed || r.hasMarks ? (
      <span className={x.fixed} title={r.hasMarks ? "Has marks already" : "From the Curriculum"}>
        {r[field] || "–"}
      </span>
    ) : (
      <input
        className={s.input}
        inputMode="numeric"
        maxLength={4}
        value={r[field]}
        onChange={(e) => type(r.id, { [field]: e.target.value })}
        aria-label={`${aria}, ${label(r)}`}
      />
    );

  return (
    <div className={s.stack}>
      <section className={`${s.card} ${s.cardPad}`}>
        <div className={s.fieldGrid}>
          <label className={s.span2}>
            <span className={s.label}>Batch</span>
            {exam ? (
              <span className={x.still}>{batch?.name}</span>
            ) : (
              <select className={s.select} value={batchId || ""} onChange={(e) => { change(setBatchId)(Number(e.target.value)); setTermKey(""); }}>
                <option value="" disabled>
                  Choose…
                </option>
                {batches.map((b) => (
                  <option key={b.batchId} value={b.batchId}>
                    {b.name}
                  </option>
                ))}
              </select>
            )}
          </label>
          <label className={s.span2}>
            <span className={s.label}>Year</span>
            {exam || (batch?.terms.length ?? 0) < 2 ? (
              <span className={x.still}>{term ? `${ordinalYear(term.yearNo)}, ${term.ayLabel}` : "–"}</span>
            ) : (
              <select className={s.select} value={term ? `${term.ayId}:${term.yearNo}` : ""} onChange={(e) => change(setTermKey)(e.target.value)}>
                {batch!.terms.map((t) => (
                  <option key={`${t.ayId}:${t.yearNo}`} value={`${t.ayId}:${t.yearNo}`}>
                    {ordinalYear(t.yearNo)}, {t.ayLabel}
                  </option>
                ))}
              </select>
            )}
          </label>
          <div className={s.spanAll}>
            <span className={s.label}>Exam type</span>
            {again ? (
              <span className={x.still}>{names.join(" and ")}, supplementary</span>
            ) : (
              <div className={s.toggles}>
                {types.map((t) => {
                  const has = exam?.locked.some((id) => id.endsWith(`:${t.examTypeId}`));
                  return (
                    <label key={t.examTypeId} className={s.toggle}>
                      <input
                        type="checkbox"
                        checked={typeIds.includes(t.examTypeId)}
                        disabled={has}
                        onChange={(e) => change(setTypeIds)(e.target.checked ? [...typeIds, t.examTypeId] : typeIds.filter((id) => id !== t.examTypeId))}
                      />
                      <span className={s.toggleMark}>
                        <Check size={12} aria-hidden />
                      </span>
                      {t.name}
                    </label>
                  );
                })}
                {typesHref ? (
                  <Link href={typesHref} className={x.addType}>
                    <Plus size={14} aria-hidden /> Another type
                  </Link>
                ) : null}
              </div>
            )}
          </div>
          <label className={s.spanAll}>
            <span className={s.label}>Name</span>
            <input className={s.input} value={shownName} maxLength={255} onChange={(e) => change(setName)(e.target.value)} />
          </label>
        </div>

        <div className={x.choices}>
          {again ? null : (
            <div>
              <span className={s.label} id="exam-kind">
                This is
              </span>
              <div className={x.pair} role="group" aria-labelledby="exam-kind">
                <button type="button" aria-pressed={!isFinal} onClick={() => change(setKind)("internal")}>
                  Internal test
                </button>
                <button type="button" aria-pressed={isFinal} onClick={() => change(setKind)("final")}>
                  Final exam
                </button>
              </div>
            </div>
          )}
          <div>
            <span className={s.label} id="exam-marks">
              Marks entered by
            </span>
            <div className={x.pair} role="group" aria-labelledby="exam-marks">
              <button type="button" aria-pressed={marksBy === "teachers"} onClick={() => change(setMarksBy)("teachers")}>
                Subject teachers
              </button>
              <button type="button" aria-pressed={marksBy === "office"} onClick={() => change(setMarksBy)("office")}>
                Exam office
              </button>
            </div>
          </div>
          {canTotal ? (
            <div>
              <span className={s.label} id="exam-total">
                Marks are for
              </span>
              <div className={x.pair} role="group" aria-labelledby="exam-total">
                <button type="button" aria-pressed={withInternal} onClick={() => change(setInternal)(true)}>
                  Paper and internal
                </button>
                <button type="button" aria-pressed={!withInternal} onClick={() => change(setInternal)(false)}>
                  Paper only
                </button>
              </div>
            </div>
          ) : null}
          <div className={x.ticks}>
            {again ? null : (
              <label className={s.check}>
                <input type="checkbox" checked={noClasses} onChange={(e) => change(setNoClasses)(e.target.checked)} />
                No classes from the first to the last paper
              </label>
            )}
            <label className={s.check}>
              <input type="checkbox" checked={hallTicket} onChange={(e) => change(setTicket)(e.target.checked)} />
              College gives a hall ticket
            </label>
            {again ? null : (
              <label className={s.check}>
                <input type="checkbox" checked={counting} disabled={!canCount} onChange={(e) => change(setCounts)(e.target.checked)} />
                <span>
                  Counts in the year result
                  {chosen.length > 0 && term && !canCount ? <small className={x.why}>Not a part of the marks in the Curriculum</small> : null}
                </span>
              </label>
            )}
          </div>
        </div>
        {!again && counting && already.length > 0 ? (
          <p className={x.warn}>{already[0].exam} counts in the year result already. The marks of the later exam will be used instead.</p>
        ) : null}
      </section>

      {batch && term && chosen.length > 0 ? (
        term.subjects.length === 0 ? (
          <section className={`${s.card} ${s.cardPad}`}>
            <p className={x.none}>
              This batch has no subjects in {term.ayLabel} yet. <Link href="/academics/offerings">Subjects &amp; Teachers</Link>
            </p>
          </section>
        ) : (
          <section className={s.card}>
            <div className={x.fill}>
              <label>
                <span>First paper</span>
                <input type="date" className={s.input} value={all.first} onChange={(e) => setAll({ ...all, first: e.target.value })} />
              </label>
              <label>
                <span>A paper</span>
                <select className={s.select} value={all.every} onChange={(e) => setAll({ ...all, every: e.target.value })}>
                  <option value="1">every day</option>
                  <option value="2">every 2nd day</option>
                  <option value="3">every 3rd day</option>
                  <option value="7">every week</option>
                </select>
              </label>
              <label>
                <span>Starts</span>
                <input type="time" className={s.input} value={all.start} onChange={(e) => setAll({ ...all, start: e.target.value })} />
              </label>
              <label>
                <span>Ends</span>
                <input type="time" className={s.input} value={all.end} onChange={(e) => setAll({ ...all, end: e.target.value })} />
              </label>
              {rows.some((r) => !r.fixed) ? (
                <>
                  <label>
                    <span>Full marks</span>
                    <input className={s.input} inputMode="numeric" maxLength={4} value={all.max} onChange={(e) => setAll({ ...all, max: e.target.value })} />
                  </label>
                  <label>
                    <span>Pass marks</span>
                    <input className={s.input} inputMode="numeric" maxLength={4} value={all.pass} onChange={(e) => setAll({ ...all, pass: e.target.value })} />
                  </label>
                </>
              ) : null}
              <button
                type="button"
                className={`${s.button} ${s.ghost}`}
                disabled={rows.length === 0 || !(all.first || all.start || all.end || all.max || all.pass)}
                onClick={fillAll}
              >
                Fill for all
              </button>
            </div>
            {groups.map((g) => (
              <div key={g.examTypeId}>
                {groups.length > 1 ? <h3 className={x.typeName}>{g.name}</h3> : null}
                <div className={`${x.paper} ${x.paperHead}`} aria-hidden>
                  <span />
                  <span>Subject</span>
                  <span>Date</span>
                  <span>Starts</span>
                  <span>Ends</span>
                  <span>Full marks</span>
                  <span>Pass marks</span>
                </div>
                <ul className={x.papers}>
                  {g.rows.map((r) => {
                    const why = r.on ? wrongOf(r, showMissing || live) : null;
                    const about = r.on ? dayNotes(r.date, days, today) : [];
                    const small = [
                      r.subject.code,
                      ...(r.subject.teachers === 0 && marksBy === "teachers" ? ["no teacher"] : []),
                      ...(r.on && counting && !r.inCurriculum && !again ? ["doesn't count in the year result"] : []),
                    ];
                    return (
                      <li key={r.id} className={`${x.paper} ${r.on ? "" : x.isOff}`}>
                        <label className={x.tick}>
                          <input
                            type="checkbox"
                            checked={r.on}
                            disabled={again || r.hasMarks}
                            onChange={(e) => type(r.id, { on: e.target.checked })}
                            aria-label={label(r)}
                          />
                        </label>
                        <span className={x.what}>
                          <strong>{r.subject.title}</strong>
                          <small>{small.join(" · ")}</small>
                        </span>
                        {r.on ? (
                          <>
                            <span className={x.when} data-label="Date">
                              <input
                                type="date"
                                className={s.input}
                                value={r.date}
                                onChange={(e) => type(r.id, { date: e.target.value })}
                                aria-label={`Date, ${label(r)}`}
                              />
                              {isValidIsoDate(r.date) ? (
                                <small className={about.length ? x.look : undefined}>{[weekday(r.date), ...about.filter((n) => n !== "Sunday")].join(" · ")}</small>
                              ) : null}
                            </span>
                            <span data-label="Starts">
                              <input type="time" className={s.input} value={r.start} onChange={(e) => type(r.id, { start: e.target.value })} aria-label={`Starts, ${label(r)}`} />
                            </span>
                            <span data-label="Ends">
                              <input type="time" className={s.input} value={r.end} onChange={(e) => type(r.id, { end: e.target.value })} aria-label={`Ends, ${label(r)}`} />
                            </span>
                            <span data-label="Full marks">{text(r, "max", "Full marks")}</span>
                            <span data-label="Pass marks">{text(r, "pass", "Pass marks")}</span>
                          </>
                        ) : null}
                        {why ? (
                          <p className={x.wrong} role="alert">
                            {why}
                          </p>
                        ) : null}
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
          </section>
        )
      ) : null}

      <div className={x.saveBar}>
        {error ? (
          <div className={`${s.banner} ${s.bannerError}`} role="alert">
            {error}
          </div>
        ) : null}
        <div>
          <span>
            {missing ??
              [
                plural(rows.length, "paper"),
                ...(dated.length ? [dated[0] === dated[dated.length - 1] ? formatIndiaDate(dated[0]) : `${formatIndiaDate(dated[0])} to ${formatIndiaDate(dated[dated.length - 1])}`] : []),
                ...(wrong.length ? [`${wrong.length} not ready`] : []),
              ].join(" · ")}
          </span>
          {live ? (
            <button type="button" className={`${s.button} ${s.primary}`} disabled={pending || !ready || !dirty} onClick={askPublish}>
              Save changes
            </button>
          ) : (
            <>
              <button type="button" className={`${s.button} ${s.ghost}`} disabled={pending || !ready} onClick={() => save(false)}>
                {pending && !asking ? "Saving…" : "Save draft"}
              </button>
              <button type="button" className={`${s.button} ${s.primary}`} disabled={pending || !ready} onClick={askPublish}>
                Publish schedule
              </button>
            </>
          )}
        </div>
      </div>

      {asking ? (
        <SkyDialog title={live ? "Save the changes?" : "Publish this schedule?"} onClose={() => setAsking(false)}>
          <p>
            {live
              ? "Students, subject teachers and invigilators are told when a date, time or paper changed."
              : again
                ? "Students who have to write a paper again, and the subject teachers, get a message."
                : `Students of ${batch?.name} and the subject teachers get a message.`}
          </p>
          {notes.length ? (
            <div className={x.check}>
              <strong>Please check</strong>
              <ul>
                {notes.map((n) => (
                  <li key={n}>{n}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className={s.dialogActions}>
            <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog} disabled={pending}>
              Back
            </button>
            <button type="button" className={`${s.button} ${s.primary}`} onClick={() => save(!live)} disabled={pending} aria-busy={pending}>
              {pending ? (
                <>
                  <span className={s.spinner} aria-hidden /> {live ? "Saving…" : "Publishing…"}
                </>
              ) : live ? (
                "Save changes"
              ) : (
                "Publish"
              )}
            </button>
          </div>
        </SkyDialog>
      ) : null}
    </div>
  );
}
