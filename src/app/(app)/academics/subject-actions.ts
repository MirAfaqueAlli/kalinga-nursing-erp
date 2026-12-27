"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { db, withTransaction, type Tx } from "@/db";
import {
  academicYear,
  batch,
  course,
  courseOffering,
  curriculumCourse,
  offeringFaculty,
  programme,
  staff,
  timetableSlot,
} from "@/db/schema";
import { cancelCoversOfClasses, tellCoversCancelled, type CancelledCover } from "@/lib/academic-calendar";
import {
  addDaysIso,
  canTeach,
  checkTimetableSlotClashes,
  lockTimetable,
  syncOpenSubstitutionsForStaffLeave,
} from "@/lib/academics";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission } from "@/lib/auth";
import { ordinalYear } from "@/lib/batch-rules";
import { followDuties, tellClassesHeld } from "@/lib/class-cover";
import {
  batchYearOfStudy,
  deptInScope,
  getDepartmentScope,
  NOT_YOUR_DEPARTMENT,
  OFFERING_DEPARTMENT,
} from "@/lib/department-scope";
import { todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";
import { joinRoles, planTeachers, rolesOf, rolesText, teachersKey } from "@/lib/subject-rules";
import { listClassesToCome, listOpenPapers, listTeachers } from "@/lib/subjects";
import { changeClass, firstRoleId, saveTeacher, SlotEditError } from "@/lib/timetable-changes";
import { sendUpdate } from "@/lib/user-updates";

const HOME = "/academics/offerings";
const MY_CLASSES = "/academics/my-classes";
/** How far ahead approved leave is looked at when a class gets another teacher. */
const COVER_DAYS = 180;

type Result = { error: string } | null;

class Refused extends Error {}

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function back(formData: FormData, kind: "notice" | "error", message: string): never {
  const raw = String(formData.get("returnTo") ?? "");
  const url = new URL(/^\/academics\/offerings(\/\d+)?(\?|$)/.test(raw) ? raw : HOME, "http://erp.local");
  url.searchParams.delete("notice");
  url.searchParams.delete("error");
  url.searchParams.set(kind, message);
  redirect(`${url.pathname}${url.search}`);
}

function refresh() {
  revalidatePath("/academics/offerings/[offeringId]", "page");
  for (const p of ["", "/offerings", "/timetable", "/substitutions", "/my-classes", "/student-timetable"]) {
    revalidatePath(`/academics${p}`);
  }
}

/** Every department with `any`, or the departments one heads. */
async function requireSubjectTask(any: string) {
  const session = await requireAnyPermission([any, OFFERING_DEPARTMENT]);
  const scope = await getDepartmentScope(session, { any, own: OFFERING_DEPARTMENT });
  return { session, scope };
}

async function findSubject(offeringId: number) {
  if (!Number.isInteger(offeringId) || offeringId <= 0) return null;
  const [row] = await db
    .select({
      offeringId: courseOffering.offeringId,
      isActive: courseOffering.isActive,
      batchId: courseOffering.batchId,
      batchName: batch.name,
      batchStart: batch.startYear,
      durationYears: programme.durationYears,
      deptId: programme.deptId,
      ayLabel: academicYear.label,
      ayStart: academicYear.startDate,
      ayEnd: academicYear.endDate,
      yearNo: curriculumCourse.yearNo,
      title: course.title,
    })
    .from(courseOffering)
    .innerJoin(batch, eq(courseOffering.batchId, batch.batchId))
    .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
    .innerJoin(academicYear, eq(courseOffering.ayId, academicYear.ayId))
    .innerJoin(curriculumCourse, eq(courseOffering.ccId, curriculumCourse.ccId))
    .innerJoin(course, eq(curriculumCourse.courseId, course.courseId))
    .where(eq(courseOffering.offeringId, offeringId))
    .limit(1);
  return row ?? null;
}

const yearOver = (label: string) => `${label} is over; its subjects stay as they were.`;

const planSchema = z
  .array(
    z.object({
      offeringId: z.number().int().positive(),
      /** `teachersKey` as the page was opened. */
      was: z.string(),
      teachers: z.array(z.object({ staffId: z.number().int().positive(), roles: z.array(z.string().max(30)).max(10) })).max(50),
      leaving: z.array(z.object({ staffId: z.number().int().positive(), to: z.union([z.number().int().positive(), z.literal("none"), z.null()]) })).max(50),
      /** Who gets the classes that have no teacher. */
      give: z.number().int().positive().nullable(),
    }),
  )
  .min(1)
  .max(100);

type SubjectChange = z.infer<typeof planSchema>[number];
type PartMaster = Awaited<ReturnType<typeof getMaster>>;
type SubjectRow = NonNullable<Awaited<ReturnType<typeof findSubject>>>;

/** Saves the teachers of one subject inside the caller's transaction. Throws `Refused` or `SlotEditError`. */
async function saveOne(
  tx: Tx,
  p: {
    subject: SubjectRow;
    change: SubjectChange;
    people: ReadonlyMap<number, { name: string; status: string; staffType: string }>;
    master: PartMaster;
    today: string;
    userId: number;
  },
) {
  const { subject, change, people, master, today, userId } = p;
  const { offeringId } = subject;
  const order = master.map((m) => m.code);
  const [cur] = await tx
    .select({ isActive: courseOffering.isActive, coordinatorId: courseOffering.coordinatorStaffId })
    .from(courseOffering)
    .where(eq(courseOffering.offeringId, offeringId))
    .for("update");
  if (cur?.isActive !== 1) throw new Refused("It was switched off meanwhile. Reload the page.");
  const now = (await listTeachers([offeringId], tx)).get(offeringId) ?? [];
  if (teachersKey(now) !== change.was) {
    throw new Refused("Someone else changed its teachers meanwhile. Reload the page.");
  }
  const classes = (await listClassesToCome([offeringId], today, tx)).get(offeringId) ?? [];
  const keep = change.teachers.map((t) => ({ staffId: t.staffId, roles: rolesOf(t.roles.join(",")).filter((x) => order.includes(x)) }));
  const plan = planTeachers({
    current: now.map((t) => ({ ...t, classes: classes.filter((c) => c.staffId === t.staffId).length })),
    keep,
    leaving: change.leaving,
    names: new Map([...people].map(([id, x]) => [id, x.name])),
  });
  if ("error" in plan) throw new Refused(plan.error);
  const stays = (id: number) => keep.some((k) => k.staffId === id);
  if (now.some((t) => !stays(t.staffId) && !plan.removed.some((x) => x.staffId === t.staffId))) {
    throw new Refused("Its teachers are not complete. Reload the page.");
  }
  const alone = classes.filter((c) => c.staffId === null);
  if (change.give !== null && !stays(change.give)) throw new Refused("Give its classes to one of its teachers.");
  const given = change.give !== null ? alone : [];
  // Anyone new, given another part or taking classes must be here and teaching.
  const involved = [...plan.added, ...plan.changed].map((x) => x.staffId);
  for (const id of [...involved, ...plan.removed.flatMap((x) => x.to ?? []), ...(given.length > 0 ? [change.give as number] : [])]) {
    const person = people.get(id);
    if (!person || person.status !== "active") throw new Refused(`${person?.name ?? "That person"} no longer works here.`);
    if (!canTeach(person.staffType)) throw new Refused(`${person.name} is not teaching staff.`);
  }
  if (involved.length + plan.removed.length + given.length === 0) return null;

  const roles = new Map<number, string>();
  for (const x of [...plan.added, ...plan.changed]) {
    const role = joinRoles(x.roles, order);
    if (!role) throw new Refused("Too many parts ticked for one teacher.");
    roles.set(x.staffId, role);
    await saveTeacher(tx, { offeringId, staffId: x.staffId, role, roleId: firstRoleId(role, master), userId });
  }
  const covers: CancelledCover[] = [];
  const handOver = async (slotId: number, to: number | null) => {
    const res = await changeClass(tx, {
      slotId,
      batchId: subject.batchId,
      change: { staffId: to },
      today,
      userId,
      teacherOnly: true,
    });
    covers.push(...res.covers);
  };
  for (const x of plan.removed) {
    for (const cl of classes.filter((c) => c.staffId === x.staffId)) await handOver(cl.slotId, x.to);
    await tx
      .update(offeringFaculty)
      .set({ isActive: 0 })
      .where(and(eq(offeringFaculty.offeringId, offeringId), eq(offeringFaculty.staffId, x.staffId)));
  }
  for (const cl of given) await handOver(cl.slotId, change.give);
  // Nobody is put in charge of a subject any more; the old field still opens its marks and materials, so it goes with the teacher.
  if (cur.coordinatorId !== null && !stays(cur.coordinatorId)) {
    await tx.update(courseOffering).set({ coordinatorStaffId: null }).where(eq(courseOffering.offeringId, offeringId));
  }
  await recordAudit(
    {
      userId,
      action: "course_offering.teachers",
      entityName: "course_offering",
      entityId: offeringId,
      oldValue: { teachers: now.map((t) => ({ staffId: t.staffId, role: t.role })) },
      newValue: {
        teachers: [
          ...now
            .filter((t) => !roles.has(t.staffId) && !plan.removed.some((x) => x.staffId === t.staffId))
            .map((t) => ({ staffId: t.staffId, role: t.role })),
          ...[...roles].map(([staffId, role]) => ({ staffId, role })),
        ],
        classesHandedOver: plan.removed.filter((x) => x.classes > 0),
        classesGiven: given.length > 0 ? { to: change.give, slotIds: given.map((c) => c.slotId) } : undefined,
      },
    },
    tx,
  );

  /** Classes each teacher gets. */
  const takes = new Map<number, number>();
  for (const x of plan.removed) if (x.to && x.classes > 0) takes.set(x.to, (takes.get(x.to) ?? 0) + x.classes);
  if (given.length > 0 && change.give) takes.set(change.give, (takes.get(change.give) ?? 0) + given.length);
  return {
    title: subject.title,
    covers,
    takes,
    added: new Map(plan.added.map((x) => [x.staffId, roles.get(x.staffId) ?? ""])),
    removedIds: plan.removed.map((x) => x.staffId),
    unstaffed: plan.removed.filter((x) => x.to === null).reduce((n, x) => n + x.classes, 0),
  };
}

type Saved = NonNullable<Awaited<ReturnType<typeof saveOne>>>;

/** Saves the Assign teachers page: every changed subject of one batch, all of them or none. */
export async function assignTeachers(_prev: Result, formData: FormData): Promise<Result> {
  const { session, scope } = await requireSubjectTask("academics.offering.edit");
  let changes: SubjectChange[];
  try {
    changes = planSchema.parse(JSON.parse(String(formData.get("plan") ?? "")));
  } catch {
    return { error: "Nothing was changed." };
  }
  if (new Set(changes.map((x) => x.offeringId)).size !== changes.length) return { error: "A subject is in the list twice." };

  const today = todayKolkataIso();
  const subjects = new Map<number, SubjectRow>();
  for (const x of changes) {
    const subject = await findSubject(x.offeringId);
    if (!subject) return { error: "Subject not found." };
    if (!deptInScope(scope, subject.deptId)) return { error: NOT_YOUR_DEPARTMENT };
    if (subject.ayEnd && subject.ayEnd < today) return { error: yearOver(subject.ayLabel) };
    subjects.set(x.offeringId, subject);
  }
  if (new Set([...subjects.values()].map((x) => x.batchId)).size > 1) return { error: "Save one batch at a time." };

  const master = await getMaster("offering_faculty_role", { includeInactive: true });
  const asked = [...new Set(changes.flatMap((x) => x.teachers.map((t) => t.staffId)))];
  const people = new Map(
    asked.length === 0
      ? []
      : (
          await db
            .select({ staffId: staff.staffId, name: staff.name, status: staff.status, staffType: staff.staffType })
            .from(staff)
            .where(inArray(staff.staffId, asked))
        ).map((x) => [x.staffId, x]),
  );

  let saved: Saved[];
  let at = "";
  try {
    saved = await withTransaction(async (tx) => {
      await lockTimetable(tx);
      const out: Saved[] = [];
      for (const change of changes) {
        const subject = subjects.get(change.offeringId) as SubjectRow;
        at = subject.title;
        const res = await saveOne(tx, { subject, change, people, master, today, userId: session.userId });
        if (res) out.push(res);
      }
      return out;
    });
  } catch (e) {
    if (e instanceof Refused || e instanceof SlotEditError) return { error: `${at}: ${e.message}` };
    throw e;
  }
  if (saved.length === 0) return { error: "Nothing was changed." };

  const covers = saved.flatMap((x) => x.covers);
  await tellCoversCancelled(covers, "The class has another teacher now");
  await tellClassesHeld(covers);
  // The new teacher may be on approved leave on some of those days.
  for (const staffId of new Set(saved.flatMap((x) => [...x.takes.keys()]))) {
    await syncOpenSubstitutionsForStaffLeave({
      staffId,
      fromDate: today,
      toDate: addDaysIso(today, COVER_DAYS),
      actorUserId: session.userId,
    });
  }
  await followDuties(session.userId);
  await tellTeachers(saved, [...subjects.values()][0].batchName, master, session.userId);

  refresh();
  const alone = saved.reduce((n, x) => n + x.unstaffed, 0);
  back(
    formData,
    "notice",
    `Teachers saved for ${saved.length === 1 ? saved[0].title : plural(saved.length, "subject")}.${
      alone > 0 ? ` ${plural(alone, "class has", "classes have")} no teacher now.` : ""
    }`,
  );
}

/** One bell message per teacher for what they got, and one for what they no longer teach. */
async function tellTeachers(saved: readonly Saved[], batchName: string, master: PartMaster, byUserId: number) {
  const ids = [...new Set(saved.flatMap((x) => [...x.added.keys(), ...x.takes.keys(), ...x.removedIds]))];
  if (ids.length === 0) return;
  const logins = await db.select({ staffId: staff.staffId, userId: staff.userId }).from(staff).where(inArray(staff.staffId, ids));
  for (const { staffId, userId } of logins) {
    if (!userId || userId === byUserId) continue;
    const fresh = saved.filter((x) => x.added.has(staffId));
    const got = saved.filter((x) => x.takes.has(staffId));
    if (fresh.length + got.length > 0) {
      const n = got.reduce((sum, x) => sum + (x.takes.get(staffId) ?? 0), 0);
      const classes = plural(n, "class", "classes");
      await sendUpdate([userId], {
        kind: "subject.given",
        title:
          fresh.length === 1
            ? `You now teach ${fresh[0].title}`
            : fresh.length > 1
              ? `You now teach ${fresh.length} more subjects`
              : `${classes} of ${got.map((x) => x.title).join(", ")} given to you`,
        body: [
          fresh.map((x) => `${fresh.length > 1 ? `${x.title}: ` : ""}${rolesText(x.added.get(staffId), master)}`).join("; "),
          fresh.length > 0 && n > 0 ? classes : "",
          batchName,
        ]
          .filter(Boolean)
          .join(" · "),
        link: MY_CLASSES,
      });
    }
    const gone = saved.filter((x) => x.removedIds.includes(staffId));
    if (gone.length > 0) {
      await sendUpdate([userId], {
        kind: "subject.taken",
        title: gone.length === 1 ? `You no longer teach ${gone[0].title}` : `You no longer teach ${gone.length} subjects`,
        body: [gone.length > 1 ? gone.map((x) => x.title).join(", ") : "", batchName].filter(Boolean).join(" · "),
        link: MY_CLASSES,
      });
    }
  }
}

/** Switches a subject off for the batch's year. Its classes stop; attendance and marks stay. */
export async function removeSubject(_prev: Result, formData: FormData): Promise<Result> {
  const { session, scope } = await requireSubjectTask("academics.offering.deactivate");
  const subject = await findSubject(Number(formData.get("id")));
  if (!subject) return { error: "Subject not found." };
  if (!deptInScope(scope, subject.deptId)) return { error: NOT_YOUR_DEPARTMENT };
  const today = todayKolkataIso();
  if (subject.ayEnd && subject.ayEnd < today) return { error: yearOver(subject.ayLabel) };
  const { offeringId } = subject;

  let done: { covers: CancelledCover[]; classes: number; userIds: Array<number | null> };
  try {
    done = await withTransaction(async (tx) => {
      await lockTimetable(tx);
      const [cur] = await tx
        .select({ isActive: courseOffering.isActive })
        .from(courseOffering)
        .where(eq(courseOffering.offeringId, offeringId))
        .for("update");
      if (cur?.isActive !== 1) throw new Refused("This subject is already switched off. Reload the page.");
      const papers = await listOpenPapers([offeringId], tx);
      if (papers.length > 0) {
        throw new Refused(`${papers.map((x) => x.exam).join(", ")} has a paper of this subject. Take that paper out first.`);
      }
      const classes = (await listClassesToCome([offeringId], today, tx)).get(offeringId) ?? [];
      const covers = await cancelCoversOfClasses(tx, classes.map((c) => c.slotId), today);
      await tx.update(courseOffering).set({ isActive: 0 }).where(eq(courseOffering.offeringId, offeringId));
      await recordAudit(
        {
          userId: session.userId,
          action: "course_offering.deactivate",
          entityName: "course_offering",
          entityId: offeringId,
          oldValue: { isActive: 1 },
          newValue: { isActive: 0, classesStopped: classes.map((c) => c.slotId), coversCancelled: covers.length },
        },
        tx,
      );
      const teachers = (await listTeachers([offeringId], tx)).get(offeringId) ?? [];
      return { covers, classes: classes.length, userIds: teachers.map((t) => t.userId) };
    });
  } catch (e) {
    if (e instanceof Refused) return { error: e.message };
    throw e;
  }
  await tellCoversCancelled(done.covers, `${subject.title} was switched off`);
  await sendUpdate(
    done.userIds.filter((id) => id !== session.userId),
    { kind: "subject.taken", title: `You no longer teach ${subject.title}`, body: `Switched off for ${subject.batchName}.`, link: MY_CLASSES },
  );
  refresh();
  back(
    formData,
    "notice",
    `${subject.title} switched off.${done.classes > 0 ? ` ${plural(done.classes, "class", "classes")} taken off the timetable.` : ""}`,
  );
}

/** Switches a subject on again with its teachers, and its classes where the time is still free. */
export async function restoreSubject(formData: FormData): Promise<void> {
  const { session, scope } = await requireSubjectTask("academics.offering.deactivate");
  const subject = await findSubject(Number(formData.get("id")));
  if (!subject) back(formData, "error", "Subject not found.");
  if (!deptInScope(scope, subject.deptId)) back(formData, "error", NOT_YOUR_DEPARTMENT);
  const today = todayKolkataIso();
  if (subject.ayEnd && subject.ayEnd < today) back(formData, "error", yearOver(subject.ayLabel));
  const batchYear = subject.ayStart ? batchYearOfStudy(subject.batchStart, subject.ayStart, subject.durationYears) : null;
  if (batchYear !== subject.yearNo) {
    back(formData, "error", `${subject.title} is a ${ordinalYear(subject.yearNo)} subject, not one of this batch's year.`);
  }
  const { offeringId } = subject;

  const done = await withTransaction(async (tx) => {
    await lockTimetable(tx);
    const [cur] = await tx
      .select({ isActive: courseOffering.isActive })
      .from(courseOffering)
      .where(eq(courseOffering.offeringId, offeringId))
      .for("update");
    if (cur?.isActive !== 0) return null;
    const classes = (await listClassesToCome([offeringId], today, tx)).get(offeringId) ?? [];
    const slots =
      classes.length === 0
        ? []
        : await tx.select().from(timetableSlot).where(inArray(timetableSlot.slotId, classes.map((c) => c.slotId)));
    // Checked while the subject is still off, so its own classes can't be in each other's way.
    const taken: number[] = [];
    for (const s of slots) {
      const { hasClash } = await checkTimetableSlotClashes({ ...s, batchId: subject.batchId }, tx);
      if (hasClash) taken.push(s.slotId);
    }
    if (taken.length > 0) {
      await tx.update(timetableSlot).set({ isActive: 0 }).where(inArray(timetableSlot.slotId, taken));
    }
    await tx.update(courseOffering).set({ isActive: 1 }).where(eq(courseOffering.offeringId, offeringId));
    await recordAudit(
      {
        userId: session.userId,
        action: "course_offering.activate",
        entityName: "course_offering",
        entityId: offeringId,
        oldValue: { isActive: 0 },
        newValue: { isActive: 1, classesBack: slots.length - taken.length, classesDropped: taken },
      },
      tx,
    );
    const back = slots.filter((s) => !taken.includes(s.slotId));
    return { back: back.length, taken: taken.length, staffIds: [...new Set(back.flatMap((s) => s.staffId ?? []))] };
  });
  if (!done) back(formData, "error", "This subject is already on.");
  for (const staffId of done.staffIds) {
    await syncOpenSubstitutionsForStaffLeave({
      staffId,
      fromDate: today,
      toDate: addDaysIso(today, COVER_DAYS),
      actorUserId: session.userId,
    });
  }
  await followDuties(session.userId);
  refresh();
  const parts = [`${subject.title} is on again.`];
  if (done.back > 0) parts.push(`${plural(done.back, "class is", "classes are")} on the timetable again.`);
  if (done.taken > 0) parts.push(`${plural(done.taken, "class", "classes")} could not come back: the time is taken.`);
  back(formData, "notice", parts.join(" "));
}
