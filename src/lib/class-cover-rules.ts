/** Pure rules for substitute teachers: who is free to take a class, in which order, fair picks for several at once, and one row per absent teacher. */
import { addDaysIso, leaveCoversClass, timesOverlap } from "@/lib/timetable-rules";

/**
 * substitution.status:
 *   open        nobody asked yet
 *   declined    the teacher asked said no (substitute_staff_id still names them)
 *   assigned    asked, waiting for an answer
 *   accepted    agreed
 *   not_needed  the class's own teacher takes it after all
 *   not_held    nobody takes it; the class is not held
 *   called_off  not held for another reason, said on the Attendance page; nobody
 *               is away, so it is no cover and the substitute pages leave it out
 *   cancelled   the reason went away (leave cancelled, holiday, class removed)
 * Only "cancelled" is opened again by itself when a new leave needs it.
 */
export const COVER_TO_ARRANGE = ["open", "declined"] as const;
export const COVER_TAKEN = ["assigned", "accepted"] as const;
export const COVER_SETTLED = ["accepted", "not_needed", "not_held"] as const;

/** Reason of a request opened because the teacher was marked absent. */
export const ABSENT_REASON = "Marked absent";

/** Reasons of requests that open and close by themselves with hospital and exam duty. */
export const HOSPITAL_REASON = "At the hospital with students";
export const EXAM_REASON = "On exam duty";

/** The class doesn't take place, whatever the reason. */
export const COVER_NOT_HELD = ["not_held", "called_off"] as const;

const has = (list: readonly string[], status: string | null | undefined) => list.includes(status ?? "");
export const isToArrange = (status: string | null | undefined) => has(COVER_TO_ARRANGE, status);
export const isNotHeld = (status: string | null | undefined) => has(COVER_NOT_HELD, status);
export const isTaken = (status: string | null | undefined) => has(COVER_TAKEN, status);

/** Whether a class still needs someone: its teacher is away, or cover was asked for, and nothing is settled. */
export function needsCover(p: { teacherAway: boolean; status: string | null | undefined }): boolean {
  if (isToArrange(p.status)) return true;
  return p.teacherAway && (!p.status || p.status === "cancelled");
}

/** Why a teacher is away, in words everyone may read: never the kind of leave or its reason. */
export function awayText(p: { leaveId: number | null; reason: string | null }): string {
  if (p.leaveId !== null) return "On leave";
  if (p.reason === ABSENT_REASON) return "Away";
  if (p.reason === HOSPITAL_REASON) return "Hospital duty";
  if (p.reason === EXAM_REASON) return "Exam duty";
  return p.reason?.trim() || "Away";
}

export function isOver(p: { date: string; endTime: string }, now: { date: string; time: string }): boolean {
  return p.date < now.date || (p.date === now.date && p.endTime.slice(0, 5) <= now.time);
}

// ---- Who is free -------------------------------------------------------------------

type Timed = { startTime: string; endTime: string };
type Busy = Timed & { staffId: number };

/** Everything that keeps teachers from taking a class on one day. */
export type CoverDay = {
  /** Own classes, and covers they were asked for or agreed to. */
  classes: Busy[];
  exams: Busy[];
  leave: Array<{ staffId: number; halfDay: boolean; halfDaySlot: string | null }>;
  absent: number[];
  /** Own classes someone else was needed for, other than for leave (training, a meeting). */
  away: Busy[];
  hospital: number[];
  /** When the first half of a half-day leave ends. */
  split: string;
};

/** Why someone can't take a class, to follow their name ("is on leave then"), or null. */
export function whyNotFree(staffId: number, x: Timed, day: CoverDay): string | null {
  const overlaps = (b: Busy) => b.staffId === staffId && timesOverlap(x.startTime, x.endTime, b.startTime, b.endTime);
  if (day.leave.some((l) => l.staffId === staffId && leaveCoversClass(l, x.startTime, x.endTime, day.split))) {
    return "is on leave then";
  }
  if (day.absent.includes(staffId)) return "is marked absent that day";
  if (day.away.some(overlaps)) return "is away then";
  if (day.exams.some(overlaps)) return "is on exam duty then";
  if (day.classes.some(overlaps)) return "has another class then";
  return null;
}

export type FreeTeacher = {
  staffId: number;
  name: string;
  /** Hospital duty and being away for part of the day may still leave time, so those teachers come last instead of being left out. */
  group: "subject" | "free" | "hospital" | "away";
  /** Classes and covers they already have that day. */
  load: number;
  saidNo: boolean;
};

const GROUP_ORDER = { subject: 0, free: 1, hospital: 2, away: 3 } as const;

/** Teachers free for a class: those of the subject first, then whoever has the lightest day. */
export function freeTeachers(p: {
  cls: Timed & { teacherId: number | null; saidNoId: number | null };
  people: ReadonlyArray<{ staffId: number; name: string }>;
  subjectTeacherIds: ReadonlySet<number>;
  day: CoverDay;
}): FreeTeacher[] {
  return p.people
    .filter((x) => x.staffId !== p.cls.teacherId && whyNotFree(x.staffId, p.cls, p.day) === null)
    .map((x) => ({
      staffId: x.staffId,
      name: x.name,
      group: p.day.away.some((b) => b.staffId === x.staffId)
        ? ("away" as const)
        : p.day.hospital.includes(x.staffId)
          ? ("hospital" as const)
          : p.subjectTeacherIds.has(x.staffId)
            ? ("subject" as const)
            : ("free" as const),
      load: p.day.classes.filter((b) => b.staffId === x.staffId).length,
      saidNo: x.staffId === p.cls.saidNoId,
    }))
    .sort(
      (a, b) =>
        Number(a.saidNo) - Number(b.saidNo) ||
        GROUP_ORDER[a.group] - GROUP_ORDER[b.group] ||
        a.load - b.load ||
        a.name.localeCompare(b.name),
    );
}

export type ToFill = Timed & {
  subId: number;
  /** The weekly class it belongs to. */
  slotId: number;
  date: string;
  free: ReadonlyArray<Pick<FreeTeacher, "staffId" | "group" | "load" | "saidNo">>;
};

/** How many more classes a teacher of the subject takes before someone else is suggested. */
const SUBJECT_FIRST = 4;
/** What a date they can't take counts, so one person keeps a weekly class where possible. */
const DATE_MISSED = 2;

/**
 * A teacher for each class, shared out fairly: whoever has taken the fewest
 * covers this year (`covers`) and has the lightest day, the subject's own
 * teachers a few classes ahead of others. A weekly class goes to one person for
 * all its dates where possible. Nobody twice at the same time; teachers on
 * hospital duty or away that day and those who said no are left out. `chosen` stays.
 */
export function suggestAll(
  rows: readonly ToFill[],
  chosen: ReadonlyMap<number, number> = new Map(),
  covers: ReadonlyMap<number, number> = new Map(),
): Map<number, number> {
  const picks = new Map([...chosen].filter(([, staffId]) => staffId > 0));
  const usable = (t: ToFill["free"][number]) => !t.saidNo && t.group !== "hospital" && t.group !== "away";
  for (const slotId of new Set(rows.map((x) => x.slotId))) {
    for (;;) {
      const left = rows.filter((x) => x.slotId === slotId && !picks.has(x.subId));
      let best: { cost: number; staffId: number; take: ToFill[] } | null = null;
      for (const staffId of new Set(left.flatMap((x) => x.free.filter(usable).map((t) => t.staffId)))) {
        const given = rows.filter((x) => picks.get(x.subId) === staffId);
        const take = left.filter(
          (x) =>
            x.free.some((t) => t.staffId === staffId && usable(t)) &&
            !given.some((g) => g.date === x.date && timesOverlap(g.startTime, g.endTime, x.startTime, x.endTime)),
        );
        if (take.length === 0) continue;
        const own = take.map((x) => x.free.find((t) => t.staffId === staffId)!);
        const load =
          take.reduce((n, x, i) => n + own[i].load + given.filter((g) => g.date === x.date).length, 0) / take.length;
        const cost =
          (covers.get(staffId) ?? 0) +
          given.length +
          load +
          (own.some((t) => t.group === "subject") ? 0 : SUBJECT_FIRST) +
          (left.length - take.length) * DATE_MISSED;
        if (!best || cost < best.cost) best = { cost, staffId, take };
      }
      if (!best) break;
      for (const x of best.take) picks.set(x.subId, best.staffId);
    }
  }
  return picks;
}

// ---- One absent teacher ------------------------------------------------------------

type Listed = Timed & {
  subId: number;
  slotId: number;
  date: string;
  status: string;
  teacherId: number | null;
  teacherName: string | null;
  substituteId: number | null;
  leaveId: number | null;
  leaveFrom: string | null;
  leaveTo: string | null;
  reason: string | null;
};

export type Absence = {
  /** Null: classes that have no teacher at all. */
  teacherId: number | null;
  name: string | null;
  why: string;
  spans: Array<{ from: string; to: string }>;
  classes: number;
  toArrange: number;
  waiting: number;
  notHeld: number;
  /** Over without anybody having agreed to take them. */
  missed: number;
  /** The first class still without anybody. */
  next: { date: string; startTime: string } | null;
};

/** Classes by the teacher who is away; whoever still needs a substitute soonest comes first. */
export function absences(rows: readonly Listed[], now: { date: string; time: string }): Absence[] {
  const byTeacher = new Map<number, Listed[]>();
  for (const x of rows) byTeacher.set(x.teacherId ?? 0, [...(byTeacher.get(x.teacherId ?? 0) ?? []), x]);
  const out = [...byTeacher.values()].map((list): Absence => {
    const live = list.filter((x) => !isOver(x, now));
    const open = live
      .filter((x) => isToArrange(x.status))
      .sort((a, b) => a.date.localeCompare(b.date) || a.startTime.localeCompare(b.startTime));
    const whys = [...new Set(list.map(awayText))];
    return {
      teacherId: list[0].teacherId,
      name: list[0].teacherName,
      why: whys.length > 1 && whys.includes("On leave") ? "On leave" : whys[0],
      spans: spansOf(list),
      classes: list.length,
      toArrange: open.length,
      waiting: live.filter((x) => x.status === "assigned").length,
      notHeld: list.filter((x) => x.status === "not_held").length,
      missed: list.filter((x) => isOver(x, now) && (isToArrange(x.status) || x.status === "assigned")).length,
      next: open[0] ? { date: open[0].date, startTime: open[0].startTime } : null,
    };
  });
  const rank = (x: Absence) => (x.next ? `0${x.next.date}${x.next.startTime}` : x.waiting > 0 ? "1" : "2");
  return out.sort(
    (a, b) =>
      rank(a).localeCompare(rank(b)) ||
      Number(a.teacherId === null) - Number(b.teacherId === null) ||
      (a.name ?? "").localeCompare(b.name ?? ""),
  );
}

/** From when to when someone is away: the dates of a leave; for any other reason first to last class, with a new time away after more than a week without one. */
export function spansOf(
  rows: ReadonlyArray<Pick<Listed, "date" | "leaveId" | "leaveFrom" | "leaveTo" | "reason">>,
): Array<{ from: string; to: string }> {
  const out: Array<{ key: string; from: string; to: string }> = [];
  for (const x of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const key = x.leaveId !== null ? `l${x.leaveId}` : `r${x.reason ?? ""}`;
    const from = x.leaveFrom ?? x.date;
    const to = x.leaveTo ?? x.date;
    const same = out.findLast((k) => k.key === key && (x.leaveId !== null || addDaysIso(k.to, 7) >= x.date));
    if (same) same.to = same.to > to ? same.to : to;
    else out.push({ key, from, to });
  }
  return out.map(({ from, to }) => ({ from, to })).sort((a, b) => a.from.localeCompare(b.from));
}

type Scoped = { subId: number; slotId: number; status: string; substituteId: number | null; over: boolean };

/**
 * The classes that can change together with one: the same weekly class, and all.
 * For a class still to arrange these are the others to arrange; otherwise those
 * in the same state with the same substitute.
 */
export function alike<T extends Scoped>(rows: readonly T[], row: Scoped): { weekly: T[]; all: T[] } {
  const all = rows.filter(
    (x) =>
      !x.over &&
      (isToArrange(row.status) ? isToArrange(x.status) : x.status === row.status && x.substituteId === row.substituteId),
  );
  return { weekly: all.filter((x) => x.slotId === row.slotId), all };
}

/** Which of these classes someone can take, given what they are already chosen for elsewhere on the page. */
export function canTake<T extends Timed & { subId: number; date: string; free: ReadonlyArray<{ staffId: number }> }>(
  staffId: number,
  wanted: readonly T[],
  rows: readonly T[],
  chosen: ReadonlyMap<number, number>,
): T[] {
  const ids = new Set(wanted.map((x) => x.subId));
  const given = rows.filter((x) => !ids.has(x.subId) && chosen.get(x.subId) === staffId);
  const out: T[] = [];
  for (const x of wanted) {
    const busy = [...given, ...out].some(
      (g) => g.date === x.date && timesOverlap(g.startTime, g.endTime, x.startTime, x.endTime),
    );
    if (!busy && x.free.some((t) => t.staffId === staffId)) out.push(x);
  }
  return out;
}

// ---- Teachers at the hospital or on exam duty --------------------------------------

export type TaughtClass = Timed & { slotId: number; staffId: number | null; isExtra: boolean };
export type AwayOnDuty = {
  hospital: ReadonlyArray<{ staffId: number; from: string; to: string }>;
  exams: ReadonlyArray<Busy & { date: string }>;
};

/**
 * Why a class's own teacher can't take it that day, or null: at the hospital with students all day,
 * or on exam duty at that time. An extra class was put on a hospital day on purpose, so it stays theirs.
 */
export function dutyDuring(duty: AwayOnDuty, date: string, x: TaughtClass): string | null {
  if (x.staffId === null) return null;
  if (!x.isExtra && duty.hospital.some((h) => h.staffId === x.staffId && h.from <= date && date <= h.to)) return HOSPITAL_REASON;
  const examining = duty.exams.some(
    (e) => e.staffId === x.staffId && e.date === date && timesOverlap(e.startTime, e.endTime, x.startTime, x.endTime),
  );
  return examining ? EXAM_REASON : null;
}

type Request = { subId: number; status: string; leaveId: number | null; reason: string | null };

/**
 * What to do with a request now: "stopped" when the class is not held any more, "back" when it was
 * opened for hospital or exam duty that is over or changed; null: leave it. Leave is looked after elsewhere.
 */
export function requestToClose(x: Request, p: { stopped: boolean; duty: string | null }): "stopped" | "back" | null {
  if (x.status === "cancelled") return null;
  if (p.stopped) return "stopped";
  const byDuty = x.leaveId === null && (x.reason === HOSPITAL_REASON || x.reason === EXAM_REASON);
  return byDuty && p.duty === null ? "back" : null;
}
