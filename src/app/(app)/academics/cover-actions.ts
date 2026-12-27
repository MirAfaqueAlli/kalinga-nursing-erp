"use server";

import { and, eq, gte, inArray, lte } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { withTransaction, type Tx } from "@/db";
import { institution, staff, substitution } from "@/db/schema";
import { addDaysIso, getIsoDayOfWeek, isDateWithinValidity, lockTimetable } from "@/lib/academics";
import { recordAudit } from "@/lib/audit";
import { requireAnyPermission } from "@/lib/auth";
import { batchInScope } from "@/lib/batch-coordination";
import { requireBatchTask, SUBSTITUTION_TASK } from "@/lib/batch-task";
import {
  absencePath,
  COVER_PATH,
  coverTime,
  coverWhere,
  dayWithout,
  listClassesForCover,
  listCovers,
  listCoverTeachers,
  loadCoverDays,
  MY_COVERS,
  nowIndia,
  openCover,
  tellAsked,
  tellAsker,
  tellStudents,
  tellTeacherAway,
  type CoverRow,
} from "@/lib/class-cover";
import { awayText, COVER_NOT_HELD, isOver, isTaken, whyNotFree } from "@/lib/class-cover-rules";
import { tellCoversCancelled } from "@/lib/academic-calendar";
import { offFor } from "@/lib/academic-calendar-rules";
import { listOffSpans } from "@/lib/days-off";
import { loadClassStops } from "@/lib/duty-days";
import { whyStopped } from "@/lib/duty-days-rules";
import { formatIndiaDate, isValidIsoDate } from "@/lib/leave-rules";
import { dispatchOutboxIds, queueMessageIfActive } from "@/lib/messaging/outbox";
import { getSetting } from "@/lib/settings";

type State = { error: string } | null;

class CoverError extends Error {}

const text = (f: FormData, k: string) => String(f.get(k) ?? "").trim();
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;
const nowUtc = () => new Date().toISOString().slice(0, 19).replace("T", " ");

function back(formData: FormData, message: string, kind: "notice" | "error" = "notice"): never {
  const raw = text(formData, "returnTo");
  const known = /^\/academics\/(substitutions(\/\d+)?|my-classes)(\?|$)/.test(raw);
  const url = new URL(known ? raw : COVER_PATH, "http://erp.local");
  url.searchParams.delete("error");
  url.searchParams.delete("notice");
  url.searchParams.set(kind, message);
  redirect(`${url.pathname}${url.search}`);
}

function refresh() {
  for (const p of ["", "/substitutions", "/my-classes", "/student-timetable", "/timetable"]) {
    revalidatePath(`/academics${p}`);
  }
  revalidatePath(`${COVER_PATH}/[staffId]`, "page");
}

/**
 * Locks the covers, and the teachers who take them (`staffIds`, or whoever has
 * them now), and reads them as they are now. The timetable is locked first, so
 * nobody gets a weekly class or exam duty at the same moment.
 */
async function lockCovers(tx: Tx, ids: readonly number[], staffIds?: readonly number[]): Promise<CoverRow[]> {
  if (ids.length === 0) return [];
  await lockTimetable(tx);
  const rows = await tx
    .select({ staffId: substitution.substituteStaffId })
    .from(substitution)
    .where(inArray(substitution.subId, [...ids]))
    .for("update");
  const people = [...new Set(staffIds ?? rows.flatMap((x) => x.staffId ?? []))];
  if (people.length > 0) {
    await tx.select({ id: staff.staffId }).from(staff).where(inArray(staff.staffId, people)).orderBy(staff.staffId).for("update");
  }
  return listCovers({ where: inArray(substitution.subId, [...ids]), exec: tx });
}

const nameOf = (x: CoverRow) => `${x.title}, ${formatIndiaDate(x.date)} ${coverTime(x)}`;

function checkOpen(x: CoverRow) {
  if (x.status === "cancelled") throw new CoverError(`${nameOf(x)} no longer needs a substitute. Reload the page.`);
  if (isOver(x, nowIndia())) throw new CoverError(`${nameOf(x)} is over.`);
}

/** Keeps the message of a refusal in the window; anything else is a real fault. */
async function tryIt<T>(run: () => Promise<T>): Promise<T | { error: string }> {
  try {
    return await run();
  } catch (e) {
    if (e instanceof CoverError) return { error: e.message };
    throw e;
  }
}
const refused = (x: unknown): x is { error: string } => typeof x === "object" && x !== null && "error" in x;

// ---- Asking ------------------------------------------------------------------------

/**
 * Asks teachers to take classes: one `sub_<id>` field for each class with a
 * teacher chosen. With `agreed` they already said yes. All are saved, or none.
 */
export async function askSubstitutes(_prev: State, formData: FormData): Promise<State> {
  const { session, scope, notYours } = await requireBatchTask(SUBSTITUTION_TASK);
  const agreed = formData.get("agreed") === "1";
  const wanted = new Map<number, number>();
  for (const [k, v] of formData.entries()) {
    const m = /^sub_(\d+)$/.exec(k);
    if (m && Number(v) > 0) wanted.set(Number(m[1]), Number(v));
  }
  if (wanted.size === 0) return { error: "Choose a teacher for at least one class." };

  const res = await tryIt(() =>
    withTransaction(async (tx) => {
      const before = await lockCovers(tx, [...wanted.keys()], [...wanted.values()]);
      if (before.length !== wanted.size) throw new CoverError("One of these classes is gone. Reload the page.");
      const people = new Map((await listCoverTeachers(tx)).map((p) => [p.staffId, p]));
      const days = await loadCoverDays(before.map((x) => x.date), tx);

      const changed: number[] = [];
      for (const x of before) {
        const staffId = wanted.get(x.subId)!;
        if (!batchInScope(scope, x.batchId)) throw new CoverError(notYours);
        checkOpen(x);
        const person = people.get(staffId);
        if (!person) throw new CoverError("One of the teachers no longer teaches here. Reload the page.");
        if (staffId === x.teacherId) throw new CoverError(`${person.name} is the one who is away.`);
        const same = isTaken(x.status) && x.substituteId === staffId;
        const status = agreed || person.userId === session.userId ? "accepted" : "assigned";
        // Already asked, or already agreed: nothing to do.
        if (same && (x.status === "accepted" || status === "assigned")) continue;
        const day = days.get(x.date)!;
        const why = same ? null : whyNotFree(staffId, x, day);
        if (why) throw new CoverError(`${person.name} ${why} (${nameOf(x)}).`);
        await tx
          .update(substitution)
          .set({ substituteStaffId: staffId, status, decidedOn: status === "accepted" ? nowUtc() : null })
          .where(eq(substitution.subId, x.subId));
        await recordAudit(
          {
            userId: session.userId,
            action: "substitution.assign",
            entityName: "substitution",
            entityId: x.subId,
            oldValue: { status: x.status, substituteStaffId: x.substituteId },
            newValue: { status, substituteStaffId: staffId },
          },
          tx,
        );
        day.classes.push({ staffId, startTime: x.startTime, endTime: x.endTime });
        changed.push(x.subId);
      }
      if (changed.length === 0) throw new CoverError("Nothing was changed.");
      const after = await listCovers({ where: inArray(substitution.subId, changed), exec: tx });
      return { before: before.filter((x) => changed.includes(x.subId)), after, emails: await queueEmails(tx, after, people) };
    }),
  );
  if (refused(res)) return res;

  const oldOf = new Map(res.before.map((x) => [x.subId, x]));
  // Whoever had it before, and doesn't any more.
  await tellNotNeeded(
    res.before.filter((x) => isTaken(x.status) && res.after.some((y) => y.subId === x.subId && y.substituteId !== x.substituteId)),
    "Someone else takes it",
  );
  await tellStudents(res.after.filter((x) => oldOf.get(x.subId)?.status === "not_held"), true);
  const asked = res.after.filter((x) => x.status === "assigned");
  const agreedRows = res.after.filter((x) => x.status === "accepted");
  await tellAsked(asked, session.userId, false);
  await tellAsked(agreedRows, session.userId, true);
  await tellTeacherAway(agreedRows, session.userId);
  await dispatchOutboxIds(res.emails);
  refresh();
  const names = [...new Set(res.after.map((x) => x.substituteName))];
  back(
    formData,
    [
      agreedRows.length > 0
        ? `${plural(agreedRows.length, "class is", "classes are")} covered${asked.length === 0 && names.length === 1 ? ` by ${names[0]}` : ""}.`
        : "",
      asked.length > 0
        ? agreedRows.length === 0 && names.length === 1
          ? `${names[0]} is asked to take ${plural(asked.length, "class", "classes")}.`
          : `${plural(asked.length, "class", "classes")} waiting for an answer.`
        : "",
    ]
      .filter(Boolean)
      .join(" "),
  );
}

async function tellNotNeeded(rows: readonly CoverRow[], reason: string) {
  await tellCoversCancelled(
    rows.map((x) => ({
      subId: x.subId,
      subDate: x.date,
      startTime: x.startTime,
      courseTitle: x.title,
      tellUserId: x.substituteUserId,
      hadTeacher: true,
    })),
    reason,
  );
}

/** One email for each teacher asked, whatever the number of classes. */
async function queueEmails(
  tx: Tx,
  rows: readonly CoverRow[],
  people: ReadonlyMap<number, { name: string; email: string | null }>,
): Promise<Array<number | null>> {
  const asked = new Map<number, CoverRow[]>();
  for (const x of rows) {
    if (x.status === "assigned" && x.substituteId) asked.set(x.substituteId, [...(asked.get(x.substituteId) ?? []), x]);
  }
  if (asked.size === 0) return [];
  const [[inst], baseUrl] = await Promise.all([
    tx.select({ name: institution.name }).from(institution).limit(1),
    getSetting<string>("auth.app_base_url", "http://localhost:3000"),
  ]);
  const ids: Array<number | null> = [];
  for (const [staffId, list] of asked) {
    const person = people.get(staffId);
    if (!person?.email) continue;
    const x = list[0];
    ids.push(
      await queueMessageIfActive(
        {
          channel: "email",
          toAddress: person.email,
          templateCode: "substitute_assigned",
          variables: {
            institution_name: inst?.name ?? "Nursing College",
            substitute_name: person.name,
            sub_date: `${formatIndiaDate(x.date)}${list.length > 1 ? ` and ${plural(list.length - 1, "more class", "more classes")}` : ""}`,
            slot_time: coverTime(x),
            course_title: `${x.code} ${x.title}`,
            section_label: coverWhere(x),
            original_faculty: x.teacherName ?? "Faculty",
            reason: awayText(x),
            action_url: `${baseUrl}${MY_COVERS}`,
          },
          relatedEntity: "substitution",
          relatedId: x.subId,
        },
        tx,
      ),
    );
  }
  return ids;
}

// ---- Answering ---------------------------------------------------------------------

/** Yes or no to covers, by the teacher asked; or yes for them, by whoever arranges cover. */
async function answer(formData: FormData, yes: boolean): Promise<{ rows: CoverRow[]; own: boolean } | { error: string }> {
  const session = await requireAnyPermission([
    "academics.substitution.respond",
    SUBSTITUTION_TASK.any,
    SUBSTITUTION_TASK.own,
    SUBSTITUTION_TASK.department,
  ]);
  const ids = [...new Set(formData.getAll("subId").map(Number))].filter((n) => Number.isInteger(n) && n > 0);
  if (ids.length === 0) return { error: "Choose a class." };
  const note = text(formData, "note").slice(0, 200) || null;

  const res = await tryIt(() =>
    withTransaction(async (tx) => {
      const rows = await lockCovers(tx, ids);
      const days = yes ? await loadCoverDays(rows.map((x) => x.date), tx) : null;
      if (rows.length !== ids.length) throw new CoverError("This class is gone. Reload the page.");
      const own = rows.every((x) => x.substituteUserId === session.userId);
      if (!own) {
        const { scope, notYours } = await requireBatchTask(SUBSTITUTION_TASK);
        if (rows.some((x) => !batchInScope(scope, x.batchId))) throw new CoverError(notYours);
      }
      for (const x of rows) {
        checkOpen(x);
        // One can still say no after agreeing, as long as the class is to come.
        const can = x.status === "assigned" || (!yes && x.status === "accepted");
        if (!can) throw new CoverError(`${nameOf(x)}: nobody is waiting for this answer. Reload the page.`);
        const why = days && x.substituteId ? whyNotFree(x.substituteId, x, dayWithout(days.get(x.date)!, x)) : null;
        if (why) {
          const text = own ? `You ${why.replace(/^is /, "are ").replace(/^has /, "have ")}` : `${x.substituteName} ${why}`;
          throw new CoverError(`${text} (${nameOf(x)}).`);
        }
        const status = yes ? "accepted" : "declined";
        await tx
          .update(substitution)
          .set({ status, decidedOn: nowUtc() })
          .where(eq(substitution.subId, x.subId));
        await recordAudit(
          {
            userId: session.userId,
            action: yes ? "substitution.accept" : "substitution.decline",
            entityName: "substitution",
            entityId: x.subId,
            oldValue: { status: x.status, substituteStaffId: x.substituteId },
            newValue: { status, substituteStaffId: x.substituteId, note, forThem: !own },
          },
          tx,
        );
      }
      return { rows, own };
    }),
  );
  if (refused(res)) return res;
  await tellAsker(res.rows, { yes, note, byUserId: session.userId });
  if (yes) await tellTeacherAway(res.rows, session.userId);
  refresh();
  return res;
}

/** Plain button: a refusal comes back as a banner. */
export async function acceptCovers(formData: FormData): Promise<void> {
  const res = await answer(formData, true);
  if ("error" in res) back(formData, res.error, "error");
  const n = res.rows.length;
  back(
    formData,
    res.own
      ? n === 1
        ? `You take ${res.rows[0].title} on ${formatIndiaDate(res.rows[0].date)}.`
        : `You take ${n} classes.`
      : `${res.rows[0].substituteName} takes ${n === 1 ? "the class" : `${n} classes`}.`,
  );
}

export async function declineCover(_prev: State, formData: FormData): Promise<State> {
  const res = await answer(formData, false);
  if ("error" in res) return res;
  back(formData, "Your answer is sent. Someone else will be asked.");
}

// ---- Without a substitute ----------------------------------------------------------

/** The teacher takes the classes after all, or they are not held. */
export async function settleCover(_prev: State, formData: FormData): Promise<State> {
  const { session, scope, notYours } = await requireBatchTask(SUBSTITUTION_TASK);
  const status = text(formData, "how");
  if (status !== "not_needed" && status !== "not_held") return { error: "Choose what happens with the class." };
  const ids = [...new Set(formData.getAll("subId").map(Number))].filter((n) => Number.isInteger(n) && n > 0);
  const res = await tryIt(() =>
    withTransaction(async (tx) => {
      const rows = await lockCovers(tx, ids);
      if (rows.length === 0 || rows.length !== ids.length) throw new CoverError("This class is gone. Reload the page.");
      if (rows.some((x) => !batchInScope(scope, x.batchId))) throw new CoverError(notYours);
      const changed = rows.filter((x) => x.status !== status);
      if (changed.length === 0) throw new CoverError("Nothing was changed.");
      for (const x of changed) {
        checkOpen(x);
        await tx
          .update(substitution)
          .set({ status, substituteStaffId: null, decidedOn: nowUtc() })
          .where(eq(substitution.subId, x.subId));
        await recordAudit(
          {
            userId: session.userId,
            action: `substitution.${status}`,
            entityName: "substitution",
            entityId: x.subId,
            oldValue: { status: x.status, substituteStaffId: x.substituteId },
            newValue: { status, substituteStaffId: null },
          },
          tx,
        );
      }
      return changed;
    }),
  );
  if (refused(res)) return res;
  const one = res.length === 1 ? res[0] : null;
  await tellNotNeeded(
    res.filter((x) => isTaken(x.status)),
    status === "not_held"
      ? one
        ? "The class is not held"
        : "The classes are not held"
      : `${res[0].teacherName ?? "The teacher"} takes ${one ? "it" : "them"}`,
  );
  if (status === "not_held") await tellStudents(res, false);
  else await tellStudents(res.filter((x) => x.status === "not_held"), true);
  refresh();
  const what = one ? nameOf(one) : `${res.length} classes`;
  back(
    formData,
    status === "not_held"
      ? `${what} ${one ? "is" : "are"} not held. The students are told.`
      : `${what}: no substitute needed.`,
  );
}

// ---- A teacher who is away without leave -------------------------------------------

/** Longest time away that can be entered at once. */
const MAX_DAYS = 180;

/** For a teacher away without leave, e.g. sent to a training: the ticked weekly classes need a substitute from one day to another. */
export async function requestCover(_prev: State, formData: FormData): Promise<State> {
  const { session, scope, notYours } = await requireBatchTask(SUBSTITUTION_TASK);
  const from = text(formData, "from");
  const to = text(formData, "to") || from;
  const now = nowIndia();
  if (!text(formData, "who")) return { error: "Choose who is away." };
  const teacherId = Number(text(formData, "who")) || null;
  if (!isValidIsoDate(from) || !isValidIsoDate(to)) return { error: "Choose the dates." };
  if (from < now.date) return { error: "Choose today or a later day." };
  if (to < from) return { error: "The last day is before the first day." };
  if (to > addDaysIso(from, MAX_DAYS)) return { error: `Enter at most ${MAX_DAYS} days at once.` };
  const ids = [...new Set(formData.getAll("slotId").map(Number))].filter((n) => n > 0);
  if (ids.length === 0) return { error: "Tick at least one class." };
  const reason = text(formData, "reason").slice(0, 100) || "Away";

  const [all, daysOff, stops] = await Promise.all([
    listClassesForCover({ today: now.date }),
    listOffSpans(from, to),
    loadClassStops({ from, to }),
  ]);
  const classes = all.filter((x) => ids.includes(x.slotId));
  if (classes.length !== ids.length || classes.some((x) => x.staffId !== teacherId)) {
    return { error: "One of these classes changed on the timetable. Reload the page." };
  }
  if (classes.some((x) => !batchInScope(scope, x.batchId))) return { error: notYours };
  const wanted: Array<{ slotId: number; date: string }> = [];
  let off: string | null = null;
  for (let date = from; date <= to; date = addDaysIso(date, 1)) {
    const today = classes.filter(
      (x) =>
        x.dayOfWeek === getIsoDayOfWeek(date) &&
        isDateWithinValidity(date, x.from, x.to) &&
        !isOver({ date, endTime: x.endTime }, now),
    );
    for (const x of today) {
      const why =
        offFor(daysOff, date, x.batchId) ??
        whyStopped(stops, date, { ...x, validFrom: x.from, validTo: x.to })?.title;
      if (why) off = why;
      else wanted.push({ slotId: x.slotId, date });
    }
  }
  if (wanted.length === 0) return { error: off ? `There are no classes then (${off}).` : "There are no classes left then." };

  const wasNotHeld = await listCovers({
    where: and(
      inArray(substitution.slotId, ids),
      gte(substitution.subDate, from),
      lte(substitution.subDate, to),
      inArray(substitution.status, [...COVER_NOT_HELD]),
    ),
    calledOff: true,
  });
  const opened: typeof wanted = [];
  for (const x of wanted) {
    if (await openCover({ ...x, teacherId, reason, userId: session.userId, reopenSettled: true })) opened.push(x);
  }
  if (opened.length === 0) return { error: "These classes are in the list already." };
  await tellStudents(
    wasNotHeld.filter((x) => opened.some((o) => o.slotId === x.slotId && o.date === x.date)),
    true,
  );
  refresh();
  const notice = `${plural(opened.length, "class needs", "classes need")} a substitute. Choose who takes ${opened.length === 1 ? "it" : "them"}.`;
  redirect(`${absencePath(teacherId)}?${new URLSearchParams({ notice })}`);
}
