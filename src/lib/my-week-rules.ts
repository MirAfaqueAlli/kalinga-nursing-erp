/** One's own week, for students and teachers (pure): its days, its columns, and what is said about each class. */
import type { Break } from "@/lib/day-list-rules";
import { isTaken } from "@/lib/class-cover-rules";
import { weekColumns, type GridColumn } from "@/lib/timetable-grid-rules";
import { addDaysIso, getIsoDayOfWeek, timesOverlap } from "@/lib/timetable-rules";

type Timed = { startTime: string; endTime: string };
export type WeekNote = { tone: "sky" | "green" | "amber" | "grey"; text: string };

export type WeekItem = Timed & {
  key: string;
  title: string;
  /** Teacher or batch, section, kind of class. */
  lines: string[];
  /** "theory", "lab"… or "exam", for the colour. */
  tone: string;
  notes: WeekNote[];
  /** Not held, or somebody else takes it. */
  muted: boolean;
};

export type WeekDay = {
  date: string;
  /** Above the classes: a holiday, or where the hospital duty is. */
  banners: string[];
  items: WeekItem[];
};

/** Monday to Sunday of the week with this day. */
export function weekOf(date: string): string[] {
  const monday = addDaysIso(date, 1 - getIsoDayOfWeek(date));
  return Array.from({ length: 7 }, (_, i) => addDaysIso(monday, i));
}

/** Sunday only when it has something. */
export const daysShown = <T extends Pick<WeekDay, "date" | "banners" | "items">>(days: readonly T[]): T[] =>
  days.filter((d) => getIsoDayOfWeek(d.date) < 7 || d.items.length > 0);

/** The columns of a week: those of its classes, and more for what falls outside them, such as an afternoon paper. */
export function myWeekColumns(classes: readonly Timed[], others: readonly Timed[], breaks: readonly Break[]): GridColumn[] {
  const columns = weekColumns(classes, breaks);
  const outside = others.filter((x) => !columns.some((k) => timesOverlap(k.start, k.end, x.startTime, x.endTime)));
  return outside.length > 0 ? weekColumns([...classes, ...outside], breaks) : columns;
}

/** The class is wholly within one of these papers, so the paper alone says enough. */
export const isWithin = (x: Timed, papers: readonly Timed[]): boolean =>
  papers.some((p) => p.startTime.slice(0, 5) <= x.startTime.slice(0, 5) && x.endTime.slice(0, 5) <= p.endTime.slice(0, 5));

export type OwnClass = {
  isNotHeld: boolean;
  needsCover: boolean;
  isExtra: boolean;
  substitutionStatus: string | null;
  originalStaffId: number | null;
  originalStaffName: string | null;
  effectiveStaffId: number | null;
  effectiveStaffName: string | null;
};

const extra = (x: OwnClass): WeekNote[] => (x.isExtra ? [{ tone: "green", text: "Extra class" }] : []);
const NOT_HELD: WeekNote = { tone: "grey", text: "Not held" };

/** For the students: who teaches, and what is different that day. A substitute counts once they agreed. */
export function forStudent(x: OwnClass, isOver: boolean): { teacher: string | null; notes: WeekNote[]; muted: boolean } {
  if (x.isNotHeld) return { teacher: x.originalStaffName, notes: [NOT_HELD], muted: true };
  if (x.needsCover || x.substitutionStatus === "assigned") {
    return { teacher: isOver ? null : "Teacher to be decided", notes: extra(x), muted: false };
  }
  const substitute = x.substitutionStatus === "accepted";
  return {
    teacher: x.effectiveStaffName ?? (isOver ? null : "Teacher to be decided"),
    notes: [...extra(x), ...(substitute ? [{ tone: "sky" as const, text: "Substitute" }] : [])],
    muted: false,
  };
}

/** For a teacher: whose class it is and who takes it. `asked`: waiting for this teacher's answer. */
export function forTeacher(
  x: OwnClass,
  staffId: number,
  isOver: boolean,
): { notes: WeekNote[]; muted: boolean; mine: boolean; asked: boolean } {
  const covered = isTaken(x.substitutionStatus);
  if (covered && x.effectiveStaffId === staffId) {
    const asked = x.substitutionStatus === "assigned";
    const whose = x.originalStaffName ? `For ${x.originalStaffName}` : "Substitute";
    return { notes: [{ tone: asked && !isOver ? "amber" : "sky", text: whose }], muted: false, mine: true, asked: asked && !isOver };
  }
  if (x.isNotHeld) return { notes: [NOT_HELD], muted: true, mine: false, asked: false };
  if (covered) {
    const agreed = x.substitutionStatus === "accepted";
    const text = `${x.effectiveStaffName ?? "Somebody"} ${agreed ? "takes it" : isOver ? "didn't answer" : "was asked"}`;
    return { notes: [{ tone: agreed ? "grey" : "amber", text }], muted: agreed, mine: !agreed, asked: false };
  }
  if (x.needsCover) {
    return { notes: [{ tone: "amber", text: isOver ? "No substitute" : "Needs a substitute" }], muted: false, mine: true, asked: false };
  }
  return { notes: extra(x), muted: false, mine: true, asked: false };
}
