"use client";

import { Pencil, Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { SkyCancel, SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { monthWeeks } from "@/lib/academic-calendar-rules";
import { formatIndiaDate, inclusiveCalendarDays } from "@/lib/leave-rules";

import c from "./academics.module.css";
import { EntryForm, TellTick, type BatchChoice, type EntryKind } from "./calendar-forms";

const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];
const LANES = 3;

/** What the calendar shows of an entry or exam. */
export type CalendarItem = {
  key: string;
  eventId: number;
  examId: number | null;
  title: string;
  typeId: number | null;
  typeLabel: string;
  tone: "holiday" | "vacation" | "exam" | "event";
  startDate: string;
  endDate: string;
  note: string | null;
  noClasses: boolean;
  staffOff: boolean;
  batches: BatchChoice[];
  isActive: boolean;
  /** "No classes, staff off" and so on, as this reader may know it. */
  effect: string;
  editable: boolean;
};

type Open = { kind: "entry" | "edit"; key: string } | { kind: "new" | "day"; date: string } | null;

export function MonthCalendar({
  month,
  today,
  items,
  canAdd,
  addFrom,
  addTo,
  openExams,
  types,
  batches,
  returnTo,
  save,
  toggle,
}: {
  month: string;
  today: string;
  items: CalendarItem[];
  canAdd: boolean;
  /** Days outside the academic year can't have entries. */
  addFrom: string;
  addTo: string;
  /** Exams whose page the viewer may open. */
  openExams: number[];
  types: EntryKind[];
  batches: BatchChoice[];
  returnTo: string;
  save: (prev: { error: string } | null, formData: FormData) => Promise<{ error: string } | null>;
  toggle: (formData: FormData) => Promise<void>;
}) {
  const [open, setOpen] = useState<Open>(null);
  const close = () => setOpen(null);
  const weeks = monthWeeks(month, items, LANES);
  const offFor = (day: string) => items.some((x) => x.noClasses && x.batches.length === 0 && x.startDate <= day && day <= x.endDate);
  const item = open && "key" in open ? items.find((x) => x.key === open.key) : undefined;
  const label = (x: CalendarItem) => `${x.title}, ${span(x)}${x.batches.length > 0 ? `, ${forWhom(x)}` : ""}`;
  const text = (x: CalendarItem) => (
    <>
      <strong>{x.title}</strong>
      {x.batches.length > 0 ? <small>{x.batches.length === 1 ? x.batches[0].name : `${x.batches.length} batches`}</small> : null}
    </>
  );

  return (
    <section className={`${s.card} ${s.rise} ${c.month}`}>
      <div className={c.monthHead} aria-hidden>
        {WEEKDAYS.map((d) => (
          <span key={d}>{d}</span>
        ))}
      </div>
      {weeks.map((w, i) => (
        <div key={i} className={c.week}>
          {w.days.map((day, col) => {
            const style = { gridColumn: col + 1 };
            if (!day) return <div key={col} className={`${c.cell} ${c.cellBlank}`} style={style} />;
            const look = `${c.cell} ${col === 6 || offFor(day) ? c.cellOff : ""} ${day === today ? c.cellToday : ""}`;
            const n = <b>{Number(day.slice(8))}</b>;
            return canAdd && addFrom <= day && day <= addTo ? (
              <button
                key={col}
                type="button"
                className={`${look} ${c.cellAdd}`}
                style={style}
                aria-label={`Add on ${formatIndiaDate(day)}`}
                onClick={() => setOpen({ kind: "new", date: day })}
              >
                {n}
                <Plus size={15} aria-hidden />
              </button>
            ) : (
              <div key={col} className={look} style={style}>
                {n}
              </div>
            );
          })}
          {w.bars.map((b) => {
            const x = b.item;
            const props = {
              className: `${c.monthBar} ${c.chip} ${c[x.tone]} ${b.starts ? "" : c.barFrom} ${b.ends ? "" : c.barOn}`,
              style: { gridColumn: `${b.col + 1} / span ${b.span}`, gridRow: b.lane + 2 },
              title: label(x),
            };
            return x.examId && openExams.includes(x.examId) ? (
              <Link key={x.key} href={`/exams/${x.examId}`} {...props}>
                {text(x)}
              </Link>
            ) : (
              <button key={x.key} type="button" onClick={() => setOpen({ kind: "entry", key: x.key })} {...props}>
                {text(x)}
              </button>
            );
          })}
          {w.hidden.map((n, col) =>
            n > 0 ? (
              <button
                key={`m${col}`}
                type="button"
                className={c.more}
                style={{ gridColumn: col + 1, gridRow: LANES + 2 }}
                onClick={() => setOpen({ kind: "day", date: w.days[col]! })}
              >
                +{n} more
              </button>
            ) : null,
          )}
        </div>
      ))}

      {open?.kind === "new" ? (
        <SkyDialog title="Add to the calendar" onClose={close}>
          <EntryForm action={save} returnTo={returnTo} types={types} batches={batches} startOn={open.date} />
        </SkyDialog>
      ) : open?.kind === "day" ? (
        <SkyDialog title={formatIndiaDate(open.date)} onClose={close}>
          <ul className={c.dayList}>
            {items
              .filter((x) => x.startDate <= open.date && open.date <= x.endDate)
              .map((x) => (
                <li key={x.key}>
                  {x.examId && openExams.includes(x.examId) ? (
                    <Link href={`/exams/${x.examId}`} className={`${c.monthBar} ${c.chip} ${c[x.tone]}`}>
                      {text(x)}
                    </Link>
                  ) : (
                    <button
                      type="button"
                      className={`${c.monthBar} ${c.chip} ${c[x.tone]}`}
                      onClick={() => setOpen({ kind: "entry", key: x.key })}
                    >
                      {text(x)}
                    </button>
                  )}
                </li>
              ))}
          </ul>
          <div className={s.dialogActions}>
            <SkyCancel label="Close" />
          </div>
        </SkyDialog>
      ) : item && open?.kind === "edit" ? (
        <SkyDialog key={`edit${item.key}`} title={`Edit ${item.title}`} onClose={close}>
          <EntryForm
            action={save}
            returnTo={returnTo}
            types={types}
            batches={batches}
            startOn={item.startDate}
            value={item}
          />
        </SkyDialog>
      ) : item ? (
        <SkyDialog key={item.key} title={item.title} onClose={close}>
          <dl className={c.facts}>
            <div>
              <dt>When</dt>
              <dd>{span(item)}</dd>
            </div>
            <div>
              <dt>Kind</dt>
              <dd>{item.typeLabel}</dd>
            </div>
            <div>
              <dt>For</dt>
              <dd>{forWhom(item)}</dd>
            </div>
            <div>
              <dt>Classes</dt>
              <dd>{item.effect}</dd>
            </div>
            {item.note ? (
              <div>
                <dt>Note</dt>
                <dd>{item.note}</dd>
              </div>
            ) : null}
          </dl>
          {item.editable ? (
            <form action={toggle} className={c.entryActions}>
              <input type="hidden" name="returnTo" value={returnTo} />
              <input type="hidden" name="id" value={item.eventId} />
              <input type="hidden" name="nextActive" value="0" />
              {item.endDate >= today ? <TellTick /> : null}
              <div className={s.dialogActions}>
                <SkySubmit className={`${s.button} ${s.danger}`} pendingLabel="Switching off…">
                  Switch off
                </SkySubmit>
                <button
                  type="button"
                  className={`${s.button} ${s.primary}`}
                  onClick={() => setOpen({ kind: "edit", key: item.key })}
                >
                  <Pencil size={15} aria-hidden /> Edit
                </button>
              </div>
            </form>
          ) : (
            <div className={s.dialogActions}>
              <SkyCancel label="Close" />
            </div>
          )}
        </SkyDialog>
      ) : null}
    </section>
  );
}

const span = (x: { startDate: string; endDate: string }) =>
  x.endDate > x.startDate
    ? `${formatIndiaDate(x.startDate)} to ${formatIndiaDate(x.endDate)} (${inclusiveCalendarDays(x.startDate, x.endDate)} days)`
    : formatIndiaDate(x.startDate);

const forWhom = (x: { batches: BatchChoice[] }) =>
  x.batches.length === 0 ? "Whole college" : x.batches.map((b) => b.name).join(", ");
