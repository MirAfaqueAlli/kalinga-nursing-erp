/** The college's cumulative record of GNM students, ready to print. Rules: `docbook-form-rules.ts`. */
import { and, asc, eq, inArray } from "drizzle-orm";

import { db } from "@/db";
import { academicYear, assessmentComponent, batch, curriculumCourse, enrollment, examBoard, examRoll, examType, programme } from "@/db/schema";
import { getProgrammeWeeks, type ProgrammeWeeks } from "@/lib/curriculum-weeks";
import { orNone } from "@/lib/days-off";
import {
  attemptsOf,
  boardExamsOf,
  homeAddress,
  hourBlock,
  isSchoolSubject,
  lastYearBlocks,
  leaveRow,
  markTable,
  num,
  repeatText,
  wholeCourse,
  yearSummary,
  type HourBlock,
  type LeaveRow,
  type MarkTable,
  type YearSummary,
} from "@/lib/docbook-form-rules";
import { getYearResultsForStudent } from "@/lib/exams";
import type { SubjectHours } from "@/lib/hours-sheet-rules";
import { wholeCourseHours } from "@/lib/hours-sheet";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { docbookYears, getDocbookDetails } from "@/lib/student-record";
import { isGnm } from "@/lib/student-record-rules";
import { getStudentLeaveLedgersByYear } from "@/lib/student-leave";
import { getStudent } from "@/lib/students";

export type DocbookForm = {
  studentId: number;
  programme: string;
  photoUrl: string | null;
  name: string;
  father: string;
  postOffice: string;
  district: string;
  phone: string;
  dob: string;
  religion: string;
  category: string;
  admittedOn: string;
  education: Array<{ qualification: string; institution: string; year: string; percent: string }>;
  leave: LeaveRow[];
  /** By year; the last one in Paper-I, Paper-II and the clinical area. */
  hours: Array<{ yearNo: number; label: string; blocks: HourBlock[] }>;
  marks: Array<{ label: string; table: MarkTable }>;
  /** The school's own examination of the last year. */
  school: { label: string; table: MarkTable };
  summary: Array<YearSummary & { label: string; rollNo: string; published: string }>;
  board: Array<{ label: string; part: string; attempted: boolean; repeat: string; rank: string }>;
  whole: YearSummary;
  monetaryHelp: string;
  activities: string;
  awards: string;
  completedOn: string;
  registeredOn: string;
  registrationNo: string;
};

const day = (iso: string | null | undefined) => (iso ? formatIndiaDate(iso) : "");

type Course = { programmeId: number; name: string; years: number };

/** The course each student is in now. */
async function coursesOf(studentIds: readonly number[]) {
  const rows = await db
    .select({
      studentId: enrollment.studentId,
      yearNo: enrollment.yearNo,
      endDate: academicYear.endDate,
      programmeId: programme.programmeId,
      name: programme.name,
      years: programme.durationYears,
    })
    .from(enrollment)
    .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
    .where(inArray(enrollment.studentId, [...studentIds]))
    .orderBy(asc(enrollment.yearNo), asc(enrollment.enrollmentId));
  const of = new Map<number, { course: Course; years: Array<{ yearNo: number; endDate: string | null }> }>();
  for (const { studentId, yearNo, endDate, ...course } of rows) {
    of.set(studentId, { course, years: [...(of.get(studentId)?.years ?? []), { yearNo, endDate }] });
  }
  return of;
}

/** Whether a student's docbook is printed on the college's GNM form. */
export async function usesGnmForm(studentId: number): Promise<boolean> {
  const own = (await coursesOf([studentId])).get(studentId);
  return own !== undefined && isGnm(own.course.name);
}

/** The subjects that only the school examines (Paper-II of the last year). */
async function schoolSubjects(programmeId: number): Promise<Set<number>> {
  const rows = await db
    .select({ ccId: curriculumCourse.ccId, label: examType.name })
    .from(assessmentComponent)
    .innerJoin(curriculumCourse, eq(assessmentComponent.ccId, curriculumCourse.ccId))
    .innerJoin(examType, eq(assessmentComponent.examTypeId, examType.examTypeId))
    .where(and(eq(curriculumCourse.programmeId, programmeId), eq(assessmentComponent.isActive, 1)));
  const byCourse = new Map<number, Array<{ label: string }>>();
  for (const r of rows) byCourse.set(r.ccId, [...(byCourse.get(r.ccId) ?? []), { label: r.label }]);
  return new Set([...byCourse].filter(([, components]) => isSchoolSubject({ components })).map(([ccId]) => ccId));
}

type Shared = { weeks: ProgrammeWeeks; school: Set<number>; subjects: SubjectHours[]; course: Course; studied: Array<{ yearNo: number; endDate: string | null }>; today: string };

async function loadForm(studentId: number, s: Shared): Promise<DocbookForm | null> {
  const [student, details, ledgers, results] = await Promise.all([
    getStudent(studentId),
    getDocbookDetails(studentId),
    getStudentLeaveLedgersByYear(studentId),
    getYearResultsForStudent(studentId, { wholeCourse: true }),
  ]);
  if (!student) return null;
  const years = docbookYears(details);
  const lastYear = s.course.years;
  const resultOf = (yearNo: number) => results.find((r) => r.yearNo === yearNo);
  const coursesOfYear = (yearNo: number) => resultOf(yearNo)?.result.courses ?? [];
  const last = coursesOfYear(lastYear);
  const [council, own] = [last.filter((c) => !isSchoolSubject(c)), last.filter(isSchoolSubject)];

  const counting = years.map((y) => boardExamsOf(coursesOfYear(y.yearNo)));
  const examIds = [...new Set(counting.flat())];
  const [dates, rolls] = examIds.length
    ? await Promise.all([
        orNone(db.select({ examId: examBoard.examId, on: examBoard.resultDate }).from(examBoard).where(inArray(examBoard.examId, examIds))),
        orNone(
          db
            .select({ examId: examRoll.examId, rollNo: examRoll.rollNo })
            .from(examRoll)
            .innerJoin(enrollment, eq(examRoll.enrollmentId, enrollment.enrollmentId))
            .where(and(inArray(examRoll.examId, examIds), eq(enrollment.studentId, studentId))),
        ),
      ])
    : [[], []];

  const tablesOf = (yearNo: number): MarkTable[] => (yearNo === lastYear ? [markTable(council), markTable(own)] : [markTable(coursesOfYear(yearNo))]);
  const allTables = years.map((y) => tablesOf(y.yearNo));
  const isOver = (yearNo: number) => {
    const mine = s.studied.filter((x) => x.yearNo === yearNo);
    if (mine.length === 0) return false;
    return s.studied.some((x) => x.yearNo > yearNo) || details.completedOn !== null || mine.every((x) => x.endDate !== null && x.endDate < s.today);
  };

  return {
    studentId,
    programme: s.course.name,
    photoUrl: student.photoUrl,
    name: student.name,
    father: student.fatherName ?? "",
    ...homeAddress(student.addresses),
    phone: student.phone ?? "",
    dob: day(student.dob),
    religion: student.religionLabel ?? "",
    category: student.category ?? "",
    admittedOn: day(student.admissionDate),
    education: student.previousEducation
      .filter((e) => e.isActive)
      .sort((a, b) => (a.yearOfPassing ?? 9999) - (b.yearOfPassing ?? 9999))
      .map((e) => ({
        qualification: e.levelLabel ?? "",
        institution: e.schoolName,
        year: e.yearOfPassing ? String(e.yearOfPassing) : "",
        percent: e.percentage !== null ? `${num(e.percentage)}%` : e.marksObtained !== null && e.marksTotal ? `${num((e.marksObtained / e.marksTotal) * 100)}%` : "",
      })),
    leave: years.map((y) =>
      leaveRow({
        label: y.label,
        // Of a year studied twice the last time counts.
        types: ledgers.filter((l) => l.yearNo === y.yearNo).at(-1)?.types ?? [],
        over: isOver(y.yearNo),
        studyLeave: y.studyLeave,
        remark: y.remark,
      }),
    ),
    hours: years.map((y) => {
      const subjects = s.subjects.filter((x) => x.yearNo === y.yearNo);
      const weeks = { theory: s.weeks.theory[y.yearNo] ?? null, practical: s.weeks.practical };
      return {
        yearNo: y.yearNo,
        label: y.label,
        blocks: y.yearNo === lastYear ? lastYearBlocks(subjects, s.school, y.label.toUpperCase(), weeks) : [hourBlock(y.yearNo === 1 ? null : y.label.toUpperCase(), subjects, weeks)],
      };
    }),
    marks: years.map((y, i) => ({ label: y.label, table: allTables[i][0] })),
    school: { label: years.at(-1)?.label ?? "", table: markTable(own) },
    summary: years.map((y, i) => {
      // The newest examination that counts and has the entry.
      const rollNo = counting[i].map((id) => rolls.find((r) => r.examId === id)?.rollNo).find(Boolean) ?? "";
      const published = counting[i].map((id) => dates.find((d) => d.examId === id)?.on).find(Boolean);
      return { ...yearSummary(allTables[i]), label: y.label, rollNo, published: day(published) };
    }),
    board: years.flatMap((y) =>
      y.parts.map((p) => {
        const a = attemptsOf(y.yearNo === lastYear ? (p.part === 1 ? council : own) : coursesOfYear(y.yearNo), resultOf(y.yearNo)?.marks ?? []);
        return { label: y.label, part: p.label, attempted: a.attempted, repeat: repeatText(a), rank: p.rank };
      }),
    ),
    whole: wholeCourse(years.map((y, i) => ({ tables: allTables[i], status: resultOf(y.yearNo)?.result.status ?? "incomplete" }))),
    monetaryHelp: details.monetaryHelp,
    activities: details.activities,
    awards: details.awards,
    completedOn: day(details.completedOn),
    registeredOn: day(details.registeredOn),
    registrationNo: student.councilEnrollmentNo ?? "",
  };
}

/** How many students are read at the same time. */
const AT_ONCE = 5;

/** The forms of these students, in the same order. Students of another course are left out. */
export async function loadDocbookForms(studentIds: readonly number[]): Promise<DocbookForm[]> {
  if (studentIds.length === 0) return [];
  const [courses, hours] = await Promise.all([coursesOf(studentIds), wholeCourseHours(studentIds)]);
  const ids = studentIds.filter((id) => isGnm(courses.get(id)?.course.name ?? ""));
  const programmes = new Map<number, Pick<Shared, "weeks" | "school">>();
  for (const id of new Set(ids.map((x) => courses.get(x)!.course.programmeId))) {
    const [weeks, school] = await Promise.all([getProgrammeWeeks(id), schoolSubjects(id)]);
    programmes.set(id, { weeks, school });
  }
  const today = todayKolkataIso();
  const forms: Array<DocbookForm | null> = [];
  for (let i = 0; i < ids.length; i += AT_ONCE) {
    forms.push(
      ...(await Promise.all(
        ids.slice(i, i + AT_ONCE).map((id) => {
          const { course, years } = courses.get(id)!;
          return loadForm(id, { ...programmes.get(course.programmeId)!, subjects: hours.get(id) ?? [], course, studied: years, today });
        }),
      )),
    );
  }
  return forms.filter((f): f is DocbookForm => f !== null);
}
