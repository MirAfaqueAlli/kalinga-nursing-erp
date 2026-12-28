/**
 * The steps that get an academic year ready: what each one still misses, and what to say before
 * the year is made current. A step is done by the facts, never by a tick somebody sets; only what
 * the college doesn't need can be put aside. Pure (no database), so it can be unit tested.
 */
import { formatDdMmYyyy, type YearSpan } from "./academic-year-rules";
import { ordinalYear } from "./batch-rules";

export type StepId = "fees" | "leave" | "holidays" | "batch" | "promotions" | "teachers" | "timetable" | "current";

/** Steps the college may do without. Fees and students left behind always need somebody. */
export const CAN_SKIP: readonly StepId[] = ["leave", "holidays", "batch", "teachers", "timetable"];
export const canSkip = (id: string): id is StepId => (CAN_SKIP as readonly string[]).includes(id);

type Place = { programmeId: number; yearNo: number };

export type StepFacts = {
  /** Courses in use. */
  courses: ReadonlyArray<{ programmeId: number; name: string }>;
  /** Every batch studying in the year. */
  batches: ReadonlyArray<
    Place & {
      batchId: number;
      course: string;
      subjects: number;
      /** Subjects with a part nobody teaches. */
      teachersMissing: number;
      noTimetable: boolean;
      /** Subjects that need classes and have none. */
      withoutClasses: number;
      /** Classes of the week without a teacher. */
      withoutTeacher: number;
    }
  >;
  /** Years of study with students in the year, also of those who repeat one without their batch. */
  studying: ReadonlyArray<Place & { course: string }>;
  /** Courses with a batch that starts in the year. */
  newBatches: readonly number[];
  fees: readonly Place[];
  staffRules: number;
  /** Designations of working staff without a leave rule. */
  staffWithoutRules: readonly string[];
  studentRules: readonly Place[];
  holidays: number;
  /** The year the students come from; null for the first one. */
  previous: { ayId: number; label: string; leaveRules: number } | null;
  /** Batches with students still in the year before. */
  toPromote: ReadonlyArray<{ batchId: number; name: string; students: number }>;
  /** Steps put aside as not needed. */
  notNeeded: readonly string[];
};

export type YearStep = {
  id: StepId;
  title: string;
  status: "todo" | "done" | "not_needed";
  /** What is missing, one short line each. Empty when done. */
  missing: string[];
  href: string;
  linkLabel: string;
};

const count = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const placeName = (x: { course: string; yearNo: number }) => `${x.course}, ${ordinalYear(x.yearNo)}`;
const at = (list: readonly Place[], x: Place) => list.some((y) => y.programmeId === x.programmeId && y.yearNo === x.yearNo);

/** Years of study that have students in the year, in order and once each. */
function placesOf(f: StepFacts): Array<Place & { course: string }> {
  const out = new Map<string, Place & { course: string }>();
  for (const { programmeId, yearNo, course } of [...f.batches, ...f.studying]) out.set(`${programmeId}:${yearNo}`, { programmeId, yearNo, course });
  return [...out.values()].sort((a, b) => a.course.localeCompare(b.course) || a.yearNo - b.yearNo);
}

export function yearSteps(year: YearSpan, f: StepFacts): YearStep[] {
  const id = year.ayId;
  const places = placesOf(f);
  const starts = year.startDate?.slice(0, 4) ?? "this year";
  const noNewBatch = f.courses.filter((c) => !f.newBatches.includes(c.programmeId));

  // The first year of a course is needed for admissions too, unless nobody is admitted to it.
  const admits = f.notNeeded.includes("batch") ? [] : noNewBatch.map((c) => ({ programmeId: c.programmeId, yearNo: 1, course: c.name }));
  const feePlaces = placesOf({ ...f, studying: [...f.studying, ...admits] });

  const staffMissing = f.staffRules === 0 ? ["No rules for staff"] : f.staffWithoutRules.length > 0 ? [`No rules for ${f.staffWithoutRules.join(", ")}`] : [];
  const studentMissing =
    f.studentRules.length === 0 ? ["No rules for students"] : places.filter((x) => !at(f.studentRules, x)).map((x) => `No rules for students of ${placeName(x)}`);

  const noTeacher = f.batches.filter((b) => b.subjects === 0 || b.teachersMissing > 0);
  const noClasses = f.batches.filter((b) => b.subjects > 0 && (b.noTimetable || b.withoutClasses > 0 || b.withoutTeacher > 0));
  const nobody = f.batches.length === 0 ? ["No batch studies in this year yet"] : [];
  const batchParam = (b: { batchId: number } | undefined) => (b ? `&batchId=${b.batchId}` : "");

  const steps: Array<Omit<YearStep, "status"> | null> = [
    {
      id: "fees",
      title: "Fees",
      missing: feePlaces.filter((x) => !at(f.fees, x)).map((x) => `${placeName(x)}: not set`),
      href: `/fees/setup?year=${id}`,
      linkLabel: "Fee Setup",
    },
    {
      id: "leave",
      title: "Leave rules",
      missing: [...staffMissing, ...studentMissing],
      href: `${staffMissing.length > 0 ? "/staff" : "/students"}/leave-rules?ayId=${id}`,
      linkLabel: "Leave rules",
    },
    {
      id: "holidays",
      title: "Holidays",
      missing: f.holidays === 0 ? ["None entered yet"] : [],
      href: `/academics/calendar?view=year&ayId=${id}`,
      linkLabel: "Academic Calendar",
    },
    {
      id: "batch",
      title: "Batch for new admissions",
      missing: noNewBatch.map((c) => `${c.name}: no batch starts in ${starts}`),
      href: "/admissions/batches",
      linkLabel: "Batches",
    },
    f.previous
      ? {
          id: "promotions",
          title: "Move students up",
          missing: f.toPromote.map((b) => `${b.name}: ${count(b.students, "student")} still in ${f.previous!.label}`),
          href: `/students/promotions${f.toPromote[0] ? `?batchId=${f.toPromote[0].batchId}&fromAyId=${f.previous.ayId}` : ""}`,
          linkLabel: "Promotions",
        }
      : null,
    {
      id: "teachers",
      title: "Subjects and teachers",
      missing: [
        ...nobody,
        ...noTeacher.map((b) =>
          b.subjects === 0 ? `${placeName(b)}: no subjects in the Curriculum` : `${placeName(b)}: ${count(b.teachersMissing, "subject")} without a teacher`,
        ),
      ],
      href: `/academics/offerings?ayId=${id}${batchParam(noTeacher[0])}`,
      linkLabel: "Subjects & Teachers",
    },
    {
      id: "timetable",
      title: "Timetable",
      missing: [
        ...nobody,
        // Without subjects there is nothing to plan yet.
        ...f.batches.filter((b) => b.subjects === 0).map((b) => `${placeName(b)}: not made yet`),
        ...noClasses.map((b) => {
          const what = b.noTimetable
            ? ["not made yet"]
            : [
                b.withoutClasses > 0 ? `${count(b.withoutClasses, "subject has", "subjects have")} no classes` : "",
                b.withoutTeacher > 0 ? `${count(b.withoutTeacher, "class", "classes")} without a teacher` : "",
              ].filter(Boolean);
          return `${placeName(b)}: ${what.join(", ")}`;
        }),
      ],
      href: `/academics/timetable?view=batch&ayId=${id}${batchParam(noClasses[0])}`,
      linkLabel: "Timetable",
    },
    {
      id: "current",
      title: "Make it the current year",
      missing: year.isCurrent ? [] : [`When it starts, on ${formatDdMmYyyy(year.startDate)}`],
      href: "",
      linkLabel: "",
    },
  ];
  return steps
    .filter((x) => x !== null)
    .map((x) => ({ ...x, status: x.missing.length === 0 ? "done" : canSkip(x.id) && f.notNeeded.includes(x.id) ? "not_needed" : "todo" }));
}

export const stepsDone = (steps: readonly YearStep[]) => steps.filter((x) => x.status !== "todo").length;

/** Last year's leave rules can be copied while one kind has none at all. */
export const canCopyLeave = (f: StepFacts) => (f.previous?.leaveRules ?? 0) > 0 && (f.staffRules === 0 || f.studentRules.length === 0);

/** Said before `target` is made current. Nothing here blocks the switch; it is the admin's call. */
export function switchWarnings(p: { target: YearSpan; current: YearSpan | null; today: string; steps: readonly YearStep[] }): string[] {
  const { target, current, today } = p;
  const out: string[] = [];
  if (current?.startDate && target.startDate && target.startDate < current.startDate) {
    out.push(`${target.label} is earlier than ${current.label}. Switching back is usually only done to correct a mistake.`);
  }
  if (target.startDate && today < target.startDate) out.push(`${target.label} starts only on ${formatDdMmYyyy(target.startDate)}.`);
  else if (target.endDate && today > target.endDate) out.push(`${target.label} ended on ${formatDdMmYyyy(target.endDate)}.`);
  for (const x of p.steps) if (x.status === "todo" && x.id !== "current") out.push(`${x.title}: ${firstLines(x.missing, 3).join("; ")}`);
  return out;
}

/** The first lines of a long list, and how many more there are. */
export function firstLines(lines: readonly string[], max: number): string[] {
  return lines.length <= max + 1 ? [...lines] : [...lines.slice(0, max), `and ${lines.length - max} more`];
}
