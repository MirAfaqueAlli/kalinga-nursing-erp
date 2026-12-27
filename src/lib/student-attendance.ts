/**
 * What a student's attendance page and the page of one of their subjects show: every class
 * with its mark, the classes nobody took attendance for, and the months.
 */
import { and, eq, inArray } from "drizzle-orm";

import type { ClassRow } from "@/components/attendance/student-classes";
import type { MonthColumn, SubjectBar } from "@/components/attendance/student-charts";
import { db } from "@/db";
import { course, courseOffering, curriculumCourse, staff } from "@/db/schema";
import { formatTimeShort, getIsoDayOfWeek, weekdayLabel } from "@/lib/academics";
import { getAttendanceSummary, type OfferingAttendanceDTO } from "@/lib/attendance";
import { attendanceViewer, listNotTaken, loadStudentPlace, studentPath } from "@/lib/attendance-day";
import { listMarkChanges, listMarkChoices, listStudentClasses, listStudentYears, type StudentClass } from "@/lib/attendance-records";
import { forStudent, monthsOf, neededIn, neededText, toneOf, type Tone } from "@/lib/attendance-records-rules";
import { resolveSessionCategory } from "@/lib/attendance-rules";
import type { SessionUser } from "@/lib/auth";
import { nowIndia } from "@/lib/class-cover";
import { taughtText } from "@/lib/class-topic-rules";
import { loadTopics } from "@/lib/class-topics";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getLowAttendanceSettings, getReportScope } from "@/lib/low-attendance";
import { monthName, shiftMonth } from "@/lib/staff-attendance-rules";
import { getStudentEnrollmentForUser } from "@/lib/student-leave";

export const subjectPath = (enrollmentId: number, offeringId: number) =>
  `${studentPath(enrollmentId)}/subject?offeringId=${offeringId}`;

/** A class that is over and has no attendance yet; it doesn't count in any percentage. */
export type OpenClass = {
  slotId: number;
  offeringId: number;
  date: string;
  startTime: string;
  endTime: string;
  title: string;
  staffId: number | null;
  teacher: string | null;
};

type Place = NonNullable<Awaited<ReturnType<typeof loadStudentPlace>>>;

/** Classes of a student that are over and not marked; none for a finished year. */
export async function listOpenClasses(place: Place): Promise<OpenClass[]> {
  if (place.status !== "active" || place.isThisYear !== 1) return [];
  const open = forStudent(await listNotTaken(nowIndia(), undefined, place.batchId), place);
  if (open.length === 0) return [];
  const staffIds = [...new Set(open.flatMap((x) => x.staffId ?? []))];
  const [titles, teachers] = await Promise.all([
    db
      .select({ offeringId: courseOffering.offeringId, title: course.title })
      .from(courseOffering)
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .where(and(eq(courseOffering.batchId, place.batchId), eq(courseOffering.isActive, 1))),
    staffIds.length > 0 ? db.select({ staffId: staff.staffId, name: staff.name }).from(staff).where(inArray(staff.staffId, staffIds)) : [],
  ]);
  const title = new Map(titles.map((x) => [x.offeringId, x.title]));
  const name = new Map(teachers.map((x) => [x.staffId, x.name]));
  return open.map((x) => ({
    ...x,
    title: title.get(x.offeringId) ?? "Subject",
    teacher: x.staffId !== null ? (name.get(x.staffId) ?? null) : null,
  }));
}

/** Everything of one year of a student, or null when this person may not see it. */
export async function loadStudentAttendance(session: SessionUser, enrollmentId: number) {
  const place = Number.isInteger(enrollmentId) && enrollmentId > 0 ? await loadStudentPlace(enrollmentId) : null;
  const scope = await getReportScope(session);
  if (!place || !scope.sees(place.batchId)) return null;
  return { ...(await loadYear(place, await listOpenClasses(place))), scope };
}

export const MY_ATTENDANCE = "/attendance/my";

/** The signed-in student's own attendance of a year (the latest one unless they chose another); null without a batch. */
export async function loadMyAttendance(userId: number, year: string | undefined) {
  const me = await getStudentEnrollmentForUser(userId);
  if (!me) return null;
  const years = await listStudentYears(me.studentId);
  const enrollmentId = years.find((y) => y.enrollmentId === Number(year))?.enrollmentId ?? me.enrollmentId;
  const place = await loadStudentPlace(enrollmentId);
  // Classes nobody marked yet are the teachers' work, not the student's.
  return place ? { ...(await loadYear(place, [])), enrollmentId, years, isLatest: enrollmentId === me.enrollmentId } : null;
}

async function loadYear(place: Place, open: OpenClass[]) {
  const [summary, classes, { closeMargin }] = await Promise.all([
    getAttendanceSummary(place.enrollmentId),
    listStudentClasses(place.enrollmentId),
    getLowAttendanceSettings(),
  ]);
  const min = { theory: summary.minTheoryPct, practical: summary.minPracticalPct };
  return {
    place,
    summary,
    classes,
    open,
    min,
    /** Null when theory and practical ask for different minimums. */
    oneMin: min.theory === min.practical ? min.theory : null,
    closeMargin,
    lowAfter: summary.lowAfterClasses,
    who: [place.rollNo ?? place.admissionNo, place.batchName].join(" · "),
    /** A finished year can't be made up any more. */
    isRunning: place.status === "active",
  };
}

type Limits = {
  min: { theory: number; practical: number };
  oneMin: number | null;
  closeMargin: number;
  /** With fewer classes of a kind nothing is said about being low. */
  lowAfter: number;
};

/** A bar for each subject with a class; two when it has theory and practical. */
export function subjectBars(href: (offeringId: number) => string, subjects: readonly OfferingAttendanceDTO[], p: Limits & { isRunning: boolean }): SubjectBar[] {
  return subjects.flatMap((x) => {
    const parts = (["theory", "practical"] as const).filter((part) => x[part].percentage !== null);
    const needed = p.isRunning ? neededIn(x, p.min) : [];
    return parts.map((part, i) => {
      const early = x[part].classesHeld < p.lowAfter;
      const need = early ? undefined : needed.find((n) => n.part === null || n.part === part);
      return {
        key: `${x.offeringId}-${part}`,
        name: x.courseTitle,
        part: parts.length > 1 ? part : null,
        second: i > 0,
        percentage: x[part].percentage!,
        min: p.min[part],
        attended: x[part].classesAttended,
        held: x[part].classesHeld,
        early,
        need: early ? `Too few classes to judge (from ${p.lowAfter})` : need ? neededText(need) : null,
        href: href(x.offeringId),
      };
    });
  });
}

/** In one line: "Below 80% in 2 subjects", "Close to 80% in 1 subject", or that all is well; of one subject, in which part. */
export function standingText(subjects: readonly OfferingAttendanceDTO[], p: Limits): { tone: Tone | "early"; text: string } {
  const partsOf = (x: OfferingAttendanceDTO) =>
    (["theory", "practical"] as const).filter((part) => x[part].percentage !== null && x[part].classesHeld >= p.lowAfter);
  const held = subjects.filter((x) => partsOf(x).length > 0);
  if (held.length === 0) return { tone: "early", text: "Too few classes to judge yet" };
  const tones = held.map((x) => {
    const own = partsOf(x).map((part) => toneOf(x[part].percentage!, p.min[part], p.closeMargin));
    return own.includes("low") ? "low" : own.includes("close") ? "close" : "ok";
  });
  const least = p.oneMin === null ? "the minimum" : `${p.oneMin}%`;
  const tone: Tone = tones.includes("low") ? "low" : tones.includes("close") ? "close" : "ok";
  const n = tones.filter((x) => x === tone).length;
  const [one] = subjects;
  const parts =
    subjects.length === 1 && one.theory.percentage !== null && one.practical.percentage !== null
      ? partsOf(one).filter((part) => toneOf(one[part].percentage!, p.min[part], p.closeMargin) === tone)
      : [];
  const where = parts.length === 1 ? ` in ${parts[0]}` : subjects.length === 1 ? "" : tone === "ok" && n === subjects.filter((x) => x.classesHeld > 0).length ? " in every subject" : ` in ${n} ${n === 1 ? "subject" : "subjects"}`;
  return { tone, text: `${{ low: "Below", close: "Close to", ok: "Above" }[tone]} ${least}${where}` };
}

/** From the first month with a class to the last, also those without one. */
export function monthColumns(classes: readonly StudentClass[], countLeaveAsPresent: boolean, href: (month: string) => string): MonthColumn[] {
  const months = monthsOf(classes, countLeaveAsPresent);
  const out: MonthColumn[] = [];
  for (let m = months[0]?.month; m && m <= months[months.length - 1].month; m = shiftMonth(m, 1)) {
    const own = months.find((x) => x.month === m);
    out.push({
      month: m,
      short: monthName(m).slice(0, 3),
      name: monthName(m),
      percentage: own?.percentage ?? null,
      attended: own?.attended ?? 0,
      held: own?.held ?? 0,
      href: href(m),
    });
  }
  return out;
}

// ---- The list of classes -------------------------------------------------------------

export const ALL_MONTHS = "all";
export type ClassShow = "" | "missed" | "not_taken";

/** The chosen part of the classes; `month` falls back to the latest with a class, or to all. */
export function chooseClasses(
  p: { classes: readonly StudentClass[]; open: readonly OpenClass[] },
  sp: { month?: string; show?: string },
  fallback: "latest" | "all",
) {
  const months = [...new Set([...p.classes, ...p.open].map((x) => x.date.slice(0, 7)))].sort().reverse();
  const month = months.includes(sp.month ?? "") ? sp.month! : sp.month === ALL_MONTHS || fallback === "all" ? ALL_MONTHS : (months[0] ?? ALL_MONTHS);
  const show: ClassShow = sp.show === "missed" || sp.show === "not_taken" ? sp.show : "";
  const inMonth = (x: { date: string }) => month === ALL_MONTHS || x.date.startsWith(month);
  return {
    months,
    month,
    show,
    classes:
      show === "not_taken" ? [] : p.classes.filter((x) => inMonth(x) && (show !== "missed" || x.mark === "absent" || x.mark === "leave")),
    open: show === "missed" ? [] : p.open.filter(inMonth),
  };
}

const dayText = (date: string) => `${weekdayLabel(getIsoDayOfWeek(date)).slice(0, 3)}, ${formatIndiaDate(date)}`;
const timeText = (from: string | null, to: string | null) => (from ? `${formatTimeShort(from)}–${formatTimeShort(to)}` : null);

const savedRow = (x: StudentClass): ClassRow => ({
  key: `r${x.recordId}`,
  recordId: x.recordId,
  day: dayText(x.date),
  time: timeText(x.startTime, x.endTime),
  title: x.title,
  teacher: x.teacher,
  kind: resolveSessionCategory(x.sessionTypeCode, x.sessionTypeExtra) === "practical" ? "Practical" : null,
  code: x.code,
  label: x.label,
  mark: x.mark,
  // Why someone is on leave stays with the office.
  remark: x.mark === "leave" ? null : x.remark,
  changes: [],
  choices: [],
  takeHref: null,
});

/** The rows of the list, latest first, with what this person may do in each. */
export async function classRows(
  session: SessionUser,
  enrollmentId: number,
  classes: readonly StudentClass[],
  open: readonly OpenClass[],
): Promise<ClassRow[]> {
  const [changes, choices, viewer] = await Promise.all([
    listMarkChanges(enrollmentId, classes.map((x) => x.sessionId)),
    listMarkChoices(session, enrollmentId, classes),
    open.length > 0 ? attendanceViewer(session) : null,
  ]);
  const saved = classes.map((x) => ({
    at: `${x.date} ${x.startTime ?? ""}`,
    row: {
      ...savedRow(x),
      changes: (changes.get(x.sessionId) ?? []).map(
        (y) => `Was ${y.wasLabel}. Changed by ${y.by}, ${formatIndiaDate(y.date)}${y.reason ? `: ${y.reason}` : ""}`,
      ),
      choices: choices.get(x.sessionId) ?? [],
    } satisfies ClassRow,
  }));
  const waiting = open.map((x) => ({
    at: `${x.date} ${x.startTime}`,
    row: {
      key: `s${x.slotId}-${x.date}`,
      recordId: 0,
      day: dayText(x.date),
      time: timeText(x.startTime, x.endTime),
      title: x.title,
      teacher: x.teacher,
      kind: null,
      code: "",
      label: "Not taken yet",
      mark: null,
      remark: null,
      changes: [],
      choices: [],
      takeHref: viewer?.mayMark({ offeringId: x.offeringId, staffIds: [x.staffId] }) ? `/attendance/take?slotId=${x.slotId}&date=${x.date}` : null,
    } satisfies ClassRow,
  }));
  return [...saved, ...waiting].sort((a, b) => b.at.localeCompare(a.at)).map((x) => x.row);
}

/** The student's own classes: what was taught in each, without who changed a mark or why. */
export async function myClassRows(classes: readonly StudentClass[]): Promise<ClassRow[]> {
  const topics = await loadTopics(classes.map((x) => x.sessionId));
  return classes.map((x) => {
    const taught = topics?.get(x.sessionId);
    return { ...savedRow(x), topic: taught ? taughtText(taught) || null : null };
  });
}

/** A student's classes of one day, in all subjects or one; null when this person may not see them. */
export async function loadStudentDay(
  session: SessionUser,
  p: { enrollmentId: number; date: string; offeringId: number | null },
): Promise<ClassRow[] | null> {
  const [place, scope] = await Promise.all([loadStudentPlace(p.enrollmentId), getReportScope(session)]);
  if (!place || !scope.sees(place.batchId)) return null;
  const asked = (x: { date: string; offeringId: number }) => x.date === p.date && (p.offeringId === null || x.offeringId === p.offeringId);
  const [classes, open] = await Promise.all([listStudentClasses(p.enrollmentId), listOpenClasses(place)]);
  // Earliest first, as the day went.
  return (await classRows(session, p.enrollmentId, classes.filter(asked), open.filter(asked))).reverse();
}
