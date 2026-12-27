/** Bell messages about an exam: to its students, the subject teachers, the invigilators and the exam office. */
import { and, eq, inArray, or } from "drizzle-orm";

import { db } from "@/db";
import {
  course,
  courseOffering,
  curriculumCourse,
  enrollment,
  exam,
  examSchedule,
  hallTicket,
  invigilationDuty,
  offeringFaculty,
  permission,
  role,
  rolePermission,
  staff,
  student,
  userRole,
} from "@/db/schema";
import { whoCan } from "@/lib/academic-calendar";
import { marksLate, resultLine } from "@/lib/exam-marks-rules";
import { paperLabel, placed } from "@/lib/exam-schedule";
import { clockSpan, scheduleChanges, shortList, type PlacedPaper } from "@/lib/exam-schedule-rules";
import { getExamHeader, getExamPapers, getExamResults, listReevaluations, listSupplementaryCandidates, type ExamHeader, type ExamPaper } from "@/lib/exams";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { sendUpdate, sendUpdateOnce } from "@/lib/user-updates";
import { listWatchers } from "@/lib/receipts";
import { listUsersWho } from "@/lib/student-changes";

const datesOf = (e: Pick<ExamHeader, "startDate" | "endDate">) =>
  e.startDate === e.endDate ? formatIndiaDate(e.startDate) : `${formatIndiaDate(e.startDate)} to ${formatIndiaDate(e.endDate)}`;

/** Logins of who sits it: the class, or for a supplementary exam those who have a paper to write again. */
async function studentUsers(e: ExamHeader): Promise<number[]> {
  const again = e.kind === "supplementary" ? [...new Set((await listSupplementaryCandidates(e.examId)).map((x) => x.enrollmentId))] : null;
  if (again?.length === 0) return [];
  const rows = await db
    .selectDistinct({ userId: student.userId })
    .from(enrollment)
    .innerJoin(student, eq(enrollment.studentId, student.studentId))
    .where(
      again
        ? inArray(enrollment.enrollmentId, again)
        : and(
            eq(enrollment.batchId, e.batchId),
            eq(enrollment.ayId, e.ayId),
            eq(enrollment.status, "active"),
            e.yearNo === null ? undefined : eq(enrollment.yearNo, e.yearNo),
          ),
    );
  return rows.flatMap((x) => (x.userId ? [x.userId] : []));
}

/** Logins of the teachers of each paper, and of its invigilators. */
async function staffOf(papers: readonly { scheduleId: number; offeringId: number }[]) {
  if (papers.length === 0) return { teachers: new Map<number, number[]>(), invigilators: new Map<number, number[]>() };
  const offeringIds = [...new Set(papers.map((p) => p.offeringId))];
  const [taught, coordinated, duties] = await Promise.all([
    db
      .select({ id: offeringFaculty.offeringId, userId: staff.userId })
      .from(offeringFaculty)
      .innerJoin(staff, eq(offeringFaculty.staffId, staff.staffId))
      .where(and(inArray(offeringFaculty.offeringId, offeringIds), eq(offeringFaculty.isActive, 1), eq(staff.status, "active"))),
    db
      .select({ id: courseOffering.offeringId, userId: staff.userId })
      .from(courseOffering)
      .innerJoin(staff, eq(courseOffering.coordinatorStaffId, staff.staffId))
      .where(and(inArray(courseOffering.offeringId, offeringIds), eq(staff.status, "active"))),
    db
      .select({ id: invigilationDuty.scheduleId, userId: staff.userId })
      .from(invigilationDuty)
      .innerJoin(staff, eq(invigilationDuty.staffId, staff.staffId))
      .where(and(inArray(invigilationDuty.scheduleId, papers.map((p) => p.scheduleId)), eq(invigilationDuty.isActive, 1), eq(staff.status, "active"))),
  ]);
  const group = (rows: ReadonlyArray<{ id: number; userId: number | null }>) => {
    const out = new Map<number, number[]>();
    for (const x of rows) if (x.userId && !out.get(x.id)?.includes(x.userId)) out.set(x.id, [...(out.get(x.id) ?? []), x.userId]);
    return out;
  };
  return { teachers: group([...taught, ...coordinated]), invigilators: group(duties) };
}

/** One bell message for each person with their own papers. Those who may not open the exam get it without a link. */
async function tellStaff(linesOf: ReadonlyMap<number, readonly string[]>, m: { kind: string; title: string; link: string; needs: string | null }) {
  const users = [...linesOf.keys()];
  const open = m.needs ? await whoCan(users, m.needs) : new Set(users);
  const groups = new Map<string, number[]>();
  for (const [userId, lines] of linesOf) {
    const key = JSON.stringify([shortList(lines), open.has(userId)]);
    groups.set(key, [...(groups.get(key) ?? []), userId]);
  }
  for (const [key, ids] of groups) {
    const [body, linked] = JSON.parse(key) as [string, boolean];
    await sendUpdate(ids, { kind: m.kind, title: m.title, body, link: linked ? m.link : null });
  }
}

const people = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

const collect = (papers: readonly ExamPaper[], users: (p: ExamPaper) => readonly number[], line: (p: ExamPaper) => string, except: number) => {
  const out = new Map<number, string[]>();
  for (const p of papers) for (const id of users(p)) if (id !== except) out.set(id, [...(out.get(id) ?? []), line(p)]);
  return out;
};

/** After publishing: students, and the teachers of the papers with their own papers. Says how many were told. */
export async function tellPublished(examId: number, userId: number): Promise<string> {
  const [e, papers] = await Promise.all([getExamHeader(examId), getExamPapers(examId)]);
  if (!e) return "";
  const [students, { teachers, invigilators }] = await Promise.all([studentUsers(e), staffOf(papers)]);
  await sendUpdate(
    students.filter((id) => id !== userId),
    {
      kind: "exam.schedule",
      title: `Exam schedule: ${e.name}`,
      body:
        e.kind === "supplementary"
          ? `${datesOf(e)}. Register for the papers you have to write again.`
          : `${datesOf(e)}, ${people(papers.length, "paper")}${e.noClasses ? ". No classes during the exam" : ""}.`,
      link: "/exams/my",
    },
  );
  const line = (p: ExamPaper) => `${paperLabel(p, papers)}, ${formatIndiaDate(p.examDate)}, ${clockSpan(p.startTime, p.durationMin)}`;
  const own = collect(papers, (p) => teachers.get(p.offeringId) ?? [], line, userId);
  await tellStaff(own, { kind: "exam.schedule", title: `Exam schedule: ${e.name}, ${e.batchName}`, link: `/exams/${examId}`, needs: "exams.exam.view" });
  // A cancelled exam that is published again still has its invigilators.
  const duty = collect(papers, (p) => invigilators.get(p.scheduleId) ?? [], line, userId);
  await tellStaff(duty, { kind: "exam.duty", title: `Exam duty: ${e.name}`, link: "/exams/duties", needs: null });
  const told = [people(students.length, "student"), ...(own.size ? [people(own.size, "teacher")] : []), ...(duty.size ? [people(duty.size, "invigilator")] : [])];
  return ` Told: ${told.join(", ")}.`;
}

/** After a published schedule was changed: who has to know, with what changed. Nothing when no date, time or paper changed. */
export async function tellChanged(examId: number, before: readonly PlacedPaper[], userId: number): Promise<string> {
  const [e, papers] = await Promise.all([getExamHeader(examId), getExamPapers(examId, { includeInactive: true })]);
  if (!e || e.status === "draft") return "";
  const changes = scheduleChanges(before, placed(papers.filter((p) => p.isActive)));
  if (changes.length === 0) return "";
  const lineOf = new Map(changes.map((x) => [x.key, x.text]));
  const moved = papers.filter((p) => lineOf.has(String(p.scheduleId)));
  const [students, { teachers, invigilators }] = await Promise.all([studentUsers(e), staffOf(moved)]);
  const title = `Exam schedule changed: ${e.name}`;
  await sendUpdate(
    students.filter((id) => id !== userId),
    { kind: "exam.changed", title, body: shortList(changes.map((x) => x.text)), link: "/exams/my" },
  );
  const line = (p: ExamPaper) => lineOf.get(String(p.scheduleId))!;
  const own = collect(moved, (p) => teachers.get(p.offeringId) ?? [], line, userId);
  await tellStaff(own, { kind: "exam.changed", title: `${title}, ${e.batchName}`, link: `/exams/${examId}`, needs: "exams.exam.view" });
  const duty = collect(moved, (p) => invigilators.get(p.scheduleId) ?? [], line, userId);
  await tellStaff(duty, { kind: "exam.duty", title: `Your exam duty changed: ${e.name}`, link: "/exams/duties", needs: null });
  const told = [people(students.length, "student"), ...(own.size ? [people(own.size, "teacher")] : []), ...(duty.size ? [people(duty.size, "invigilator")] : [])];
  return ` Told about the change: ${told.join(", ")}.`;
}

/** After an exam everybody knew about was cancelled. */
export async function tellCancelled(examId: number, userId: number): Promise<string> {
  const [e, papers] = await Promise.all([getExamHeader(examId), getExamPapers(examId)]);
  if (!e) return "";
  const [students, { teachers, invigilators }] = await Promise.all([studentUsers(e), staffOf(papers)]);
  const staffIds = [...new Set([...teachers.values(), ...invigilators.values()].flat())].filter((id) => id !== userId);
  const m = { kind: "exam.cancelled", title: `Exam cancelled: ${e.name}`, body: e.startDate ? `It was on ${datesOf(e)}.` : null };
  await sendUpdate(students.filter((id) => id !== userId), { ...m, link: "/exams/my" });
  await sendUpdate(staffIds, { ...m, title: `${m.title}, ${e.batchName}` });
  return ` Told: ${people(students.length, "student")}, ${people(staffIds.length, "staff member")}.`;
}

/** New duties, and those taken away: one message for each person and way. */
export async function tellDuties(changes: ReadonlyArray<{ scheduleId: number; staffId: number; on: boolean }>, userId: number): Promise<void> {
  if (changes.length === 0) return;
  const [papers, people] = await Promise.all([
    db
      .select({ scheduleId: examSchedule.scheduleId, exam: exam.name, title: course.title, date: examSchedule.examDate, start: examSchedule.startTime, minutes: examSchedule.durationMin })
      .from(examSchedule)
      .innerJoin(exam, eq(examSchedule.examId, exam.examId))
      .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
      .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
      .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
      .where(inArray(examSchedule.scheduleId, [...new Set(changes.map((c) => c.scheduleId))]))
      .orderBy(examSchedule.examDate, examSchedule.startTime),
    db.select({ staffId: staff.staffId, userId: staff.userId }).from(staff).where(inArray(staff.staffId, [...new Set(changes.map((c) => c.staffId))])),
  ]);
  for (const p of people) {
    if (!p.userId || p.userId === userId) continue;
    for (const on of [true, false]) {
      const own = papers.filter((x) => changes.some((c) => c.on === on && c.staffId === p.staffId && c.scheduleId === x.scheduleId));
      if (own.length === 0) continue;
      await sendUpdateOnce([p.userId], {
        kind: "exam.duty",
        title: `${on ? "You have exam duty" : "You no longer have exam duty"}: ${own[0].exam}`,
        body: shortList(own.map((x) => `${x.title}, ${formatIndiaDate(x.date)}, ${clockSpan(x.start?.slice(0, 5) ?? null, x.minutes)}`)),
        link: "/exams/duties",
      });
    }
  }
}

// ---- Marks and results ---------------------------------------------------------------

export type MissingMarks = { scheduleId: number; label: string; entered: number; teachers: string[]; users: number[] };

/** Subjects whose paper is over without submitted marks, with the teachers who enter them. */
export async function listMissingMarks(e: ExamHeader): Promise<MissingMarks[]> {
  if (e.status !== "scheduled" && e.status !== "ongoing") return [];
  const papers = await getExamPapers(e.examId);
  const late = marksLate(papers, todayKolkataIso());
  if (late.length === 0) return [];
  const people = await teachersOf([...new Set(late.map((p) => p.offeringId))]);
  return late.map((p) => {
    const own = people.filter((x) => x.offeringId === p.offeringId);
    return {
      scheduleId: p.scheduleId,
      label: paperLabel(p, papers),
      entered: p.entered,
      teachers: own.map((x) => x.name),
      users: own.flatMap((x) => (x.userId ? [x.userId] : [])),
    };
  });
}

async function teachersOf(offeringIds: readonly number[]) {
  const cols = { offeringId: courseOffering.offeringId, staffId: staff.staffId, name: staff.name, userId: staff.userId };
  const active = and(inArray(courseOffering.offeringId, [...offeringIds]), eq(staff.status, "active"));
  const [taught, coordinated] = await Promise.all([
    db
      .select(cols)
      .from(offeringFaculty)
      .innerJoin(courseOffering, eq(offeringFaculty.offeringId, courseOffering.offeringId))
      .innerJoin(staff, eq(offeringFaculty.staffId, staff.staffId))
      .where(and(active, eq(offeringFaculty.isActive, 1))),
    db.select(cols).from(courseOffering).innerJoin(staff, eq(courseOffering.coordinatorStaffId, staff.staffId)).where(active),
  ]);
  return [...new Map([...taught, ...coordinated].map((x) => [`${x.offeringId}:${x.staffId}`, x])).values()];
}

/** Reminds the teachers of the subjects whose marks are missing. Says how many were told. */
export async function remindMarks(examId: number, userId: number): Promise<{ told: number; missing: number }> {
  const e = await getExamHeader(examId);
  if (!e || e.marksBy === "office") return { told: 0, missing: 0 };
  const missing = await listMissingMarks(e);
  const own = new Map<number, string[]>();
  for (const m of missing) for (const id of m.users) if (id !== userId) own.set(id, [...(own.get(id) ?? []), m.label]);
  for (const [id, labels] of own) {
    await sendUpdateOnce([id], { kind: "exam.marks", title: `Marks are needed: ${e.name}, ${e.batchName}`, body: shortList(labels), link: "/exams/marks" });
  }
  return { told: own.size, missing: missing.length };
}

/** When the last subject is submitted, those who publish results know they can. */
export async function tellAllMarksIn(examId: number, userId: number): Promise<void> {
  const [e, papers] = await Promise.all([getExamHeader(examId), getExamPapers(examId)]);
  if (!e || papers.some((p) => !p.lockedAt)) return;
  const rows = await db
    .selectDistinct({ userId: userRole.userId })
    .from(userRole)
    .innerJoin(role, eq(userRole.roleId, role.roleId))
    .leftJoin(rolePermission, eq(rolePermission.roleId, role.roleId))
    .leftJoin(permission, eq(rolePermission.permissionId, permission.permissionId))
    .where(and(eq(role.isActive, 1), or(eq(role.isSuper, 1), eq(permission.code, "exams.result.publish"))));
  await sendUpdateOnce(
    rows.map((x) => x.userId).filter((id) => id !== userId),
    { kind: "exam.marks", title: `All marks are in: ${e.name}`, body: `${e.batchName}. The results can be published.`, link: `/exams/${examId}/results` },
  );
}

/** Marks sent back for correction: the subject's teachers, with the reason. */
export async function tellMarksReturned(scheduleId: number, examId: number, reason: string, userId: number): Promise<string> {
  const [e, papers] = await Promise.all([getExamHeader(examId), getExamPapers(examId)]);
  const p = papers.find((x) => x.scheduleId === scheduleId);
  if (!e || !p || e.marksBy === "office") return "";
  const ids = [...new Set((await teachersOf([p.offeringId])).flatMap((x) => (x.userId && x.userId !== userId ? [x.userId] : [])))];
  await sendUpdate(ids, {
    kind: "exam.returned",
    title: `Marks to correct: ${paperLabel(p, papers)}, ${e.name}`,
    body: reason,
    link: `/exams/${examId}/papers/${scheduleId}`,
  });
  return ids.length ? ` Told: ${people(ids.length, "teacher")}.` : "";
}

/** Each student their own result; for one result only (withheld or released) just that student. */
export async function tellResults(examId: number, resultId: number | null = null): Promise<void> {
  const [e, results] = await Promise.all([getExamHeader(examId), getExamResults(examId)]);
  if (!e || e.status !== "published") return;
  const rows = results.filter((r) => resultId === null || r.resultId === resultId);
  if (rows.length === 0) return;
  const users = new Map(
    (
      await db
        .select({ studentId: student.studentId, userId: student.userId })
        .from(student)
        .where(inArray(student.studentId, rows.map((r) => r.studentId)))
    ).map((x) => [x.studentId, x.userId]),
  );
  const byText = new Map<string, Array<number | null>>();
  for (const r of rows) {
    const line = resultLine({ ...r, withheld: r.withheldAt !== null });
    byText.set(line, [...(byText.get(line) ?? []), users.get(r.studentId) ?? null]);
  }
  for (const [body, ids] of byText) await sendUpdate(ids, { kind: "exam.result", title: `Result: ${e.name}`, body, link: `/exams/my/${examId}` });
}

/** After published results were taken back. */
export async function tellWithdrawn(examId: number, userId: number): Promise<void> {
  const e = await getExamHeader(examId);
  if (!e) return;
  await sendUpdate((await studentUsers(e)).filter((id) => id !== userId), {
    kind: "exam.cancelled",
    title: `Results taken back: ${e.name}`,
    body: "They are being corrected. You get a message when they are out again.",
    link: "/exams/my",
  });
}

// ---- Re-evaluation -------------------------------------------------------------------

/** One request with who it concerns: the student, and the teachers of the paper. */
async function requestOf(requestId: number) {
  const [r] = await listReevaluations(null, { requestId });
  if (!r) return null;
  const [[own], teachers] = await Promise.all([
    db
      .select({ userId: student.userId })
      .from(enrollment)
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(eq(enrollment.enrollmentId, r.enrollmentId))
      .limit(1),
    teachersOf([r.offeringId]),
  ]);
  return { ...r, studentUser: own?.userId ?? null, teacherUsers: teachers.flatMap((x) => (x.userId ? [x.userId] : [])) };
}

/** A student asks for a second look: the paper's teachers hear it. */
export async function tellReviewAsked(requestId: number): Promise<void> {
  const r = await requestOf(requestId);
  if (!r) return;
  await sendUpdate(r.teacherUsers, { kind: "exam.review", title: `${r.typeLabel} asked: ${r.courseTitle}`, body: `${r.studentName}, ${r.examName}`, link: "/exams/reevaluation" });
}

/** The exam office decided: the student hears it. */
export async function tellReviewDecided(requestId: number, userId: number): Promise<void> {
  const r = await requestOf(requestId);
  if (!r) return;
  const body =
    r.status === "changed"
      ? `Your marks are now ${r.newMarks} of ${r.maxMarks}; they were ${r.oldMarks}.`
      : r.status === "unchanged"
        ? `Your marks stay ${r.oldMarks} of ${r.maxMarks}.`
        : `Not accepted: ${r.decisionRemarks ?? "ask the exam office"}`;
  await sendUpdate([r.studentUser], { kind: "exam.review", title: `${r.typeLabel}: ${r.courseTitle}`, body, link: `/exams/my/${r.examId}` });
  // A published result changed: the Principal, who published it, hears the old and the new marks.
  if (r.status === "changed") {
    await sendUpdate(await listWatchers(userId), {
      kind: "exam.review",
      title: `Marks changed after re-evaluation: ${r.studentName}`,
      body: `${r.courseTitle}, ${r.examName}: ${r.oldMarks} to ${r.newMarks} of ${r.maxMarks}.${r.decisionRemarks ? ` ${r.decisionRemarks}` : ""}`,
      link: `/exams/${r.examId}/results`,
    });
  }
}

/** Held back hall tickets given all the same: the Principal hears who, why they were held and why they were given. */
export async function tellTicketsGiven(examId: number, ticketIds: readonly number[], reason: string, userId: number): Promise<void> {
  if (ticketIds.length === 0) return;
  const [e, rows] = await Promise.all([
    getExamHeader(examId),
    db
      .select({ name: student.name, held: hallTicket.blockReason })
      .from(hallTicket)
      .innerJoin(enrollment, eq(hallTicket.enrollmentId, enrollment.enrollmentId))
      .innerJoin(student, eq(enrollment.studentId, student.studentId))
      .where(inArray(hallTicket.ticketId, [...ticketIds])),
  ]);
  if (!e) return;
  await sendUpdate(await listWatchers(userId), {
    kind: "exam.held",
    title: `${rows.length === 1 ? "Held hall ticket" : `${rows.length} held hall tickets`} given: ${e.name}`,
    body: `${reason}. ${shortList(rows.map((r) => (r.held ? `${r.name} (${r.held})` : r.name)))}`,
    link: `/exams/${examId}/hall-tickets`,
  });
}

/** The exam office hears that the Principal published the results or took them back. */
export async function tellExamOffice(examId: number, what: "published" | "withdrawn", reason: string | null, userId: number): Promise<void> {
  const [e, office] = await Promise.all([getExamHeader(examId), listUsersWho("exams.exam.manage")]);
  if (!e) return;
  await sendUpdate(office.filter((id) => id !== userId), {
    kind: what === "published" ? "exam.result" : "exam.cancelled",
    title: `${what === "published" ? "Results are out" : "Results taken back"}: ${e.name}`,
    body: what === "published" ? `${e.batchName}. The marksheets can be made.` : `${e.batchName}. ${reason ?? ""}`.trim(),
    link: `/exams/${examId}/results`,
  });
}
