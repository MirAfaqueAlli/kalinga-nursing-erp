"use client";

import { Plus } from "lucide-react";
import { useState } from "react";

import a from "@/components/admissions/admissions.module.css";
import { SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import type { Break } from "@/lib/day-list-rules";
import { dayCells, gridWidth, type GridColumn } from "@/lib/timetable-grid-rules";
import { formatTimeShort, timesOverlap, WEEKDAYS } from "@/lib/timetable-rules";

import c from "./academics.module.css";
import { ClassForm, type ClassOptions, type ClassValue, type FormAction } from "./timetable-forms";

export type GridClass = ClassValue & {
  title: string;
  /** Teacher in a batch's timetable, batch in a teacher's. */
  who: string | null;
  sectionName: string | null;
  /** Kind of class, when it is not theory. */
  kind: string | null;
  /** "theory", "lab"… for the colour. */
  tone: string;
  /** "From 04/01/2027", "Until 31/01/2027". */
  dates: string | null;
  warn: "no-teacher" | "left" | null;
};

type Open = { value: GridClass } | { at: { dayOfWeek: number; startTime: string; endTime: string } } | null;

const WARN = { "no-teacher": "No teacher", left: "Left" } as const;

/** The week as a grid: a row per day, a column per class. A day with other times shows them on its classes. Pressing a class or an empty place opens its window. */
export function TimetableGrid({
  columns,
  days,
  classes,
  breaks,
  edit,
}: {
  columns: GridColumn[];
  days: number[];
  classes: GridClass[];
  breaks: Break[];
  /** Left out for those who only look. */
  edit: {
    options: ClassOptions;
    sectionId: number | null;
    today: string;
    saveAction: FormAction;
    removeAction: FormAction;
  } | null;
}) {
  const [open, setOpen] = useState<Open>(null);

  const card = (x: GridClass, showTime: boolean) => {
    const body = (
      <>
        {showTime ? (
          <span className={c.slotTime}>
            {formatTimeShort(x.startTime)}–{formatTimeShort(x.endTime)}
          </span>
        ) : null}
        <strong>{x.title}</strong>
        {x.who ? <span>{x.who}</span> : null}
        {x.kind || x.sectionName ? (
          <span>{[x.kind, x.sectionName ? `Section ${x.sectionName}` : null].filter(Boolean).join(", ")}</span>
        ) : null}
        {x.dates ? <em>{x.dates}</em> : null}
        {x.warn ? <span className={`${s.pill} ${s.pillAmber}`}>{WARN[x.warn]}</span> : null}
      </>
    );
    const cls = `${c.slot} ${c[`slot_${x.tone}`] ?? ""} ${x.coming ? c.slotComing : ""}`;
    return edit ? (
      <button key={x.slotId} type="button" className={cls} onClick={() => setOpen({ value: x })}>
        {body}
      </button>
    ) : (
      <div key={x.slotId} className={cls}>
        {body}
      </div>
    );
  };

  const pauseCard = (b: Break) => (
    <div key={`${b.name}${b.start}`} className={`${c.slot} ${c.slotBreak}`}>
      <span className={c.slotTime}>
        {b.start}–{b.end}
      </span>
      <strong>{b.name}</strong>
    </div>
  );
  type Item = { startTime: string; endTime: string; isBreak: boolean; cls?: GridClass; pause?: Break };
  /** Classes of a day, with the breaks that differ from the usual ones. */
  const itemsOn = (day: number): Item[] => [
    ...classes.filter((x) => x.dayOfWeek === day).map((x) => ({ startTime: x.startTime, endTime: x.endTime, isBreak: false, cls: x })),
    ...breaks
      .filter((b) => b.day === day && !columns.some((k) => k.isBreak && k.start === b.start && k.end === b.end && k.label === b.name))
      .map((b) => ({ startTime: b.start, endTime: b.end, isBreak: true, pause: b })),
  ];
  const label = (day: number) => WEEKDAYS.find((d) => d.day === day)?.label ?? "";
  const value = open && "value" in open ? open.value : undefined;

  return (
    <>
      <div className={`${c.gridScroll} ${c.wideOnly}`}>
        <table className={c.timetable} style={{ minWidth: gridWidth(columns) }}>
          <colgroup>
            <col className={c.dayCol} />
            {columns.map((x) => (
              <col key={x.start} className={x.isBreak ? c.breakCol : undefined} />
            ))}
          </colgroup>
          <thead>
            <tr>
              <th scope="col">
                <span className="sr-only">Day</span>
              </th>
              {columns.map((x) => (
                <th key={x.start} scope="col">
                  <b>{x.label}</b>
                  <small>
                    {x.start}–{x.end}
                  </small>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {days.map((day) => (
              <tr key={day}>
                <th scope="row">{label(day).slice(0, 3)}</th>
                {dayCells(columns, itemsOn(day)).map((cell, _, all) => {
                  const first = columns[cell.from];
                  const last = columns[cell.from + cell.span - 1];
                  if (cell.items.length === 0) {
                    // Part of it may be taken by a class standing in the next column.
                    const taken = all.some((k) => k.items.some((x) => timesOverlap(x.startTime, x.endTime, first.start, first.end)));
                    return (
                      <td key={cell.from} className={first.isBreak && !taken ? c.breakCell : undefined}>
                        {edit && !first.isBreak && !taken ? (
                          <button
                            type="button"
                            className={c.emptySlot}
                            aria-label={`Add a class on ${label(day)} at ${first.start}`}
                            onClick={() =>
                              setOpen({ at: { dayOfWeek: day, startTime: first.start, endTime: first.end } })
                            }
                          >
                            <Plus size={16} aria-hidden />
                          </button>
                        ) : null}
                      </td>
                    );
                  }
                  return (
                    <td key={cell.from} colSpan={cell.span}>
                      <div className={c.slots}>
                        {cell.items.map((x) =>
                          x.pause
                            ? pauseCard(x.pause)
                            : x.cls &&
                              card(
                                x.cls,
                                formatTimeShort(x.startTime) !== first.start || formatTimeShort(x.endTime) !== last.end,
                              ),
                        )}
                      </div>
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Phones: day by day. */}
      <div className={`${c.phoneOnly} ${c.dayLists}`}>
        {days
          .filter((day) => classes.some((x) => x.dayOfWeek === day))
          .map((day) => (
            <section key={day}>
              <h3 className={c.monthLabel}>{label(day)}</h3>
              <div className={c.slots}>
                {[
                  ...classes.filter((x) => x.dayOfWeek === day).map((x) => ({ at: x.startTime, el: card(x, true) })),
                  ...breaks.filter((b) => b.day === day).map((b) => ({ at: b.start, el: pauseCard(b) })),
                ]
                  .sort((x, y) => (x.at < y.at ? -1 : 1))
                  .map((x) => x.el)}
              </div>
            </section>
          ))}
      </div>

      {edit && open ? (
        <SkyDialog
          key={value ? value.slotId : JSON.stringify(open)}
          title={value ? value.title : "Add a class"}
          onClose={() => setOpen(null)}
          dialogClassName={a.wide}
        >
          <ClassForm
            action={edit.saveAction}
            removeAction={edit.removeAction}
            options={edit.options}
            value={value}
            at={"at" in open ? open.at : undefined}
            sectionId={edit.sectionId}
            today={edit.today}
          />
        </SkyDialog>
      ) : null}
    </>
  );
}
