"use client";

import { useState } from "react";

import s from "@/components/sky/sky.module.css";
import { asInput, EMPTY_TOPIC, TOPIC_MAX, unitText, type Taught, type TopicInput, type UnitChoice } from "@/lib/class-topic-rules";
import { offeredTopics, unitLabel, whichClass, type PlanKind, type PlannedTopic } from "@/lib/lesson-plan-rules";

import w from "./taught.module.css";

/**
 * What was taught in a class: topics of the lesson plan to tick, the next ones
 * first, or something else as a unit of the syllabus and own words. A subject
 * without a plan has only the unit and the words.
 */
export function TopicFields({
  id,
  units,
  planned = [],
  kind = null,
  value,
  saved,
  onChange,
}: {
  id: string;
  units: readonly UnitChoice[];
  planned?: readonly PlannedTopic[];
  /** The kind of class, to offer the topics for it; null: all. */
  kind?: PlanKind | null;
  /** Left out: the fields keep what is chosen themselves, for a form. */
  value?: TopicInput;
  /** Saved before; its unit stays in the list also when it was switched off. */
  saved: Taught | null;
  onChange?: (value: TopicInput) => void;
}) {
  const before = asInput(saved);
  const [own, setOwn] = useState(before);
  const now = value ?? own;
  const [all, setAll] = useState(false);
  const [other, setOther] = useState(now.planIds.length === 0 && (now.unitId !== null || now.topic !== ""));
  // Saved topics stay in view after they were unticked.
  const [first] = useState(() => [...new Set([...before.planIds, ...now.planIds])]);
  const set = (next: TopicInput) => {
    if (!value) setOwn(next);
    onChange?.(next);
  };
  const savedUnit = saved?.unit;
  const list = savedUnit && !units.some((x) => x.unitId === savedUnit.unitId) ? [savedUnit, ...units] : units;

  const words = (
    <>
      {list.length > 0 ? (
        <div>
          <label className={s.label} htmlFor={`${id}-unit`}>
            Unit
          </label>
          <select
            id={`${id}-unit`}
            name="unitId"
            className={s.select}
            value={now.unitId ?? ""}
            onChange={(e) => set({ planIds: [], unitId: e.target.value ? Number(e.target.value) : null, topic: now.topic })}
          >
            <option value="">Choose the unit</option>
            {list.map((x) => (
              <option key={x.unitId} value={x.unitId}>
                {unitText(x)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <div>
        <label className={s.label} htmlFor={`${id}-topic`}>
          Topic
        </label>
        <input
          id={`${id}-topic`}
          name="topic"
          maxLength={TOPIC_MAX}
          autoComplete="off"
          className={s.input}
          value={now.topic}
          onChange={(e) => set({ planIds: [], unitId: now.unitId, topic: e.target.value })}
        />
      </div>
    </>
  );
  if (planned.length === 0) return words;

  const offered = offeredTopics(planned, kind, first);
  const next = planned.filter((x) => offered.includes(x) || now.planIds.includes(x.planId));
  const shown = all ? planned : next;
  const tick = (planId: number, on: boolean) => {
    setOther(false);
    // In the order of the plan, whichever is ticked first.
    const ids = new Set(now.planIds);
    if (on) ids.add(planId);
    else ids.delete(planId);
    set({ ...EMPTY_TOPIC, planIds: planned.filter((x) => ids.has(x.planId)).map((x) => x.planId) });
  };
  return (
    <div className={w.planned}>
      <ul className={all ? w.allTopics : undefined}>
        {shown.map((x) => (
          <li key={x.planId}>
            <label className={s.check}>
              <input
                type="checkbox"
                name="planId"
                value={x.planId}
                checked={now.planIds.includes(x.planId)}
                onChange={(e) => tick(x.planId, e.target.checked)}
              />
              <span>
                {x.topic}
                <small>
                  {[unitLabel(x.unit), x.kind === "practical" ? "practical" : null, whichClass(x), x.taught && !first.includes(x.planId) ? "taught" : null]
                    .filter(Boolean)
                    .join(", ")}
                </small>
              </span>
            </label>
          </li>
        ))}
        <li>
          <label className={s.check}>
            <input
              type="checkbox"
              checked={other}
              onChange={(e) => {
                setOther(e.target.checked);
                set(EMPTY_TOPIC);
              }}
            />
            Something else
          </label>
        </li>
      </ul>
      {next.length < planned.length ? (
        <button type="button" className={w.link} onClick={() => setAll((x) => !x)}>
          {all ? "Show only the next topics" : `Show all ${planned.length} topics`}
        </button>
      ) : null}
      {other ? <div className={w.boxFields}>{words}</div> : null}
    </div>
  );
}
