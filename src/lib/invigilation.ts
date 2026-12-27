/**
 * Invigilation duty: the exam cell puts staff on duty for exam papers; each
 * staff member sees their own duties. Rules live in `invigilation-rules.ts`.
 */
import { and, asc, eq, gte, inArray, lte, ne, notInArray } from "drizzle-orm";

import { db, withTransaction, type Tx } from "@/db";
import {
  assessmentComponent,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  exam,
  examSchedule,
  examType,
  invigilationDuty,
  offeringFaculty,
  staff,
  staffLeave,
  substitution,
} from "@/db/schema";
import { recordAudit } from "@/lib/audit";
import { coverTime, coverWhere, listClassesDuring, listCovers } from "@/lib/class-cover";
import { COVER_TAKEN } from "@/lib/class-cover-rules";
import { paperTime } from "@/lib/duty-days-rules";
import { orNone } from "@/lib/days-off";
import { EXAM_NOT_ON } from "@/lib/exam-rules";
import { clockSpan } from "@/lib/exam-schedule-rules";
import { dutyChanges, type Duty } from "@/lib/exam-paper-rules";
import { ExamError, getExamPapers, paperTypeId, type ExamPaper } from "@/lib/exams";
import {
  checkDutyAssignment,
  checkDutyRemoval,
  coversDuring,
  dutyWarnings,
  findClashes,
  formatWindow,
  invigilationRoleLabel,
  isInvigilationRole,
  leaveOnDate,
  paperWindow,
  type OtherDuty,
  type StaffLeaveSpan,
  type TakenCover,
} from "@/lib/invigilation-rules";
import { todayKolkataIso } from "@/lib/leave-rules";
import { utcNowSql } from "@/lib/notice-rules";
import { canTeach, timesOverlap } from "@/lib/timetable-rules";

type Runner = Tx | typeof db;

/** Active duties on active papers of exams that are not cancelled, for these staff on these dates. */
async function loadOtherDuties(runner: Runner, staffIds: number[], dates: string[]): Promise<Map<number, OtherDuty[]>> {
  const out = new Map<number, OtherDuty[]>();
  if (staffIds.length === 0 || dates.length === 0) return out;
  const rows = await runner
    .select({
      staffId: invigilationDuty.staffId,
      scheduleId: examSchedule.scheduleId,
      examDate: examSchedule.examDate,
      startTime: examSchedule.startTime,
      durationMin: examSchedule.durationMin,
      examName: exam.name,
      courseCode: course.code,
    })
    .from(invigilationDuty)
    .innerJoin(examSchedule, eq(invigilationDuty.scheduleId, examSchedule.scheduleId))
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(
      and(
        inArray(invigilationDuty.staffId, staffIds),
        eq(invigilationDuty.isActive, 1),
        eq(examSchedule.isActive, 1),
        notInArray(exam.status, [...EXAM_NOT_ON]),
        inArray(examSchedule.examDate, dates),
      ),
    );
  for (const r of rows) {
    const w = paperWindow(r);
    const label = `${r.courseCode} (${r.examName})${w ? ` ${formatWindow(w)}` : ""}`;
    const list = out.get(r.staffId) ?? [];
    list.push({ scheduleId: r.scheduleId, examDate: r.examDate, startTime: r.startTime, durationMin: r.durationMin, label });
    out.set(r.staffId, list);
  }
  return out;
}

/** Classes these staff were asked to take, or agreed to take, for absent teachers on these dates. */
async function loadCovers(runner: Runner, staffIds: number[], dates: string[]): Promise<Map<number, TakenCover[]>> {
  const out = new Map<number, TakenCover[]>();
  if (staffIds.length === 0 || dates.length === 0) return out;
  const rows = await listCovers({
    where: and(
      inArray(substitution.substituteStaffId, staffIds),
      inArray(substitution.status, [...COVER_TAKEN]),
      inArray(substitution.subDate, dates),
    ),
    exec: runner,
  });
  for (const x of rows) {
    if (!x.substituteId) continue;
    const label = `${x.title}, ${coverWhere(x)} ${coverTime(x)}`;
    out.set(x.substituteId, [...(out.get(x.substituteId) ?? []), { date: x.date, startTime: x.startTime, endTime: x.endTime, label }]);
  }
  return out;
}

async function loadLeaves(runner: Runner, staffIds: number[], dates: string[]): Promise<Map<number, StaffLeaveSpan[]>> {
  const out = new Map<number, StaffLeaveSpan[]>();
  if (staffIds.length === 0 || dates.length === 0) return out;
  const sorted = [...dates].sort();
  const rows = await runner
    .select({
      staffId: staffLeave.staffId,
      fromDate: staffLeave.fromDate,
      toDate: staffLeave.toDate,
      status: staffLeave.status,
      halfDay: staffLeave.halfDay,
    })
    .from(staffLeave)
    .where(
      and(
        inArray(staffLeave.staffId, staffIds),
        inArray(staffLeave.status, ["approved", "hod_approved", "pending"]),
        lte(staffLeave.fromDate, sorted[sorted.length - 1]),
        gte(staffLeave.toDate, sorted[0]),
      ),
    );
  for (const r of rows) {
    const list = out.get(r.staffId) ?? [];
    list.push({ fromDate: r.fromDate, toDate: r.toDate, status: r.status, halfDay: r.halfDay === 1 });
    out.set(r.staffId, list);
  }
  return out;
}

/** Staff who teach each offering (active faculty or course coordinator). */
async function loadTeachers(runner: Runner, offeringIds: number[]): Promise<Map<number, Set<number>>> {
  const out = new Map<number, Set<number>>();
  if (offeringIds.length === 0) return out;
  const [fac, coord] = await Promise.all([
    runner
      .select({ offeringId: offeringFaculty.offeringId, staffId: offeringFaculty.staffId })
      .from(offeringFaculty)
      .where(and(inArray(offeringFaculty.offeringId, offeringIds), eq(offeringFaculty.isActive, 1))),
    runner
      .select({ offeringId: courseOffering.offeringId, staffId: courseOffering.coordinatorStaffId })
      .from(courseOffering)
      .where(inArray(courseOffering.offeringId, offeringIds)),
  ]);
  for (const r of [...fac, ...coord]) {
    if (r.staffId == null) continue;
    const set = out.get(r.offeringId) ?? new Set<number>();
    set.add(r.staffId);
    out.set(r.offeringId, set);
  }
  return out;
}

export type DutyRow = {
  staffId: number;
  staffName: string;
  staffType: string;
  role: string;
  roleLabel: string;
  problem: string | null; // something that would block assigning now (clash, approved leave, inactive)
  warnings: string[];
};

export type StaffOption = {
  staffId: number;
  name: string;
  staffType: string;
  blockedReason: string | null;
  warnings: string[];
  dutiesInExam: number;
};

export type PaperInvigilation = {
  paper: ExamPaper;
  windowLabel: string | null;
  duties: DutyRow[];
  options: StaffOption[];
};

export type ExamInvigilation = {
  papers: PaperInvigilation[];
  dutyCounts: Array<{ staffId: number; name: string; count: number }>;
};

/** Everything the exam cell's Invigilation tab shows for one exam. */
export async function getExamInvigilation(examId: number, examStatus: string): Promise<ExamInvigilation> {
  const papers = await getExamPapers(examId);
  const scheduleIds = papers.map((p) => p.scheduleId);
  const dates = [...new Set(papers.map((p) => p.examDate).filter((d): d is string => !!d))];

  const [allStaff, duties, teachers] = await Promise.all([
    db
      .select({ staffId: staff.staffId, name: staff.name, staffType: staff.staffType, status: staff.status })
      .from(staff)
      .orderBy(asc(staff.name)),
    scheduleIds.length
      ? db
          .select({ scheduleId: invigilationDuty.scheduleId, staffId: invigilationDuty.staffId, role: invigilationDuty.role })
          .from(invigilationDuty)
          .where(and(inArray(invigilationDuty.scheduleId, scheduleIds), eq(invigilationDuty.isActive, 1)))
      : Promise.resolve([]),
    loadTeachers(db, [...new Set(papers.map((p) => p.offeringId))]),
  ]);
  const staffIds = allStaff.map((s) => s.staffId);
  const times = papers.flatMap((p) => paperTime({ date: p.examDate, startTime: p.startTime, minutes: p.durationMin }) ?? []);
  const [classes, others, leaves, covers] = await Promise.all([
    listClassesDuring(times),
    loadOtherDuties(db, staffIds, dates),
    loadLeaves(db, staffIds, dates),
    loadCovers(db, staffIds, dates),
  ]);
  const staffById = new Map(allStaff.map((s) => [s.staffId, s]));

  const counts = new Map<number, number>();
  for (const d of duties) counts.set(d.staffId, (counts.get(d.staffId) ?? 0) + 1);

  const result: PaperInvigilation[] = papers.map((paper) => {
    const w = paperWindow(paper);
    const at = paperTime({ date: paper.examDate, startTime: paper.startTime, minutes: paper.durationMin });
    const teach = teachers.get(paper.offeringId) ?? new Set<number>();
    const assess = (staffId: number) => {
      const s = staffById.get(staffId);
      const leave = w ? leaveOnDate(w.date, leaves.get(staffId) ?? []) : { blocking: false, warnings: [] };
      const check = checkDutyAssignment({
        examStatus,
        paperActive: paper.isActive,
        window: w,
        staffActive: s?.status === "active",
        clashes: w ? findClashes(w, others.get(staffId) ?? [], paper.scheduleId) : [],
        covers: w ? coversDuring(w, covers.get(staffId) ?? []) : [],
        approvedLeaveThatDay: leave.blocking,
      });
      return {
        blockedReason: check.ok ? null : check.reason,
        warnings: dutyWarnings({
          teachesCourse: teach.has(staffId),
          leaveWarnings: leave.warnings,
          classes: at
            ? classes.filter((x) => x.staffId === staffId && x.date === at.date && timesOverlap(x.startTime, x.endTime, at.startTime, at.endTime)).map((x) => x.label)
            : [],
        }),
      };
    };
    const onDuty = duties.filter((d) => d.scheduleId === paper.scheduleId);
    const onDutyIds = new Set(onDuty.map((d) => d.staffId));
    const dutyRows: DutyRow[] = onDuty
      .map((d) => {
        const a = assess(d.staffId);
        // Exam-level reasons (closed exam, no time) are not a problem with the person.
        const personal = a.blockedReason && /Already on duty|Substitute teacher|approved leave|not active/.test(a.blockedReason) ? a.blockedReason : null;
        return {
          staffId: d.staffId,
          staffName: staffById.get(d.staffId)?.name ?? `Staff #${d.staffId}`,
          staffType: staffById.get(d.staffId)?.staffType ?? "",
          role: d.role ?? "invigilator",
          roleLabel: invigilationRoleLabel(d.role),
          problem: personal,
          warnings: a.warnings,
        };
      })
      .sort((a, b) => (a.role === "chief" ? -1 : b.role === "chief" ? 1 : a.staffName.localeCompare(b.staffName)));
    const options: StaffOption[] = allStaff
      .filter((s) => s.status === "active" && !onDutyIds.has(s.staffId))
      .map((s) => ({
        staffId: s.staffId,
        name: s.name,
        staffType: s.staffType,
        ...assess(s.staffId),
        dutiesInExam: counts.get(s.staffId) ?? 0,
      }))
      .sort((a, b) => Number(!canTeach(a.staffType)) - Number(!canTeach(b.staffType)) || a.name.localeCompare(b.name));
    return { paper, windowLabel: w ? formatWindow(w) : null, duties: dutyRows, options };
  });

  const dutyCounts = [...counts.entries()]
    .map(([staffId, count]) => ({ staffId, name: staffById.get(staffId)?.name ?? `Staff #${staffId}`, count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name));
  return { papers: result, dutyCounts };
}

/** Put a staff member on duty for a paper (or change their role on it). Returns the exam id. */
export async function assignDuty(input: { scheduleId: number; staffId: number; role: string; actorUserId: number }): Promise<number> {
  if (!Number.isInteger(input.scheduleId) || input.scheduleId <= 0) throw new ExamError("Choose a paper.");
  if (!Number.isInteger(input.staffId) || input.staffId <= 0) throw new ExamError("Choose a staff member.");
  if (!isInvigilationRole(input.role)) throw new ExamError("Choose a duty role.");
  const role = input.role;

  return withTransaction(async (tx) => {
    const paperRows = await tx
      .select({
        scheduleId: examSchedule.scheduleId,
        examId: examSchedule.examId,
        offeringId: examSchedule.offeringId,
        examDate: examSchedule.examDate,
        startTime: examSchedule.startTime,
        durationMin: examSchedule.durationMin,
        isActive: examSchedule.isActive,
        examStatus: exam.status,
      })
      .from(examSchedule)
      .innerJoin(exam, eq(examSchedule.examId, exam.examId))
      .where(eq(examSchedule.scheduleId, input.scheduleId))
      .limit(1)
      .for("update");
    const paper = paperRows[0];
    if (!paper) throw new ExamError("Paper not found.");
    // Lock the staff row so two assignments for the same person run one after the other.
    const staffRows = await tx
      .select({ staffId: staff.staffId, name: staff.name, status: staff.status })
      .from(staff)
      .where(eq(staff.staffId, input.staffId))
      .limit(1)
      .for("update");
    const person = staffRows[0];
    if (!person) throw new ExamError("Staff member not found.");

    const existing = await tx
      .select({ role: invigilationDuty.role, isActive: invigilationDuty.isActive })
      .from(invigilationDuty)
      .where(and(eq(invigilationDuty.scheduleId, input.scheduleId), eq(invigilationDuty.staffId, input.staffId)))
      .limit(1);
    const wasActive = existing[0]?.isActive === 1;
    if (wasActive && existing[0]?.role === role) throw new ExamError(`${person.name} is already on duty for this paper.`);

    const w = paperWindow(paper);
    const [others, leaves, covers] = w
      ? await Promise.all([
          loadOtherDuties(tx, [input.staffId], [w.date]),
          loadLeaves(tx, [input.staffId], [w.date]),
          loadCovers(tx, [input.staffId], [w.date]),
        ])
      : [new Map<number, OtherDuty[]>(), new Map<number, StaffLeaveSpan[]>(), new Map<number, TakenCover[]>()];
    const leave = w ? leaveOnDate(w.date, leaves.get(input.staffId) ?? []) : { blocking: false, warnings: [] };
    const check = checkDutyAssignment({
      examStatus: paper.examStatus,
      paperActive: paper.isActive === 1,
      window: w,
      staffActive: person.status === "active",
      clashes: w ? findClashes(w, others.get(input.staffId) ?? [], input.scheduleId) : [],
      covers: w ? coversDuring(w, covers.get(input.staffId) ?? []) : [],
      approvedLeaveThatDay: leave.blocking,
    });
    if (!check.ok) throw new ExamError(check.reason);

    const now = utcNowSql();
    if (existing[0]) {
      await tx
        .update(invigilationDuty)
        .set({ role, isActive: 1, updatedAt: now, updatedBy: input.actorUserId })
        .where(and(eq(invigilationDuty.scheduleId, input.scheduleId), eq(invigilationDuty.staffId, input.staffId)));
    } else {
      await tx.insert(invigilationDuty).values({
        scheduleId: input.scheduleId,
        staffId: input.staffId,
        role,
        isActive: 1,
        createdBy: input.actorUserId,
        updatedBy: input.actorUserId,
      });
    }
    await recordAudit(
      {
        userId: input.actorUserId,
        action: wasActive ? "exams.invigilation.role" : "exams.invigilation.assign",
        entityName: "invigilation_duty",
        entityId: input.scheduleId,
        oldValue: existing[0] ? { staffId: input.staffId, role: existing[0].role, isActive: existing[0].isActive } : null,
        newValue: { staffId: input.staffId, role, isActive: 1 },
      },
      tx,
    );
    return paper.examId;
  });
}

/** Take a staff member off duty for a paper (the row is kept, inactive). Returns the exam id. */
export async function removeDuty(input: { scheduleId: number; staffId: number; actorUserId: number }): Promise<number> {
  return withTransaction(async (tx) => {
    const rows = await tx
      .select({ examId: examSchedule.examId, examStatus: exam.status })
      .from(examSchedule)
      .innerJoin(exam, eq(examSchedule.examId, exam.examId))
      .where(eq(examSchedule.scheduleId, input.scheduleId))
      .limit(1);
    if (!rows[0]) throw new ExamError("Paper not found.");
    const check = checkDutyRemoval({ examStatus: rows[0].examStatus });
    if (!check.ok) throw new ExamError(check.reason);
    const [res] = await tx
      .update(invigilationDuty)
      .set({ isActive: 0, updatedAt: utcNowSql(), updatedBy: input.actorUserId })
      .where(
        and(
          eq(invigilationDuty.scheduleId, input.scheduleId),
          eq(invigilationDuty.staffId, input.staffId),
          eq(invigilationDuty.isActive, 1),
        ),
      );
    if (res.affectedRows === 0) throw new ExamError("That person is not on duty for this paper.");
    await recordAudit(
      {
        userId: input.actorUserId,
        action: "exams.invigilation.remove",
        entityName: "invigilation_duty",
        entityId: input.scheduleId,
        oldValue: { staffId: input.staffId, isActive: 1 },
        newValue: { staffId: input.staffId, isActive: 0 },
      },
      tx,
    );
    return rows[0].examId;
  });
}

/**
 * Gives a paper exactly these invigilators, and puts the same people on `also` (nobody is
 * taken off there). Who can't do a paper is left out of it and named with the reason.
 */
export async function saveDuties(input: { scheduleId: number; duties: Duty[]; also: number[]; actorUserId: number }): Promise<{
  examId: number;
  done: Array<{ scheduleId: number; staffId: number; on: boolean }>;
  refused: string[];
}> {
  const [paper] = await db.select({ examId: examSchedule.examId }).from(examSchedule).where(eq(examSchedule.scheduleId, input.scheduleId)).limit(1);
  if (!paper) throw new ExamError("Paper not found.");
  const papers = new Map((await getExamPapers(paper.examId)).map((p) => [p.scheduleId, p]));
  const names = new Map((await db.select({ id: staff.staffId, name: staff.name }).from(staff)).map((s) => [s.id, s.name]));
  const done: Array<{ scheduleId: number; staffId: number; on: boolean }> = [];
  const refused: string[] = [];
  for (const scheduleId of [input.scheduleId, ...input.also.filter((id) => id !== input.scheduleId)]) {
    const title = papers.get(scheduleId)?.courseTitle;
    if (!title) throw new ExamError("Paper not found.");
    const before = await db
      .select({ staffId: invigilationDuty.staffId, role: invigilationDuty.role })
      .from(invigilationDuty)
      .where(and(eq(invigilationDuty.scheduleId, scheduleId), eq(invigilationDuty.isActive, 1)));
    const { put, off } = dutyChanges(
      before.map((d) => ({ staffId: d.staffId, role: d.role ?? "invigilator" })),
      input.duties,
    );
    const attempt = async (staffId: number, on: boolean, run: () => Promise<number>) => {
      try {
        await run();
        if (!on || !before.some((d) => d.staffId === staffId)) done.push({ scheduleId, staffId, on });
      } catch (e) {
        if (!(e instanceof ExamError)) throw e;
        refused.push(`${names.get(staffId) ?? "Staff member"}, ${title}: ${e.message}`);
      }
    };
    if (scheduleId === input.scheduleId) {
      for (const staffId of off) await attempt(staffId, false, () => removeDuty({ scheduleId, staffId, actorUserId: input.actorUserId }));
    }
    for (const d of put) await attempt(d.staffId, true, () => assignDuty({ scheduleId, ...d, actorUserId: input.actorUserId }));
  }
  return { examId: paper.examId, done, refused };
}

export type MyDuty = {
  scheduleId: number;
  examId: number;
  examName: string;
  batchName: string;
  examStatus: string;
  courseCode: string;
  courseTitle: string;
  componentLabel: string | null;
  examDate: string | null;
  windowLabel: string | null;
  roleLabel: string;
  coInvigilators: string[];
  notes: string[];
  upcoming: boolean;
};

/** A staff member's duties on papers still in the exam: upcoming first (soonest first), then past (latest first). */
export async function getMyDuties(staffId: number): Promise<MyDuty[]> {
  const rows = await orNone(
    db
    .select({
      scheduleId: examSchedule.scheduleId,
      examId: exam.examId,
      examName: exam.name,
      batchName: batch.name,
      examStatus: exam.status,
      offeringId: examSchedule.offeringId,
      courseCode: course.code,
      courseTitle: course.title,
      componentLabel: examType.name,
      examDate: examSchedule.examDate,
      startTime: examSchedule.startTime,
      durationMin: examSchedule.durationMin,
      role: invigilationDuty.role,
    })
    .from(invigilationDuty)
    .innerJoin(examSchedule, eq(invigilationDuty.scheduleId, examSchedule.scheduleId))
    .innerJoin(exam, eq(examSchedule.examId, exam.examId))
    .innerJoin(batch, eq(exam.batchId, batch.batchId))
    .innerJoin(courseOffering, eq(examSchedule.offeringId, courseOffering.offeringId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .leftJoin(assessmentComponent, eq(examSchedule.componentId, assessmentComponent.componentId))
    .leftJoin(examType, eq(examType.examTypeId, paperTypeId))
    .where(
      and(
        eq(invigilationDuty.staffId, staffId),
        eq(invigilationDuty.isActive, 1),
        eq(examSchedule.isActive, 1),
        notInArray(exam.status, [...EXAM_NOT_ON]),
      ),
    ),
  );
  if (rows.length === 0) return [];
  const at = (r: (typeof rows)[number]) => `${r.examDate ?? "9999-99-99"} ${r.startTime ?? ""}`;
  rows.sort((a, b) => at(a).localeCompare(at(b)));

  const scheduleIds = rows.map((r) => r.scheduleId);
  const dates = [...new Set(rows.map((r) => r.examDate).filter((d): d is string => !!d))];
  const [co, leaves, teachers] = await Promise.all([
    db
      .select({ scheduleId: invigilationDuty.scheduleId, name: staff.name, role: invigilationDuty.role })
      .from(invigilationDuty)
      .innerJoin(staff, eq(invigilationDuty.staffId, staff.staffId))
      .where(
        and(
          inArray(invigilationDuty.scheduleId, scheduleIds),
          eq(invigilationDuty.isActive, 1),
          ne(invigilationDuty.staffId, staffId),
        ),
      ),
    loadLeaves(db, [staffId], dates),
    loadTeachers(db, [...new Set(rows.map((r) => r.offeringId))]),
  ]);

  const today = todayKolkataIso();
  const out: MyDuty[] = rows.map((r) => {
    const w = paperWindow(r);
    const notes: string[] = [];
    if (r.examDate) {
      const leave = leaveOnDate(r.examDate, leaves.get(staffId) ?? []);
      if (leave.blocking) notes.push("You have approved leave that day. Tell the exam office.");
      for (const msg of leave.warnings) notes.push(`You have a ${msg}.`);
    }
    if (teachers.get(r.offeringId)?.has(staffId)) notes.push("You teach this subject.");
    return {
      scheduleId: r.scheduleId,
      examId: r.examId,
      examName: r.examName,
      batchName: r.batchName,
      examStatus: r.examStatus,
      courseCode: r.courseCode,
      courseTitle: r.courseTitle,
      componentLabel: r.componentLabel,
      examDate: r.examDate,
      windowLabel: w ? clockSpan(r.startTime, r.durationMin) : null,
      roleLabel: invigilationRoleLabel(r.role),
      coInvigilators: co
        .filter((c) => c.scheduleId === r.scheduleId)
        .map((c) => (c.role === "chief" ? `${c.name} (chief)` : c.name)),
      notes,
      upcoming: !r.examDate || r.examDate >= today,
    };
  });
  return [...out.filter((d) => d.upcoming), ...out.filter((d) => !d.upcoming).reverse()];
}
