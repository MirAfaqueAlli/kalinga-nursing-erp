/** Pure rules for what was taught in a class, and for counting the classes of a month. */
import { unitLabel } from "@/lib/lesson-plan-rules";

export const TOPIC_MAX = 255;

export type UnitChoice = { unitId: number; part: string | null; unitNo: number; title: string };
/** What a teacher chose from the lesson plan, or else wrote: the unit of the syllabus, own words, or both. */
export type TopicInput = { planIds: number[]; unitId: number | null; topic: string };
export type Taught = { unit: UnitChoice | null; topic: string | null; planIds: number[] };

export const unitText = (x: Pick<UnitChoice, "part" | "unitNo" | "title">) => `${unitLabel(x)}: ${x.title}`;

export const EMPTY_TOPIC: TopicInput = { planIds: [], unitId: null, topic: "" };
/** What was saved, as the fields hold it: topics of the plan, or the unit and words. */
export const asInput = (x: Taught | null): TopicInput =>
  !x ? EMPTY_TOPIC : x.planIds.length > 0 ? { ...EMPTY_TOPIC, planIds: x.planIds } : { planIds: [], unitId: x.unit?.unitId ?? null, topic: x.topic ?? "" };
export const sameTopic = (a: TopicInput, b: TopicInput) =>
  a.unitId === b.unitId &&
  a.topic.trim() === b.topic.trim() &&
  a.planIds.length === b.planIds.length &&
  a.planIds.every((id) => b.planIds.includes(id));

/** Topics chosen from the plan as they are kept with the class: the unit of the first, and their words. */
export function plannedText(
  chosen: ReadonlyArray<{ topic: string; unitId: number; unitTitle: string }>,
): { unitId: number; topic: string | null } {
  const words = chosen.filter((x) => x.topic !== x.unitTitle || chosen.length > 1).map((x) => x.topic);
  const text = words.join("; ");
  return { unitId: chosen[0].unitId, topic: (text.length > TOPIC_MAX ? `${text.slice(0, TOPIC_MAX - 1).trimEnd()}…` : text) || null };
}

/** In one line: "Unit 2: Vital signs, taking a pulse". */
export const taughtText = (x: Taught) => [x.unit ? unitText(x.unit) : null, x.topic].filter(Boolean).join(", ");

/**
 * What can be saved, or why not. A unit must be one of the subject; one that was
 * saved before stays allowed after it was switched off.
 */
export function readTopic(
  input: Pick<TopicInput, "unitId" | "topic">,
  units: readonly UnitChoice[],
  savedUnitId: number | null = null,
): { ok: true; unitId: number | null; topic: string | null } | { ok: false; error: string } {
  const topic = input.topic.replace(/\s+/g, " ").trim();
  if (input.unitId === null && !topic) {
    return { ok: false, error: units.length > 0 ? "Choose the unit or write the topic." : "Write the topic." };
  }
  if (topic.length > TOPIC_MAX) return { ok: false, error: `The topic is too long (${TOPIC_MAX} letters at most).` };
  if (input.unitId !== null && input.unitId !== savedUnitId && !units.some((x) => x.unitId === input.unitId)) {
    return { ok: false, error: "This unit is not in the syllabus of the subject any more. Open the page again." };
  }
  return { ok: true, unitId: input.unitId, topic: topic || null };
}

// ---- The classes of a month ----------------------------------------------------------

export type TaughtState = "taken" | "not_marked" | "not_held";
type Countable = { state: TaughtState; taught: Taught | null; staffId: number | null; teacher: string | null };

export type ClassCount = { classes: number; taken: number; notMarked: number; notHeld: number; withoutTopic: number };

export function countClasses(list: readonly Countable[]): ClassCount {
  const n = (state: TaughtState) => list.filter((x) => x.state === state).length;
  return {
    classes: list.length,
    taken: n("taken"),
    notMarked: n("not_marked"),
    notHeld: n("not_held"),
    withoutTopic: list.filter(hasNoTopic).length,
  };
}

/** Held, and nobody wrote what was taught. */
export const hasNoTopic = (x: Pick<Countable, "state" | "taught">) => x.state === "taken" && x.taught === null;

/** A line per teacher by name; classes without a teacher come last. */
export function byTeacher(list: readonly Countable[]): Array<ClassCount & { staffId: number | null; teacher: string | null }> {
  const groups = new Map<number | null, Countable[]>();
  for (const x of list) groups.set(x.staffId, [...(groups.get(x.staffId) ?? []), x]);
  return [...groups]
    .map(([staffId, own]) => ({ staffId, teacher: staffId === null ? null : own[0].teacher, ...countClasses(own) }))
    .sort((a, b) => Number(a.staffId === null) - Number(b.staffId === null) || (a.teacher ?? "").localeCompare(b.teacher ?? ""));
}

export type TaughtShow = "" | "taken" | "not_marked" | "not_held" | "no_topic";
export const readShow = (raw: unknown): TaughtShow =>
  raw === "taken" || raw === "not_marked" || raw === "not_held" || raw === "no_topic" ? raw : "";
export const isShown = (x: Pick<Countable, "state" | "taught">, show: TaughtShow) =>
  show === "" || (show === "no_topic" ? hasNoTopic(x) : x.state === show);

// ---- The way back --------------------------------------------------------------------

/** Back to the page the topic was written on, with a message; anything else goes to the day's classes. */
export function backWithNotice(back: string, notice: string, fallback: string): string {
  const [path, query = ""] = back.split("?");
  const ok = path === "/attendance/classes" || path === "/attendance/taken";
  const q = new URLSearchParams(ok ? query : "");
  q.set("notice", notice);
  return `${ok ? path : fallback}?${q}`;
}
