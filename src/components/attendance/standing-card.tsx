import type { ReactNode } from "react";

import { sky } from "@/components/sky/kit";
import { pctText } from "@/lib/low-attendance-rules";
import type { MarkShare, Tone } from "@/lib/attendance-records-rules";

import g from "./records.module.css";

const SIZE = 196;
const WIDTH = 20;
const R = (SIZE - WIDTH) / 2;
const ROUND = 2 * Math.PI * R;
/** White space between two parts of the circle. */
const GAP = 3;

const PARTS = [
  { key: "present", label: "Present" },
  { key: "leave", label: "Leave" },
  { key: "absent", label: "Absent" },
] as const;
const PILL: Record<Tone | "early", string> = { low: sky.pillRed, close: sky.pillAmber, ok: sky.pillGreen, early: sky.pillGrey };

/** A circle of present, leave and absent with the percentage in the middle, and what it is made of. */
export function StandingCard({
  title,
  percentage,
  share,
  leaveCounts,
  notTaken,
  atHospital,
  standing,
  facts,
  children,
}: {
  title: string;
  percentage: number | null;
  share: Record<"present" | "leave" | "absent", MarkShare>;
  /** Setting: a class on leave counts as attended. */
  leaveCounts: boolean;
  notTaken: number;
  /** Classes missed for hospital duty, which don't count. */
  atHospital: number;
  /** "Low in 2 subjects" */
  standing: { tone: Tone | "early"; text: string };
  facts: Array<{ label: string; value: ReactNode; low?: boolean }>;
  children?: ReactNode;
}) {
  const hours = share.present.hours + share.leave.hours + share.absent.hours;
  const held = share.present.classes + share.leave.classes + share.absent.classes;
  const shown = PARTS.filter((x) => share[x.key].hours > 0);
  // Each part starts where the ones before it end.
  const arcs = shown.map((x, i) => ({
    key: x.key,
    start: shown.slice(0, i).reduce((n, y) => n + share[y.key].hours, 0) / hours,
    size: share[x.key].hours / hours,
  }));
  return (
    <section className={`${sky.card} ${sky.rise} ${g.standing}`}>
      <h2>{title}</h2>
      <span className={`${sky.pill} ${PILL[standing.tone]}`}>{standing.text}</span>
      <div className={g.ring}>
        <svg viewBox={`0 0 ${SIZE} ${SIZE}`} aria-hidden>
          {arcs.map((x) => {
            const length = Math.max(1, x.size * ROUND - (arcs.length > 1 ? GAP : 0));
            return (
              <circle
                key={x.key}
                data-part={x.key}
                cx={SIZE / 2}
                cy={SIZE / 2}
                r={R}
                strokeWidth={WIDTH}
                strokeDasharray={`${length} ${ROUND - length}`}
                strokeDashoffset={-x.start * ROUND}
              />
            );
          })}
        </svg>
        <p>
          <strong>{pctText(percentage)}</strong>
          <span>
            {share.present.classes + (leaveCounts ? share.leave.classes : 0)} of {held} {held === 1 ? "class" : "classes"}
          </span>
        </p>
      </div>
      <dl className={g.parts}>
        {PARTS.map((x) => (
          <div key={x.key} data-part={x.key}>
            <dt>{x.label}</dt>
            <dd>{share[x.key].classes}</dd>
          </div>
        ))}
        {atHospital > 0 ? (
          <div data-part="open">
            <dt>
              Hospital duty <small>not counted</small>
            </dt>
            <dd>{atHospital}</dd>
          </div>
        ) : null}
        {notTaken > 0 ? (
          <div data-part="open">
            <dt>
              Not taken yet <small>not counted</small>
            </dt>
            <dd>{notTaken}</dd>
          </div>
        ) : null}
      </dl>
      {facts.length > 0 ? (
        <dl className={g.facts}>
          {facts.map((x) => (
            <div key={x.label}>
              <dt>{x.label}</dt>
              <dd className={x.low ? g.low : undefined}>{x.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {children}
    </section>
  );
}
