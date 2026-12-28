import { CalendarCheck, ChevronLeft, ChevronRight, PartyPopper, Stethoscope } from "lucide-react";
import Link from "next/link";
import type { ReactNode } from "react";

import { SkyEmpty, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import type { Break } from "@/lib/day-list-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { daysShown, type WeekDay, type WeekItem } from "@/lib/my-week-rules";
import { dayCells, gridWidth, type GridColumn } from "@/lib/timetable-grid-rules";
import { addDaysIso, formatTimeShort, getIsoDayOfWeek, timesOverlap, weekdayLabel } from "@/lib/timetable-rules";

import c from "./academics.module.css";
import w from "./my-week.module.css";

const PILL = { sky: sky.pillSky, green: sky.pillGreen, amber: sky.pillAmber, grey: sky.pillGrey } as const;
const dayName = (date: string) => weekdayLabel(getIsoDayOfWeek(date));

type Item = { startTime: string; endTime: string; isBreak: boolean; own?: WeekItem; pause?: Break };

/**
 * One's own week with what is different in it: a row per day on a wide screen, one day at a
 * time on a phone. `action`: what can be done with a class.
 */
export function MyWeek({
  path,
  date,
  today,
  days: all,
  columns,
  breaks,
  bounds,
  printTitle,
  action,
}: {
  path: string;
  /** The chosen day; the whole week is shown with it. */
  date: string;
  today: string;
  days: WeekDay[];
  columns: GridColumn[];
  breaks: Break[];
  /** No weeks before or after these days. */
  bounds: { from: string | null; to: string | null };
  printTitle: string;
  action?: (date: string, item: WeekItem) => ReactNode;
}) {
  const [monday, sunday] = [all[0].date, all[all.length - 1].date];
  const href = (d: string) => (d === today ? path : `${path}?date=${d}`);
  const nav = `${sky.button} ${sky.ghost} ${sky.small}`;
  const days = daysShown(all);
  const chosen = all.find((d) => d.date === date) ?? all[0];
  const nothing = all.every((d) => d.items.length === 0 && d.banners.length === 0);

  const banners = (day: WeekDay) =>
    day.banners.map((text) => (
      <div key={text} className={w.banner}>
        {text.startsWith("Hospital duty") ? <Stethoscope size={16} aria-hidden /> : <PartyPopper size={16} aria-hidden />}
        {text}
      </div>
    ));
  const card = (day: WeekDay, x: WeekItem, showTime: boolean) => {
    const button = action?.(day.date, x);
    return (
      <div
        key={x.key}
        className={`${c.slot} ${w.slot} ${c[`slot_${x.tone}`] ?? ""} ${x.tone === "exam" ? w.exam : ""} ${x.muted ? w.muted : ""}`}
      >
        {showTime ? (
          <span className={c.slotTime}>
            {formatTimeShort(x.startTime)}–{formatTimeShort(x.endTime)}
          </span>
        ) : null}
        <strong>{x.title}</strong>
        {x.lines.map((t) => (
          <span key={t}>{t}</span>
        ))}
        {x.notes.length > 0 ? (
          <div className={w.notes}>
            {x.notes.map((n) => (
              <span key={n.text} className={`${sky.pill} ${PILL[n.tone]}`}>
                {n.text}
              </span>
            ))}
          </div>
        ) : null}
        {button ? <div className={w.actions}>{button}</div> : null}
      </div>
    );
  };
  const pauseCard = (b: Break) => (
    <div key={`${b.name}${b.start}`} className={`${c.slot} ${w.slot} ${c.slotBreak}`}>
      <span className={c.slotTime}>
        {b.start}–{b.end}
      </span>
      <strong>{b.name}</strong>
    </div>
  );
  const pausesOn = (day: WeekDay) =>
    day.items.length > 0 ? breaks.filter((b) => b.day === getIsoDayOfWeek(day.date)) : [];

  const row = (day: WeekDay) => {
    const name = (
      <th scope="row" rowSpan={day.banners.length > 0 && day.items.length > 0 ? 2 : 1}>
        {dayName(day.date).slice(0, 3)}
        <small>{formatIndiaDate(day.date).slice(0, 5)}</small>
      </th>
    );
    const cls = day.date === today ? w.today : "";
    const items: Item[] = [
      ...day.items.map((x) => ({ startTime: x.startTime, endTime: x.endTime, isBreak: false, own: x })),
      ...pausesOn(day)
        .filter((b) => !columns.some((k) => k.isBreak && k.start === b.start && k.end === b.end && k.label === b.name))
        .map((b) => ({ startTime: b.start, endTime: b.end, isBreak: true, pause: b })),
    ];
    const cells = dayCells(columns, items);
    return [
      day.banners.length > 0 ? (
        <tr key={`${day.date}b`} className={`${cls} ${day.items.length > 0 ? w.bannerRow : ""}`}>
          {name}
          <td colSpan={Math.max(1, columns.length)} className={w.bannerCell}>
            {banners(day)}
          </td>
        </tr>
      ) : null,
      day.banners.length > 0 && day.items.length === 0 ? null : (
        <tr key={day.date} className={cls}>
          {day.banners.length > 0 ? null : name}
          {columns.length === 0 ? <td /> : null}
          {cells.map((cell) => {
            const first = columns[cell.from];
            const last = columns[cell.from + cell.span - 1];
            const taken = cells.some((k) => k.items.some((x) => timesOverlap(x.startTime, x.endTime, first.start, first.end)));
            return (
              <td
                key={cell.from}
                colSpan={cell.span}
                className={cell.items.length === 0 && first.isBreak && !taken && day.items.length > 0 ? c.breakCell : undefined}
              >
                {cell.items.length > 0 ? (
                  <div className={c.slots}>
                    {cell.items.map((x) =>
                      x.pause
                        ? pauseCard(x.pause)
                        : x.own &&
                          card(
                            day,
                            x.own,
                            formatTimeShort(x.startTime) !== first.start || formatTimeShort(x.endTime) !== last.end,
                          ),
                    )}
                  </div>
                ) : null}
              </td>
            );
          })}
        </tr>
      ),
    ];
  };

  return (
    <>
      <div className={`${w.bar} ${c.noPrint}`}>
        <h2>
          {formatIndiaDate(monday)} to {formatIndiaDate(sunday)}
        </h2>
        {!bounds.from || bounds.from < monday ? (
          <Link href={href(addDaysIso(date, -7))} className={nav} scroll={false}>
            <ChevronLeft size={16} aria-hidden /> Previous
          </Link>
        ) : null}
        {!bounds.to || bounds.to > sunday ? (
          <Link href={href(addDaysIso(date, 7))} className={nav} scroll={false}>
            Next <ChevronRight size={16} aria-hidden />
          </Link>
        ) : null}
        {today < monday || today > sunday ? (
          <Link href={path} className={nav} scroll={false}>
            This week
          </Link>
        ) : null}
        <span>{nothing ? null : <PrintButton doc="timetable" />}</span>
      </div>

      <section className={`${sky.card} ${sky.rise} ${c.sheet} ${w.sheet}`}>
        <p className={c.printTitle}>
          {printTitle}, {formatIndiaDate(monday)} to {formatIndiaDate(sunday)}
        </p>
        {nothing ? (
          <div className={c.wideOnly}>
            <SkyEmpty icon={<CalendarCheck size={22} aria-hidden />} title="No classes this week" />
          </div>
        ) : (
          <div className={`${c.gridScroll} ${c.wideOnly} ${w.grid}`}>
            <table className={c.timetable} style={{ minWidth: gridWidth(columns) }}>
              <colgroup>
                <col className={c.dayCol} />
                {columns.map((x) => (
                  <col key={x.start} className={x.isBreak ? c.breakCol : undefined} />
                ))}
              </colgroup>
              {columns.length > 0 ? (
                <thead>
                  <tr>
                    <th scope="col">
                      <span className="sr-only">Day</span>
                    </th>
                    {columns.map((x) => (
                      <th key={x.start} scope="col">
                        {x.isBreak ? <b>{x.label}</b> : null}
                        {x.isBreak ? (
                          <small>
                            {x.start}–{x.end}
                          </small>
                        ) : (
                          <b>
                            {x.start}–{x.end}
                          </b>
                        )}
                      </th>
                    ))}
                  </tr>
                </thead>
              ) : null}
              <tbody>{days.map(row)}</tbody>
            </table>
          </div>
        )}

        <div className={`${c.phoneOnly} ${c.noPrint}`}>
          <nav className={w.days} aria-label="Day">
            {all.map((d) => (
              <Link
                key={d.date}
                href={href(d.date)}
                scroll={false}
                replace
                className={d.date === today ? w.isToday : undefined}
                aria-current={d.date === chosen.date ? "date" : undefined}
                aria-label={`${dayName(d.date)}, ${formatIndiaDate(d.date)}`}
              >
                <small>{dayName(d.date).slice(0, 3)}</small>
                <b>{Number(d.date.slice(8))}</b>
              </Link>
            ))}
          </nav>
          <div className={w.oneDay}>
            <h3>
              {dayName(chosen.date)}, {formatIndiaDate(chosen.date)}
            </h3>
            {banners(chosen)}
            {[
              ...chosen.items.map((x) => ({ at: x.startTime.slice(0, 5), el: card(chosen, x, true) })),
              ...pausesOn(chosen).map((b) => ({ at: b.start, el: pauseCard(b) })),
            ]
              .sort((x, y) => x.at.localeCompare(y.at))
              .map((x) => x.el)}
            {chosen.items.length === 0 && chosen.banners.length === 0 ? <p>No classes</p> : null}
          </div>
        </div>
      </section>
    </>
  );
}
