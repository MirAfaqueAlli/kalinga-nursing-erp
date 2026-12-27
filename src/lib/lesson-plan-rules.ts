/**
 * Pure rules for lesson plans: which topics are taught, the dates of the others
 * from the classes on the timetable, and whether a subject keeps up.
 */

/** Only theory and practical classes are planned; hospital duty has its rotations and log book. */
export type PlanKind = "theory" | "practical";
export const PLAN_KINDS: readonly PlanKind[] = ["theory", "practical"];
export const readKind = (raw: unknown): PlanKind => (raw === "practical" ? "practical" : "theory");

export const TOPIC_LENGTH = 255;
export const MOST_CLASSES = 99;
export const MOST_TOPICS = 60;
/** From this many classes a subject is shown as behind; fewer is normal in a week. */
export const BEHIND_FROM = 3;

export type PlanTopic = {
  planId: number;
  unitId: number;
  topic: string;
  kind: PlanKind;
  /** Classes it is planned to take. */
  classes: number;
  /** Taught in a class whose attendance is not in the ERP. */
  taughtBefore: string | null;
};

/** A class with attendance in which a topic was taught. */
export type Lesson = {
  planId: number;
  sessionId: number;
  date: string;
  startTime: string | null;
  sectionId: number | null;
  teacher: string | null;
};

/** A class on the timetable on one date. */
export type PlannedClass = { date: string; startTime: string; endTime: string; kind: PlanKind; sectionId: number | null };

export type TopicState = PlanTopic & {
  taught: boolean;
  /** Classes it has had so far. */
  had: number;
  /** Classes it still needs. */
  left: number;
  /** First and last day it was taught. */
  from: string | null;
  to: string | null;
  teachers: string[];
  /** The days it comes to next; fewer than `left` when there are no more classes. */
  dates: string[];
};

const minutes = (time: string) => {
  const [h, m] = time.split(":").map(Number);
  return h * 60 + m;
};
export const lengthOf = (x: { startTime: string | null; endTime: string | null }) =>
  x.startTime && x.endTime ? Math.max(0, minutes(x.endTime) - minutes(x.startTime)) : 0;

/**
 * One line of classes: those of the whole batch, and of one section where a
 * subject is taught to each section by itself. The others get the same topics.
 */
export function oneSection<T extends { kind: PlanKind; sectionId: number | null }>(classes: readonly T[]): T[] {
  const first = new Map<PlanKind, number>();
  for (const x of classes) {
    if (x.sectionId !== null) first.set(x.kind, Math.min(first.get(x.kind) ?? Infinity, x.sectionId));
  }
  return classes.filter((x) => x.sectionId === null || x.sectionId === first.get(x.kind));
}

/** Classes of the whole batch, and of the section that had the most. */
function countHad(lessons: readonly Lesson[]): number {
  const sections = new Map<number, number>();
  let whole = 0;
  for (const x of lessons) {
    if (x.sectionId === null) whole += 1;
    else sections.set(x.sectionId, (sections.get(x.sectionId) ?? 0) + 1);
  }
  return whole + Math.max(0, ...sections.values());
}

/**
 * How each topic stands, in the order they are taught. A topic is taught when it
 * had its classes, when a later one of the same kind was started after it, or when
 * it was marked as taught before. The others get the classes to come, one after the other.
 */
export function followPlan(topics: readonly PlanTopic[], lessons: readonly Lesson[], toCome: readonly PlannedClass[]): TopicState[] {
  const byTopic = new Map<number, Lesson[]>();
  for (const x of lessons) byTopic.set(x.planId, [...(byTopic.get(x.planId) ?? []), x]);
  const at = (x: Lesson) => `${x.date} ${x.startTime ?? ""}`;

  const states: TopicState[] = topics.map((t, i) => {
    const own = (byTopic.get(t.planId) ?? []).sort((a, b) => at(a).localeCompare(at(b)));
    const had = countHad(own);
    const last = own.at(-1);
    const wentOn =
      last !== undefined &&
      topics.slice(i + 1).some((n) => n.kind === t.kind && (byTopic.get(n.planId) ?? []).some((x) => at(x) > at(last)));
    const taught = t.taughtBefore !== null || had >= t.classes || wentOn;
    return {
      ...t,
      taught,
      had,
      left: taught ? 0 : t.classes - had,
      from: own[0]?.date ?? t.taughtBefore,
      to: last?.date ?? t.taughtBefore,
      teachers: [...new Set(own.flatMap((x) => x.teacher ?? []))],
      dates: [],
    };
  });

  for (const kind of PLAN_KINDS) {
    const days = oneSection(toCome)
      .filter((x) => x.kind === kind)
      .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime))
      .map((x) => x.date);
    let i = 0;
    for (const t of states) {
      if (t.kind !== kind || t.taught) continue;
      t.dates = days.slice(i, i + t.left);
      i += t.left;
    }
  }
  return states;
}

export type PlanStanding =
  | { key: "none" }
  | { key: "done" }
  /** Not one class on the timetable, so there are no dates. */
  | { key: "no_timetable" }
  /** More classes needed than there are left. */
  | { key: "short"; classes: number }
  | { key: "behind"; classes: number }
  | { key: "on_time" }
  /** The year is over. */
  | { key: "not_taught"; topics: number };

/**
 * How a subject stands. "Behind" is measured against an even pace over all its
 * classes of the year, so a plan with classes to spare is not behind for using some.
 */
export function standing(p: {
  states: readonly TopicState[];
  /** Classes on the timetable so far and still to come, of one section. */
  past: Record<PlanKind, number>;
  coming: Record<PlanKind, number>;
  isOver: boolean;
}): PlanStanding {
  if (p.states.length === 0) return { key: "none" };
  const open = p.states.filter((x) => !x.taught);
  if (open.length === 0) return { key: "done" };
  if (p.isOver) return { key: "not_taught", topics: open.length };
  if (p.past.theory + p.past.practical + p.coming.theory + p.coming.practical === 0) return { key: "no_timetable" };
  const short = shortKinds(p.states, p.coming).reduce((n, x) => n + x.classes, 0);
  let behind = 0;
  for (const kind of PLAN_KINDS) {
    const own = p.states.filter((x) => x.kind === kind);
    const all = p.past[kind] + p.coming[kind];
    if (all === 0) continue;
    const needed = own.reduce((n, x) => n + x.classes, 0);
    const done = own.reduce((n, x) => n + (x.taught ? x.classes : x.had), 0);
    behind += Math.max(0, Math.floor((needed * p.past[kind]) / all) - done);
  }
  if (short > 0) return { key: "short", classes: short };
  if (behind >= BEHIND_FROM) return { key: "behind", classes: behind };
  return { key: "on_time" };
}

/** The kinds that need more classes than there are left, with how many. */
export function shortKinds(states: readonly TopicState[], coming: Record<PlanKind, number>): Array<{ kind: PlanKind; classes: number }> {
  return PLAN_KINDS.flatMap((kind) => {
    const classes = states.reduce((n, x) => n + (x.kind === kind ? x.left : 0), 0) - coming[kind];
    return classes > 0 ? [{ kind, classes }] : [];
  });
}

const classesText = (n: number) => `${n} ${n === 1 ? "class" : "classes"}`;

export function standingText(x: PlanStanding): string {
  switch (x.key) {
    case "none":
      return "No plan yet";
    case "done":
      return "All taught";
    case "no_timetable":
      return "Not on timetable";
    case "short":
      return `${classesText(x.classes)} too few`;
    case "behind":
      return `${classesText(x.classes)} behind`;
    case "on_time":
      return "On time";
    case "not_taught":
      return `${x.topics} ${x.topics === 1 ? "topic" : "topics"} not taught`;
  }
}
export const isProblem = (x: PlanStanding) => x.key === "short" || x.key === "behind" || x.key === "not_taught";

// ---- Topics from the syllabus --------------------------------------------------------

export type SyllabusUnit = { title: string; hours: number; practicalHours: number; content: string | null };
export type NewTopic = { topic: string; kind: PlanKind; classes: number };

const PRACTICAL = /^practical\s*:\s*/i;
const upper = (x: string) => x.charAt(0).toUpperCase() + x.slice(1);

/** The topics the syllabus prints under a unit, one per line. */
export function syllabusLines(content: string | null): Array<{ topic: string; kind: PlanKind }> {
  return (content ?? "")
    .split("\n")
    .map((x) => x.replace(/\s+/g, " ").trim())
    .filter(Boolean)
    .map((x) =>
      PRACTICAL.test(x)
        ? { topic: upper(x.replace(PRACTICAL, "")).slice(0, TOPIC_LENGTH), kind: "practical" as const }
        : { topic: x.slice(0, TOPIC_LENGTH), kind: "theory" as const },
    )
    .filter((x) => x.topic);
}

/** Shares `classes` out over the topics; with more topics than classes, neighbours are taught together. */
function share(lines: readonly string[], kind: PlanKind, classes: number): NewTopic[] {
  if (lines.length <= classes) {
    const each = Math.floor(classes / lines.length);
    const more = classes % lines.length;
    return lines.map((topic, i) => ({ topic, kind, classes: Math.min(MOST_CLASSES, each + (i < more ? 1 : 0)) }));
  }
  const out: NewTopic[] = [];
  let taken = 0;
  for (let i = 0; i < classes; i++) {
    const n = Math.floor(((i + 1) * lines.length) / classes) - taken;
    let own = "";
    for (const line of lines.slice(taken, taken + n)) {
      const joined = own ? `${own}; ${line}` : line;
      // Never cut a topic to make it fit: it gets a row of its own.
      if (joined.length > TOPIC_LENGTH) {
        out.push({ topic: own, kind, classes: 1 });
        own = line;
      } else own = joined;
    }
    out.push({ topic: own, kind, classes: 1 });
    taken += n;
  }
  return out;
}

/** A first plan for a unit: its topics, with as many classes as its hours need. */
export function topicsFromSyllabus(unit: SyllabusUnit, classMinutes: Record<PlanKind, number>): NewTopic[] {
  const lines = syllabusLines(unit.content);
  const hours = { practical: unit.practicalHours, theory: Math.max(0, unit.hours - unit.practicalHours) };
  return PLAN_KINDS.flatMap((kind) => {
    const own = lines.filter((x) => x.kind === kind).map((x) => x.topic);
    if (own.length === 0) {
      if (hours[kind] === 0 && (kind === "practical" || lines.length > 0)) return [];
      own.push(unit.title.slice(0, TOPIC_LENGTH));
    }
    return share(own, kind, Math.max(1, Math.round((hours[kind] * 60) / classMinutes[kind])));
  });
}

/** The length most classes of a kind have, in minutes; an hour while there are none. */
export function usualMinutes(classes: ReadonlyArray<{ kind: PlanKind; startTime: string; endTime: string }>): Record<PlanKind, number> {
  const usual = (kind: PlanKind) => {
    const n = new Map<number, number>();
    for (const x of classes) if (x.kind === kind && lengthOf(x) > 0) n.set(lengthOf(x), (n.get(lengthOf(x)) ?? 0) + 1);
    return [...n].sort((a, b) => b[1] - a[1] || a[0] - b[0])[0]?.[0] ?? 60;
  };
  return { theory: usual("theory"), practical: usual("practical") };
}

// ---- Changing the topics of a unit ---------------------------------------------------

export type TopicRow = { planId: number | null; topic: string; kind: PlanKind; classes: number };

/** The rows of the page as they can be saved, or what is wrong with them. Empty new rows are left out. */
export function readRows(raw: readonly TopicRow[]): { ok: true; rows: TopicRow[] } | { ok: false; error: string } {
  const rows = raw
    .map((x) => ({ ...x, topic: x.topic.replace(/\s+/g, " ").trim() }))
    .filter((x) => x.topic || x.planId !== null);
  if (rows.length > MOST_TOPICS) return { ok: false, error: `A unit can have ${MOST_TOPICS} topics at most.` };
  for (const [i, x] of rows.entries()) {
    if (!x.topic) return { ok: false, error: `Write topic ${i + 1}, or remove it.` };
    if (x.topic.length > TOPIC_LENGTH) return { ok: false, error: `Topic ${i + 1} is too long (${TOPIC_LENGTH} letters at most).` };
    if (!Number.isInteger(x.classes) || x.classes < 1 || x.classes > MOST_CLASSES) {
      return { ok: false, error: `Topic ${i + 1} needs 1 to ${MOST_CLASSES} classes.` };
    }
  }
  const ids = rows.flatMap((x) => x.planId ?? []);
  if (new Set(ids).size !== ids.length) return { ok: false, error: "Open the page again." };
  return { ok: true, rows };
}

/** What a unit looked like when the page was opened, so a change made meanwhile is not lost. */
export const rowsKey = (rows: readonly TopicRow[]) => JSON.stringify(rows.map((x) => [x.planId, x.topic, x.kind, x.classes]));

// ---- Taking attendance ---------------------------------------------------------------

/** A planned topic to choose when the attendance of a class is taken. */
export type PlannedTopic = {
  planId: number;
  topic: string;
  kind: PlanKind;
  unit: { unitId: number; unitNo: number; part: string | null; title: string };
  classes: number;
  had: number;
  taught: boolean;
};

/** The topic that comes next in a class of this kind; null when all are taught. */
export const nextTopic = (planned: readonly PlannedTopic[], kind: PlanKind | null): PlannedTopic | null =>
  kind === null ? null : (planned.find((x) => x.kind === kind && !x.taught) ?? null);

/** The first ones to offer: chosen before, then the next not taught yet, `most` together but always one more. */
export function offeredTopics(planned: readonly PlannedTopic[], kind: PlanKind | null, chosen: readonly number[], most = 3): PlannedTopic[] {
  const next = planned.filter((x) => !x.taught && (kind === null || x.kind === kind) && !chosen.includes(x.planId)).slice(0, Math.max(1, most - chosen.length));
  return planned.filter((x) => chosen.includes(x.planId) || next.includes(x));
}

/** "class 2 of 3" beside a topic that takes more than one class. */
export const whichClass = (x: Pick<PlannedTopic, "classes" | "had" | "taught">) =>
  x.classes > 1 && !x.taught ? `class ${x.had + 1} of ${x.classes}` : null;

/** "Anatomy, Unit 2"; subjects without parts just "Unit 2". */
export const unitLabel = (x: { part: string | null; unitNo: number }) => (x.part ? `${x.part}, Unit ${x.unitNo}` : `Unit ${x.unitNo}`);

// ---- Showing -------------------------------------------------------------------------

/** "05/01/2027", "05/01/2027 to 07/01/2027", or null. */
export function spanText(from: string | null, to: string | null, format: (iso: string) => string): string | null {
  if (!from) return null;
  return to && to !== from ? `${format(from)} to ${format(to)}` : format(from);
}

export const hoursText = (mins: number) => {
  const h = Math.round((mins / 60) * 10) / 10;
  return Number.isInteger(h) ? String(h) : h.toFixed(1);
};

/** The written lesson plan of a topic; every part is optional. */
export type Details = {
  objectives: string | null;
  method: string | null;
  aids: string | null;
  evaluation: string | null;
  books: string | null;
};
export const DETAILS: ReadonlyArray<{ name: keyof Details; label: string; max: number; big?: boolean; example?: string }> = [
  { name: "objectives", label: "Objectives", max: 4000, big: true, example: "At the end of the class the students will be able to…" },
  { name: "evaluation", label: "Evaluation", max: 500, big: true, example: "e.g. Questions at the end of the class" },
  { name: "method", label: "Teaching method", max: 255, example: "e.g. Lecture cum discussion" },
  { name: "aids", label: "Teaching aids", max: 255, example: "e.g. Chart, model, slides" },
  { name: "books", label: "Books", max: 500 },
];
