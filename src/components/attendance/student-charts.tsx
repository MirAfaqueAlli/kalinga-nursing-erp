import { ChevronRight } from "lucide-react";
import Link from "next/link";
import type { CSSProperties } from "react";

import { toneOf, type Tone } from "@/lib/attendance-records-rules";
import { pctText } from "@/lib/low-attendance-rules";

import g from "./records.module.css";

const classesOf = (attended: number, held: number) => `${attended} of ${held} ${held === 1 ? "class" : "classes"}`;
const at = (value: number) => ({ "--at": `${Math.max(0, Math.min(100, value))}%` }) as CSSProperties;

/** What the three colours mean. */
export function ToneKey({ min, closeMargin }: { min: number | null; closeMargin: number }) {
  const top = min === null ? null : Math.min(100, min + closeMargin);
  const items: Array<[Tone, string]> =
    min === null
      ? [["low", "Below the minimum"], ["close", "Close to it"], ["ok", "Above"]]
      : [["low", `Below ${min}%`], ["close", `${min}–${top}%`], ["ok", `Above ${top}%`]];
  return (
    <ul className={g.key}>
      {items
        .filter(([tone]) => tone !== "close" || closeMargin > 0)
        .map(([tone, text]) => (
          <li key={tone} data-tone={tone}>
            {text}
          </li>
        ))}
    </ul>
  );
}

export type SubjectBar = {
  key: string;
  name: string;
  /** Named when the subject has both; `second`: its name already stands above. */
  part: "theory" | "practical" | null;
  second: boolean;
  percentage: number;
  min: number;
  attended: number;
  held: number;
  /** Too few classes to call it low. */
  early: boolean;
  /** "Attend the next 6 classes" */
  need: string | null;
  href: string;
};

/** A bar per subject (two when it has theory and practical) with the minimum as a line; opens the subject. */
export function SubjectBars({ bars, closeMargin }: { bars: readonly SubjectBar[]; closeMargin: number }) {
  const mins = [...new Set(bars.map((x) => x.min))];
  const oneMin = mins.length === 1 ? mins[0] : null;
  return (
    <div className={g.bars}>
      {oneMin !== null ? (
        <div className={g.barsLine} aria-hidden>
          <span className={g.plot} style={at(oneMin)}>
            <span className={g.minName}>{oneMin}% minimum</span>
            <span className={g.minLine} />
          </span>
        </div>
      ) : null}
      {bars.map((x) => (
        <Link
          key={x.key}
          href={x.href}
          className={g.bar}
          data-tone={x.early ? "early" : toneOf(x.percentage, x.min, closeMargin)}
          data-second={x.second || undefined}
          aria-label={`${x.name}${x.part ? `, ${x.part}` : ""}: ${pctText(x.percentage)}, present in ${classesOf(x.attended, x.held)}, minimum ${x.min}%${x.need ? `. ${x.need}` : ""}`}
        >
          <span className={g.barName}>
            {x.second ? null : <strong>{x.name}</strong>}
            <small>
              {x.part ? `${x.part === "theory" ? "Theory" : "Practical"}, ` : ""}
              {classesOf(x.attended, x.held)}
            </small>
            {x.need ? <em>{x.need}</em> : null}
          </span>
          <span className={g.plot}>
            <span className={g.fill} style={at(x.percentage)} />
            <span className={g.minLine} data-shared={oneMin !== null || undefined} style={at(x.min)} />
          </span>
          <b>{pctText(x.percentage)}</b>
          <ChevronRight size={16} aria-hidden />
        </Link>
      ))}
    </div>
  );
}

export type MonthColumn = {
  month: string;
  /** "Dec" */
  short: string;
  /** "December 2026" */
  name: string;
  /** Null for a month without classes. */
  percentage: number | null;
  attended: number;
  held: number;
  href: string;
};

/** A column per month; line and colours only when theory and practical ask for the same. */
export function MonthColumns({ columns, min, closeMargin }: { columns: readonly MonthColumn[]; min: number | null; closeMargin: number }) {
  return (
    <div className={g.months}>
      {min !== null ? (
        <p className={g.minKey} aria-hidden>
          {min}% minimum
        </p>
      ) : null}
      <div className={g.monthsPlot}>
        {min !== null ? <span className={g.minAcross} style={at(min)} aria-hidden /> : null}
        {columns.map((x) =>
          x.percentage === null ? (
            <span key={x.month} className={g.month}>
              <span className={g.column} />
              <b>–</b>
              <small>{x.short}</small>
            </span>
          ) : (
            <Link
              key={x.month}
              href={x.href}
              className={g.month}
              data-tone={min !== null ? toneOf(x.percentage, min, closeMargin) : undefined}
              aria-label={`${x.name}: ${pctText(x.percentage)}, present in ${classesOf(x.attended, x.held)}`}
            >
              <span className={g.column}>
                <span className={g.fill} style={at(x.percentage)} />
              </span>
              <b>{pctText(x.percentage)}</b>
              <small>{x.short}</small>
              <span className={g.tip} aria-hidden>
                <strong>{x.name}</strong> Present in {classesOf(x.attended, x.held)}
              </span>
            </Link>
          ),
        )}
      </div>
    </div>
  );
}
