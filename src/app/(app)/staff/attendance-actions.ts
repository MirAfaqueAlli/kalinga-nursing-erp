"use server";

import { and, eq, inArray } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { db, withTransaction } from "@/db";
import { staff, staffAttendance } from "@/db/schema";
import { tellCoversCancelled, type CancelledCover } from "@/lib/academic-calendar";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission } from "@/lib/auth";
import { closeCoversForAbsence, followDuties, openCoversForAbsence, releaseCoversOf, tellClassesHeld } from "@/lib/class-cover";
import { deptInScope, getDepartmentScope, NOT_YOUR_DEPARTMENT } from "@/lib/department-scope";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import {
  ATTENDANCE_DESK,
  ATTENDANCE_SCOPE,
  CLEARED_MARK,
  hasTimes,
  isOwnMark,
  markLabel,
  OWN_MARK,
  readMark,
  readTime,
  timesError,
  workDateError,
  workedOn,
} from "@/lib/staff-attendance";
import { loadStaffService } from "@/lib/staff-service";

const PATH = "/staff/attendance";

class ChangedError extends Error {}

const isAway = (mark: string | null) => mark === "absent" || mark === "leave";

type Entry = { mark: string | null; inTime: string | null; outTime: string | null };
const key = (e: Entry) => `${e.mark ?? ""}|${e.inTime ?? ""}|${e.outTime ?? ""}`;

/**
 * Saves the register of one day. The form sends each person's mark with what was
 * saved when the page opened (`was_<id>`), so only changes are written and two
 * people marking at once can't undo each other.
 */
export async function saveStaffAttendance(
  _prev: { error: string } | null,
  formData: FormData,
): Promise<{ error: string } | null> {
  const session = await requireAnyPermission([...ATTENDANCE_DESK]);
  const workDate = String(formData.get("workDate") ?? "").trim();
  const dateError = workDateError(workDate, todayKolkataIso());
  if (dateError) return { error: dateError };

  const ids: number[] = [];
  for (const k of formData.keys()) {
    const m = /^mark_(\d+)$/.exec(k);
    if (m) ids.push(Number(m[1]));
  }
  if (ids.length === 0) return { error: "There is nobody to mark." };

  const { of: service } = await loadStaffService();
  const people = await db
    .select({
      staffId: staff.staffId,
      userId: staff.userId,
      name: staff.name,
      deptId: staff.deptId,
      joinDate: staff.joinDate,
      status: staff.status,
    })
    .from(staff)
    .where(inArray(staff.staffId, ids));
  const scope = await getDepartmentScope(session, ATTENDANCE_SCOPE);
  if (people.length !== new Set(ids).size) return { error: "Someone on this list no longer exists. Reload the page." };
  if (people.some((p) => !deptInScope(scope, p.deptId))) return { error: NOT_YOUR_DEPARTMENT };

  const wanted: Array<{ staffId: number; name: string; joinDate: string | null; status: string; was: string; next: Entry }> = [];
  for (const p of people) {
    const raw = String(formData.get(`mark_${p.staffId}`) ?? "");
    const mark = readMark(raw);
    if (raw && !mark) return { error: `${p.name}: choose a mark from the list.` };
    const inTime = hasTimes(mark) ? readTime(formData.get(`in_${p.staffId}`)) : null;
    const outTime = hasTimes(mark) ? readTime(formData.get(`out_${p.staffId}`)) : null;
    if (inTime === undefined || outTime === undefined) return { error: `${p.name}: check the time.` };
    const wrong = timesError(inTime, outTime);
    if (wrong) return { error: `${p.name}: ${wrong}.` };
    const next = { mark, inTime, outTime };
    const was = String(formData.get(`was_${p.staffId}`) ?? "||");
    if (was === key(next)) continue;
    if (isOwnMark(session, p.userId)) return { error: OWN_MARK };
    wanted.push({ ...p, was, next });
  }

  // Only today's marks change who teaches: a register filled in later changes nothing.
  const isToday = workDate === todayKolkataIso();
  const away: number[] = [];
  let here: CancelledCover[] = [];
  let saved = 0;
  if (wanted.length > 0) {
    try {
      saved = await withTransaction(async (tx) => {
        const rows = await tx
          .select()
          .from(staffAttendance)
          .where(
            and(
              eq(staffAttendance.workDate, workDate),
              inArray(
                staffAttendance.staffId,
                wanted.map((w) => w.staffId),
              ),
            ),
          )
          .for("update");
        const changes: Array<{ staffId: number; name: string; from: string; to: string }> = [];
        const back: number[] = [];
        for (const w of wanted) {
          const row = rows.find((x) => x.staffId === w.staffId);
          const now: Entry = {
            mark: readMark(row?.status),
            inTime: row?.inTime?.slice(0, 5) ?? null,
            outTime: row?.outTime?.slice(0, 5) ?? null,
          };
          if (key(now) === key(w.next)) continue;
          if (key(now) !== w.was) {
            throw new ChangedError(`Someone else has just marked ${w.name}. Reload the page.`);
          }
          const leftOn = service.get(w.staffId)?.leftOn ?? null;
          if (!row && !workedOn({ status: w.status, leftOn }, workDate)) {
            throw new ChangedError(leftOn ? `${w.name} left on ${formatIndiaDate(leftOn)}.` : `${w.name} is no longer active.`);
          }
          if (!row && w.joinDate && w.joinDate > workDate) {
            throw new ChangedError(`${w.name} joined on ${formatIndiaDate(w.joinDate)}.`);
          }
          const values = { status: w.next.mark ?? CLEARED_MARK, inTime: w.next.inTime, outTime: w.next.outTime };
          // Unique per person and day: a mark made at the same moment is overwritten, not doubled.
          await tx
            .insert(staffAttendance)
            .values({ staffId: w.staffId, workDate, ...values })
            .onDuplicateKeyUpdate({ set: values });
          const say = (e: Entry) => [markLabel(e.mark), e.inTime, e.outTime].filter(Boolean).join(" ");
          changes.push({ staffId: w.staffId, name: w.name, from: say(now), to: say(w.next) });
          if (isToday) (isAway(w.next.mark) ? away : back).push(w.staffId);
        }
        here = await closeCoversForAbsence(tx, back);
        if (changes.length > 0) {
          await recordAudit(
            {
              userId: session.userId,
              action: "staff_attendance.mark",
              entityName: "staff_attendance",
              entityId: workDate,
              newValue: { workDate, changes },
            },
            tx,
          );
        }
        return changes.length;
      });
    } catch (e) {
      if (e instanceof ChangedError) return { error: e.message };
      throw e;
    }
  }

  // Classes of whoever is absent today, and covers they had agreed to, need someone else.
  await tellCoversCancelled(here, "The teacher is here after all");
  await tellClassesHeld(here);
  if (here.length > 0) await followDuties(session.userId);
  let uncovered = await openCoversForAbsence(away, session.userId);
  for (const staffId of away) {
    uncovered += await releaseCoversOf({ staffId, from: workDate, to: workDate, userId: session.userId });
  }
  if (away.length > 0 || here.length > 0) {
    for (const p of ["", "/substitutions", "/my-classes", "/student-timetable"]) revalidatePath(`/academics${p}`);
  }

  for (const p of [PATH, "/staff", "/staff/my-attendance", "/staff/my-profile"]) revalidatePath(p);
  const message = saved > 0 ? `Saved: ${saved} ${saved === 1 ? "person" : "people"} marked.${
    uncovered > 0 ? ` ${uncovered} ${uncovered === 1 ? "class needs" : "classes need"} a substitute today.` : ""
  }` : "Nothing changed.";
  redirect(`${PATH}?date=${workDate}&notice=${encodeURIComponent(message)}`);
}
