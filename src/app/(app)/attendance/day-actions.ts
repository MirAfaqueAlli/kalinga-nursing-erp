"use server";

import { and, asc, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { withTransaction } from "@/db";
import { attendanceRecord, attendanceSession, courseOffering, substitution } from "@/db/schema";
import { tellCoversCancelled } from "@/lib/academic-calendar";
import { getSlotsForDate, lockTimetable } from "@/lib/academics";
import { ATTENDANCE_PATH, CLASSES_PATH, listNotTaken, listTeachersToRemind } from "@/lib/attendance-day";
import { recordAudit } from "@/lib/audit";
import { requirePermission, type SessionUser } from "@/lib/auth";
import { listCovers, nowIndia, tellStudents } from "@/lib/class-cover";
import { isNotHeld, isOver, isTaken, isToArrange } from "@/lib/class-cover-rules";
import { isValidIsoDate } from "@/lib/leave-rules";
import { ATTENDANCE_TAKE_ANY, canTakeAttendanceFor } from "@/lib/teaching-access";
import { sendUpdateOnce } from "@/lib/user-updates";

type State = { error: string } | null;
class DayError extends Error {}

const nowUtc = () => new Date().toISOString().slice(0, 19).replace("T", " ");
const classes = (n: number) => `${n} ${n === 1 ? "class" : "classes"}`;

function backToDay(formData: FormData, notice: string): never {
  const q = new URLSearchParams();
  const date = String(formData.get("date") ?? "");
  if (isValidIsoDate(date)) q.set("date", date);
  if (formData.get("view") === "all") q.set("view", "all");
  q.set("notice", notice);
  redirect(`${CLASSES_PATH}?${q}`);
}

function refresh() {
  revalidatePath("/dashboard");
  revalidatePath("/attendance");
  revalidatePath("/attendance/classes");
  for (const p of ["", "/substitutions", "/my-classes", "/student-timetable"]) revalidatePath(`/academics${p}`);
}

/** The ticked classes of a day, as the timetable has them, if this person may mark them. */
async function classesOf(session: SessionUser, formData: FormData) {
  const date = String(formData.get("date") ?? "");
  const now = nowIndia();
  const ids = [...new Set(formData.getAll("slotId").map(Number))].filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) return { error: "Tick at least one class." };
  if (!isValidIsoDate(date) || date > now.date) return { error: "This day has not come yet." };
  const day = await getSlotsForDate({}, date);
  const list = day.slots.filter((x) => ids.includes(x.slotId));
  if (list.length !== ids.length) return { error: "One of these classes is not on the timetable of this day. Reload the page." };
  for (const x of list) {
    if (!(await canTakeAttendanceFor(session, { offeringId: x.offeringId, slotId: x.slotId, sessionDate: date }))) {
      return { error: "You can do this only for classes you teach or stand in for." };
    }
  }
  return { date, now, ids, list };
}

/** The ticked classes did not take place: they no longer wait for attendance. */
export async function classNotHeldAction(_prev: State, formData: FormData): Promise<State> {
  const session = await requirePermission("attendance.session.take");
  const reason = String(formData.get("reason") ?? "").trim();
  const chosen = await classesOf(session, formData);
  if ("error" in chosen) return { error: chosen.error! };
  if (reason.length < 3) return { error: "Write the reason." };
  if (reason.length > 200) return { error: "The reason is too long." };
  const { date, now, ids, list } = chosen;

  let done;
  try {
    done = await withTransaction(async (tx) => {
      await lockTimetable(tx);
      // The same lock as saving attendance takes, so a class can't be both.
      await tx
        .select({ id: courseOffering.offeringId })
        .from(courseOffering)
        .where(inArray(courseOffering.offeringId, [...new Set(list.map((x) => x.offeringId))]))
        .orderBy(asc(courseOffering.offeringId))
        .for("update");
      const [taken] = await tx
        .select({ slotId: attendanceSession.slotId })
        .from(attendanceSession)
        .innerJoin(attendanceRecord, eq(attendanceRecord.sessionId, attendanceSession.sessionId))
        .where(
          and(
            inArray(attendanceSession.slotId, ids),
            eq(attendanceSession.sessionDate, date),
            eq(attendanceSession.isActive, 1),
          ),
        )
        .limit(1);
      if (taken) {
        const title = list.find((x) => x.slotId === taken.slotId)?.courseTitle ?? "A class";
        throw new DayError(`Attendance of ${title} is already saved. Open it and remove it first.`);
      }
      const where = and(inArray(substitution.slotId, ids), eq(substitution.subDate, date));
      const rows = await tx.select().from(substitution).where(where).for("update");
      const before = await listCovers({ where, exec: tx, calledOff: true });
      const changed: number[] = [];
      for (const x of list) {
        const cur = rows.find((y) => y.slotId === x.slotId);
        if (isNotHeld(cur?.status)) continue;
        const over = isOver({ date, endTime: x.endTime }, now);
        // Its teacher is away: it stays with the other classes of that absence.
        const away = !!cur && (isToArrange(cur.status) || isTaken(cur.status));
        const values = away
          ? {
              status: "not_held",
              // Known again if this is undone; before the class the substitute is let go.
              substituteStaffId: over && isTaken(cur.status) ? cur.substituteStaffId : null,
              decidedOn: nowUtc(),
            }
          : {
              status: "called_off",
              leaveId: null,
              originalStaffId: null,
              substituteStaffId: null,
              reason,
              decidedOn: nowUtc(),
            };
        let subId = cur?.subId;
        if (subId) await tx.update(substitution).set(values).where(eq(substitution.subId, subId));
        else {
          const [res] = await tx
            .insert(substitution)
            .values({ ...values, slotId: x.slotId, subDate: date, createdBy: session.userId });
          subId = Number(res.insertId);
        }
        await recordAudit(
          {
            userId: session.userId,
            action: "substitution.not_held",
            entityName: "substitution",
            entityId: subId,
            oldValue: cur ? { status: cur.status, substituteStaffId: cur.substituteStaffId } : null,
            newValue: { status: values.status, slotId: x.slotId, subDate: date, reason },
          },
          tx,
        );
        changed.push(subId);
      }
      if (changed.length === 0) throw new DayError("These classes are marked as not held already.");
      const after = await listCovers({ where: inArray(substitution.subId, changed), exec: tx, calledOff: true });
      return { before: before.filter((x) => changed.includes(x.subId)), after };
    });
  } catch (e) {
    if (e instanceof DayError) return { error: e.message };
    throw e;
  }

  // Of a class that is over nobody needs to hear any more.
  const toCome = done.after.filter((x) => !isOver(x, now));
  await tellCoversCancelled(
    done.before
      .filter((x) => isTaken(x.status) && !isOver(x, now))
      .map((x) => ({
        subId: x.subId,
        subDate: x.date,
        startTime: x.startTime,
        courseTitle: x.title,
        tellUserId: x.substituteUserId,
        hadTeacher: true,
      })),
    "The class is not held",
  );
  if (toCome.length > 0) await tellStudents(toCome, false);
  refresh();
  backToDay(
    formData,
    `${classes(done.after.length)} marked as not held.${toCome.length > 0 ? " The students are told." : ""}`,
  );
}

/** Takes "not held" back: the class waits for attendance again. */
export async function classHeldAction(_prev: State, formData: FormData): Promise<State> {
  const session = await requirePermission("attendance.session.take");
  const chosen = await classesOf(session, formData);
  if ("error" in chosen) return { error: chosen.error! };
  const { date, now, ids, list } = chosen;

  let toCome;
  try {
    toCome = await withTransaction(async (tx) => {
      await lockTimetable(tx);
      const where = and(inArray(substitution.slotId, ids), eq(substitution.subDate, date));
      const rows = (await tx.select().from(substitution).where(where).for("update")).filter((x) => isNotHeld(x.status));
      if (rows.length === 0) throw new DayError("This class is not marked as not held any more. Reload the page.");
      for (const cur of rows) {
        const over = isOver({ date, endTime: list.find((x) => x.slotId === cur.slotId)!.endTime }, now);
        const status =
          cur.status === "called_off" ? "cancelled" : !over ? "open" : cur.substituteStaffId !== null ? "accepted" : "not_needed";
        await tx.update(substitution).set({ status, decidedOn: nowUtc() }).where(eq(substitution.subId, cur.subId));
        await recordAudit(
          {
            userId: session.userId,
            action: "substitution.held",
            entityName: "substitution",
            entityId: cur.subId,
            oldValue: { status: cur.status, reason: cur.reason },
            newValue: { status },
          },
          tx,
        );
      }
      const after = await listCovers({ where: inArray(substitution.subId, rows.map((x) => x.subId)), exec: tx });
      return after.filter((x) => !isOver(x, now));
    });
  } catch (e) {
    if (e instanceof DayError) return { error: e.message };
    throw e;
  }
  if (toCome.length > 0) await tellStudents(toCome, true);
  refresh();
  backToDay(formData, `${list[0].courseTitle} counts as held again.${toCome.length > 0 ? " The students are told." : ""}`);
}

/** A bell message to the ticked teachers whose classes have no attendance. */
export async function remindTeachersAction(_prev: State, formData: FormData): Promise<State> {
  const session = await requirePermission(ATTENDANCE_TAKE_ANY);
  const ids = new Set(formData.getAll("staffId").map(Number));
  if (ids.size === 0) return { error: "Tick at least one teacher." };
  const { teachers } = await listTeachersToRemind(await listNotTaken());
  const chosen = teachers.filter((x) => ids.has(x.staffId) && x.userId !== null);
  if (chosen.length === 0) return { error: "They have taken their attendance by now. Reload the page." };
  // The same words each time, so a second reminder replaces one not read yet.
  const sent = await sendUpdateOnce(
    chosen.map((x) => x.userId),
    {
      kind: "attendance.reminder",
      title: "Please take the attendance of your classes",
      body: `Some classes have none yet. If a class was not held, say so with "Class not held".`,
      link: ATTENDANCE_PATH,
    },
  );
  if (!sent) return { error: "The reminder could not be sent." };
  await withTransaction((tx) =>
    recordAudit(
      {
        userId: session.userId,
        action: "attendance.reminder.send",
        entityName: "attendance_session",
        newValue: { teachers: chosen.map((x) => ({ staffId: x.staffId, classes: x.classes })) },
      },
      tx,
    ),
  );
  const notice = chosen.length === 1 ? `${chosen[0].name} is reminded.` : `${chosen.length} teachers are reminded.`;
  redirect(`${ATTENDANCE_PATH}?${new URLSearchParams({ notice })}`);
}
