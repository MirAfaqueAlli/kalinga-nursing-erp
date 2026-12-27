/** What stops the classes of a batch besides the calendar: hospital duty of everybody, and exam papers at that time. Pure. */

import { isExtraClass } from "@/lib/timetable-grid-rules";
import { formatTimeShort, timesOverlap } from "@/lib/timetable-rules";

/** Why there are no classes, as shown beside a holiday's name. */
export const HOSPITAL_DUTY_DAY = "Hospital duty";

export type DutyStudent = {
  enrollmentId: number;
  batchId: number;
  sectionId: number | null;
  /** The days this student counted in the batch: its academic year, from when they joined. */
  from: string | null;
  to: string | null;
};
export type DutyPosting = { enrollmentId: number; from: string; to: string };

/** Whether everybody a class is for is on hospital duty that day (without a section: the whole batch). */
export type DutyDays = (date: string, batchId: number, sectionId: number | null) => boolean;

export const NO_DUTY_DAYS: DutyDays = () => false;

/** No such class that day because of hospital duty. An extra class was put on that very day, so it is held. */
export const offForDuty = (
  duty: DutyDays,
  date: string,
  x: { batchId: number; sectionId: number | null; validFrom: string | null; validTo: string | null },
): boolean => !isExtraClass(x) && duty(date, x.batchId, x.sectionId);

export function dutyDays(students: readonly DutyStudent[], postings: readonly DutyPosting[]): DutyDays {
  if (postings.length === 0) return NO_DUTY_DAYS;
  const own = new Map<number, DutyPosting[]>();
  for (const x of postings) own.set(x.enrollmentId, [...(own.get(x.enrollmentId) ?? []), x]);
  const known = new Map<string, boolean>();
  return (date, batchId, sectionId) => {
    const key = `${date} ${batchId} ${sectionId ?? ""}`;
    let all = known.get(key);
    if (all === undefined) {
      const there = students.filter(
        (x) =>
          x.batchId === batchId &&
          (sectionId === null || x.sectionId === sectionId) &&
          (!x.from || x.from <= date) &&
          (!x.to || date <= x.to),
      );
      all = there.length > 0 && there.every((x) => own.get(x.enrollmentId)?.some((p) => p.from <= date && date <= p.to));
      known.set(key, all);
    }
    return all;
  };
}

/** When a batch writes a paper. */
export type PaperTime = { batchId: number; date: string; startTime: string; endTime: string; title: string };

/** How long a paper without a length is taken to last, in minutes. */
export const PAPER_MINUTES = 180;

/** When a paper is written, or null without a date and start time. */
export function paperTime(p: { date: string | null; startTime: string | null; minutes: number | null }): Pick<PaperTime, "date" | "startTime" | "endTime"> | null {
  if (!p.date || !p.startTime) return null;
  const [h, m] = p.startTime.split(":").map(Number);
  const end = Math.min(h * 60 + m + (p.minutes || PAPER_MINUTES), 23 * 60 + 59);
  return { date: p.date, startTime: p.startTime, endTime: `${String(Math.floor(end / 60)).padStart(2, "0")}:${String(end % 60).padStart(2, "0")}` };
}

export type ClassStops = { duty: DutyDays; papers: readonly PaperTime[] };

type ClassAt = {
  batchId: number;
  sectionId: number | null;
  startTime: string;
  endTime: string;
  validFrom: string | null;
  validTo: string | null;
};

/** The paper the batch writes at the time of a class, or null. */
export const paperDuring = (
  papers: readonly PaperTime[],
  date: string,
  x: Pick<ClassAt, "batchId" | "startTime" | "endTime">,
): PaperTime | null =>
  papers.find((p) => p.batchId === x.batchId && p.date === date && timesOverlap(p.startTime, p.endTime, x.startTime, x.endTime)) ?? null;

/** "Unit Test 1, 09:00–12:00". */
export const paperText = (p: PaperTime): string => `${p.title}, ${formatTimeShort(p.startTime)}–${formatTimeShort(p.endTime)}`;

/** Why a class is not held that day though the calendar has nothing: hospital duty (all day) or a paper at that time. */
export function whyStopped(stops: ClassStops, date: string, x: ClassAt): { title: string; wholeDay: boolean } | null {
  if (offForDuty(stops.duty, date, x)) return { title: HOSPITAL_DUTY_DAY, wholeDay: true };
  const paper = paperDuring(stops.papers, date, x);
  return paper ? { title: paperText(paper), wholeDay: false } : null;
}
