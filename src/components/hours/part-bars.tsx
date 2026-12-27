import type { CSSProperties } from "react";

import { hoursText } from "@/lib/hours-sheet-rules";

import h from "./hours.module.css";

const at = (pct: number) => ({ "--at": `${Math.max(0, Math.min(100, pct))}%` }) as CSSProperties;

/** A share of the needed hours, with a line where the college year is now. */
export function Track({
  pct,
  some,
  missed = 0,
  yearPassed,
  label,
}: {
  pct: number;
  some: boolean;
  /** Held without the student, in percent. */
  missed?: number;
  yearPassed?: number | null;
  label?: boolean;
}) {
  return (
    <div className={h.track} aria-hidden>
      <div className={h.fills}>
        {some ? <i className={h.fill} style={at(pct)} /> : null}
        {missed > 0 ? <i className={h.fill} data-missed="" style={at(missed)} /> : null}
      </div>
      {yearPassed != null ? <i className={h.mark} style={at(yearPassed)} /> : null}
      {yearPassed != null && label ? (
        <span className={h.today} style={at(yearPassed)}>
          Today
        </span>
      ) : null}
    </div>
  );
}

/** What the black line on the bars says. */
export const MARK_TEXT = "Black line: where the hours should be by today";

/** Theory, practical, clinical… each as a bar of its needed hours. */
export function PartBars({
  bars,
  word,
  yearPassed,
}: {
  bars: ReadonlyArray<{ id: number; label: string; value: number; needed: number; missed?: number }>;
  /** "held" or "done" */
  word: string;
  /** How much of the college year has passed, in percent: a line over every bar. */
  yearPassed?: number | null;
}) {
  const share = (n: number, needed: number) => (needed > 0 ? (n / needed) * 100 : 0);
  return (
    <div>
      <div className={h.bars}>
        {bars.map((x, i) => (
          <div key={x.id} className={h.bar} data-today={yearPassed != null && i === 0 ? "" : undefined}>
            <p>
              <strong>{x.label}</strong>
              <span>
                <b>{hoursText(x.value)}</b> of {hoursText(x.needed)} h {word}
                {x.missed ? <em>, {hoursText(x.missed)} missed</em> : null}
              </span>
            </p>
            <Track pct={share(x.value, x.needed)} missed={share(x.missed ?? 0, x.needed)} some={x.value > 0} yearPassed={yearPassed} label={i === 0} />
          </div>
        ))}
      </div>
      {bars.some((x) => x.missed) ? (
        <p className={h.colours}>
          <span>Done</span>
          <span data-missed="">Missed</span>
        </p>
      ) : null}
      {yearPassed != null ? <p className={h.markKey}>{MARK_TEXT}</p> : null}
    </div>
  );
}
