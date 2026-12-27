/**
 * Pure rules for the subjects of a batch and who teaches them. A teacher can
 * do several parts of one subject (theory and practical, say); the parts are
 * kept as joined codes in `offering_faculty.role` ("theory,practical").
 */

/** Length of `offering_faculty.role`. */
const ROLE_COLUMN = 30;

export type RolePart = { code: string; label: string };

/** "theory,practical" → ["theory", "practical"]. */
export function rolesOf(stored: string | null | undefined): string[] {
  return [...new Set((stored ?? "").split(",").map((x) => x.trim()).filter(Boolean))];
}

/** Codes in the order of the list; null when they don't fit the column. */
export function joinRoles(codes: readonly string[], order: readonly string[]): string | null {
  const at = (c: string) => (order.includes(c) ? order.indexOf(c) : order.length);
  const joined = rolesOf(codes.join(","))
    .sort((x, y) => at(x) - at(y))
    .join(",");
  return joined.length > ROLE_COLUMN ? null : joined;
}

/** "Theory, Practical / Lab". */
export function rolesText(stored: string | null | undefined, parts: readonly RolePart[]): string {
  return rolesOf(stored)
    .map((code) => parts.find((p) => p.code === code)?.label ?? code.replace(/_/g, " "))
    .join(", ");
}

/** The part of the subject someone does by taking a class of this kind; null for a free period. */
export function roleForClass(slotTypeCode: string | null | undefined): string | null {
  switch (slotTypeCode) {
    case "theory":
      return "theory";
    case "lab":
    case "practical":
      return "practical";
    case "clinical":
      return "clinical";
    default:
      return null;
  }
}

/** The part of a subject whose teacher covers hours of this kind in the Curriculum. */
export function partForHours(component: string): string {
  if (component === "tutorial") return "theory";
  if (component === "internship") return "clinical";
  return component;
}

/**
 * The parts to choose teachers for: those with hours in the Curriculum and any
 * someone already does. A subject without hours is open for all of them.
 */
export function partsToTeach(hours: ReadonlyMap<string, number>, taught: readonly string[], all: readonly string[]): string[] {
  const needed = all.filter((code) => (hours.get(code) ?? 0) > 0);
  const base = needed.length > 0 ? needed : all;
  return [...all.filter((code) => base.includes(code) || taught.includes(code)), ...taught.filter((c) => !all.includes(c))].filter(
    (code, i, list) => list.indexOf(code) === i,
  );
}

/** The people a list offers, with the chosen ones first. */
export function splitChosen<T extends { staffId: number }>(people: readonly T[], first: readonly number[]): { first: T[]; rest: T[] } {
  const ids = new Set(first);
  return { first: people.filter((p) => ids.has(p.staffId)), rest: people.filter((p) => !ids.has(p.staffId)) };
}

/** The parts of a subject nobody who works here teaches yet. */
export function partsWithoutTeacher(
  hours: ReadonlyMap<string, number>,
  teachers: ReadonlyArray<{ role: string | null; status: string }>,
  all: readonly string[],
): string[] {
  const here = teachers.filter((t) => t.status === "active").flatMap((t) => rolesOf(t.role));
  return partsToTeach(hours, teachers.flatMap((t) => rolesOf(t.role)), all).filter((code) => !here.includes(code));
}

/** What the subjects list says about teachers: how many there are, or what is still missing. */
export function teacherStatus(
  hours: ReadonlyMap<string, number>,
  teachers: ReadonlyArray<{ role: string | null; status: string }>,
  all: readonly string[],
): { count: number; missing: string[]; none: boolean } {
  const count = teachers.filter((t) => t.status === "active" && rolesOf(t.role).length > 0).length;
  return { count, missing: partsWithoutTeacher(hours, teachers, all), none: count === 0 };
}

/** Which course and year of study the list opens on: the one asked for, else the first with a batch. */
export function chooseYear(
  courses: ReadonlyArray<{ programmeId: number; years: number }>,
  batches: ReadonlyArray<{ batchId: number; programmeId: number; yearNo: number | null }>,
  asked: { batchId?: number; programmeId?: number; yearNo?: number },
): { programmeId: number; yearNo: number | null; batchId: number | null } | null {
  const one = batches.find((b) => b.batchId === asked.batchId);
  if (one) return { programmeId: one.programmeId, yearNo: one.yearNo, batchId: one.yearNo === null ? one.batchId : null };
  const course =
    courses.find((c) => c.programmeId === asked.programmeId) ??
    courses.find((c) => batches.some((b) => b.programmeId === c.programmeId)) ??
    courses[0];
  if (!course) return null;
  const studying = batches.flatMap((b) => (b.programmeId === course.programmeId && b.yearNo !== null ? [b.yearNo] : []));
  const valid = asked.yearNo !== undefined && asked.yearNo >= 1 && asked.yearNo <= course.years;
  return {
    programmeId: course.programmeId,
    yearNo: valid ? (asked.yearNo as number) : studying.length > 0 ? Math.min(...studying) : 1,
    batchId: null,
  };
}

/** A subject as the teacher panel needs it. */
export type AssignSubject = {
  offeringId: number;
  title: string;
  code: string;
  /** Parts to choose teachers for, with the Curriculum's hours (0 = none written there). */
  parts: Array<{ code: string; hours: number }>;
  teachers: Array<{ staffId: number; name: string; left: boolean; roles: string[]; classes: number }>;
  /** Classes on the timetable without a teacher. */
  alone: number;
  /** How the teachers stood when the page was opened. */
  was: string;
};

export type AssignPerson = {
  staffId: number;
  name: string;
  code: string | null;
  designation: string | null;
  /** Subjects taught besides those on the page. */
  otherSubjects: number;
  classes: number;
};

/** How a subject's teachers stood when a page was opened, to notice someone else's change. */
export function teachersKey(teachers: ReadonlyArray<{ staffId: number; role: string | null }>): string {
  return teachers
    .map((t) => `${t.staffId}:${rolesOf(t.role).sort().join("+")}`)
    .sort()
    .join("|");
}

export type TeacherLine = { staffId: number; roles: string[] };
export type LeavingLine = {
  staffId: number;
  /** Who takes the classes; "none" leaves them without a teacher; null = not said. */
  to: number | "none" | null;
};

/**
 * What is asked for one subject on the Assign teachers page, checked against how things stand now.
 * `current` holds everyone teaching the subject with the classes still to come.
 */
export function planTeachers(p: {
  current: ReadonlyArray<{ staffId: number; name: string; role: string | null; classes: number }>;
  keep: readonly TeacherLine[];
  leaving: readonly LeavingLine[];
  names: ReadonlyMap<number, string>;
}):
  | { error: string }
  | { added: TeacherLine[]; changed: TeacherLine[]; removed: Array<{ staffId: number; to: number | null; classes: number }> } {
  const name = (id: number) => p.names.get(id) ?? p.current.find((x) => x.staffId === id)?.name ?? "This teacher";
  const seen = new Set<number>();
  for (const x of [...p.keep, ...p.leaving]) {
    if (seen.has(x.staffId)) return { error: `${name(x.staffId)} is in the list twice.` };
    seen.add(x.staffId);
  }
  const none = p.keep.find((x) => x.roles.length === 0);
  if (none) return { error: `Tick what ${name(none.staffId)} teaches.` };

  const now = new Map(p.current.map((x) => [x.staffId, x]));
  const removed: Array<{ staffId: number; to: number | null; classes: number }> = [];
  for (const x of p.leaving) {
    const cur = now.get(x.staffId);
    if (!cur) continue;
    if (cur.classes > 0 && x.to === null) {
      return {
        error: `${cur.name} has ${cur.classes} ${cur.classes === 1 ? "class" : "classes"} of this subject. Choose who takes ${cur.classes === 1 ? "it" : "them"}.`,
      };
    }
    if (typeof x.to === "number" && !p.keep.some((k) => k.staffId === x.to)) {
      return { error: `Choose a teacher of this subject to take ${cur.name}'s classes.` };
    }
    removed.push({ staffId: x.staffId, to: typeof x.to === "number" ? x.to : null, classes: cur.classes });
  }
  const same = (x: TeacherLine) => {
    const had = rolesOf(now.get(x.staffId)?.role);
    return had.length === x.roles.length && x.roles.every((r) => had.includes(r));
  };
  return {
    added: p.keep.filter((x) => !now.has(x.staffId)),
    changed: p.keep.filter((x) => now.has(x.staffId) && !same(x)),
    removed,
  };
}
