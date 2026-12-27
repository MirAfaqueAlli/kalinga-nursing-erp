"use server";

import { and, eq } from "drizzle-orm";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { withTransaction, type Tx } from "@/db";
import { calendarEvent, calendarEventBatch, calendarEventOption } from "@/db/schema";
import {
  afterDaysChanged,
  cancelCoversOn,
  listCalendarBatches,
  listYearSpans,
  tellAboutCalendar,
  type CancelledCover,
} from "@/lib/academic-calendar";
import { isSameEvent, placeEvent, spanToReopen, staffAreOff, stopsClasses } from "@/lib/academic-calendar-rules";
import { recordAudit } from "@/lib/audit";
import { followDuties } from "@/lib/class-cover";
import { requirePermission } from "@/lib/auth";
import { eventBatches, eventsWithStaffOff } from "@/lib/days-off";
import { isPendingMigration } from "@/lib/db-errors";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { getMaster } from "@/lib/masters";

const HOME = "/academics/calendar";
const PENDING = "The database change for batches and vacations (60) has not been run yet.";

type Result = { error: string } | null;
type EventRow = typeof calendarEvent.$inferSelect;
/** An entry with the batches it is for (null: the whole college) and whether the staff are off. */
type Entry = {
  title: string;
  type: string | null;
  startDate: string;
  endDate: string;
  note: string | null;
  noClasses: boolean;
  staffOff: boolean;
  batchIds: number[] | null;
  isActive: boolean;
};

/** Back to the same month or year, with a message. */
function back(formData: FormData, kind: "notice" | "error", message: string): never {
  const raw = String(formData.get("returnTo") ?? "");
  const url = new URL(raw === HOME || raw.startsWith(`${HOME}?`) ? raw : HOME, "http://erp.local");
  url.searchParams.delete("notice");
  url.searchParams.delete("error");
  url.searchParams.set(kind, message);
  redirect(`${url.pathname}${url.search}`);
}

function refresh() {
  for (const p of ["", "/calendar", "/timetable", "/substitutions", "/my-classes", "/student-timetable"]) {
    revalidatePath(`/academics${p}`);
  }
  revalidatePath("/staff/calendar");
  revalidatePath("/staff/attendance");
  revalidatePath("/dashboard");
  revalidatePath("/core");
}

const fieldsSchema = z.object({
  title: z.string().trim().min(1, "Enter a title.").max(255, "The title is too long."),
  startDate: z.string().trim().min(1, "Enter the first day."),
  endDate: z.string().trim(),
  note: z.string().trim().max(500, "The note is too long."),
});

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
const daysOf = (e: Entry) => ({ from: e.startDate, to: e.endDate, batchIds: e.batchIds });
const when = (x: { startDate: string; endDate: string }) =>
  x.endDate > x.startDate
    ? `${formatIndiaDate(x.startDate)} to ${formatIndiaDate(x.endDate)}`
    : formatIndiaDate(x.startDate);
const sameBatches = (a: number[] | null, b: number[] | null) =>
  JSON.stringify(a && [...a].sort()) === JSON.stringify(b && [...b].sort());

async function readEntry(tx: Tx, e: EventRow): Promise<Entry> {
  const [batches, off] = await Promise.all([eventBatches([e.eventId], tx), eventsWithStaffOff([e.eventId], tx)]);
  const batchIds = batches.get(e.eventId) ?? null;
  const noClasses = e.isHoliday === 1;
  return {
    title: e.title,
    type: e.eventType,
    startDate: e.startDate ?? "",
    endDate: e.endDate ?? e.startDate ?? "",
    note: e.description,
    noClasses,
    staffOff: staffAreOff({ eventType: e.eventType, noClasses, batchIds, staffOff: off.has(e.eventId) }),
    batchIds,
    isActive: e.isActive === 1,
  };
}

/** Tells the people concerned when that was ticked, and says so. */
async function tell(
  formData: FormData,
  kind: "added" | "changed" | "cancelled",
  before: Entry | null,
  after: Entry,
  except: number,
  names: ReadonlyMap<number, string>,
): Promise<string> {
  if (formData.get("tell") !== "1" || after.endDate < todayKolkataIso()) return "";
  const who = after.batchIds ? ` for ${after.batchIds.map((id) => names.get(id) ?? "a batch").join(", ")}` : "";
  const classes = after.noClasses
    ? kind === "cancelled"
      ? `Classes are held as usual${who}.`
      : `No classes${who}.`
    : who
      ? `This is${who}.`
      : "Classes as usual.";
  const n = await tellAboutCalendar({
    kind,
    title: `${kind === "added" ? "" : kind === "changed" ? "Changed: " : "Cancelled: "}${after.title}, ${when(after)}`,
    body: [classes, after.note].filter(Boolean).join(" "),
    month: after.startDate.slice(0, 7),
    // Who was concerned before a change hears of it too.
    batchIds:
      after.batchIds && (!before || before.batchIds)
        ? [...new Set([...after.batchIds, ...(before?.batchIds ?? [])])]
        : null,
    except,
  });
  return n > 0 ? ` ${plural(n, "person", "people")} told.` : " There was nobody to tell.";
}

/** Adds an entry, or changes one (`id`). The academic year follows from the dates. */
export async function saveCalendarEvent(_prev: Result, formData: FormData): Promise<Result> {
  const session = await requirePermission("academics.calendar.edit");
  const text = (name: string) => String(formData.get(name) ?? "");
  const parsed = fieldsSchema.safeParse({
    title: text("title"),
    startDate: text("startDate"),
    endDate: text("endDate"),
    note: text("note"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the details." };
  const d = { ...parsed.data, endDate: parsed.data.endDate || parsed.data.startDate };
  const today = todayKolkataIso();

  const eventId = text("id") ? Number(text("id")) : null;
  const typeId = Number(text("eventTypeId"));
  const [years, types, open] = await Promise.all([
    listYearSpans(),
    getMaster("calendar_event_type", { includeInactive: true }),
    listCalendarBatches(),
  ]);
  const type = types.find((t) => t.valueId === typeId);
  if (!type) return { error: "Choose the kind of entry." };
  const placed = placeEvent(d, years, today);
  if (placed.error !== undefined) return { error: placed.error };
  const noClasses = stopsClasses(type.code, formData.get("noClasses") === "1");
  const batchIds =
    formData.get("forWhom") === "some" ? [...new Set(formData.getAll("batchId").map(Number))].filter(Number.isInteger) : null;
  if (batchIds?.length === 0) return { error: "Choose at least one batch." };
  const staffOff = type.code === "vacation" && noClasses && !batchIds && formData.get("staffOff") === "1";

  let result;
  try {
    result = await withTransaction(async (tx) => {
      let before: Entry | null = null;
      let old: EventRow | undefined;
      if (eventId !== null) {
        [old] = await tx.select().from(calendarEvent).where(eq(calendarEvent.eventId, eventId)).for("update");
        if (!old) return { error: "This entry was not found." };
        const year = years.find((y) => y.ayId === old!.ayId);
        if (year?.endDate && year.endDate < today) {
          return { error: `${year.label} is over, so its calendar can't be changed.` };
        }
        before = await readEntry(tx, old);
      }
      if (!type.isActive && type.valueId !== old?.eventTypeId) return { error: "Choose the kind of entry." };
      if (batchIds?.some((id) => !open.some((b) => b.batchId === id) && !before?.batchIds?.includes(id))) {
        return { error: "One of these batches has passed out or is switched off. Reload the page." };
      }
      const same = await tx
        .select()
        .from(calendarEvent)
        .where(and(eq(calendarEvent.startDate, d.startDate), eq(calendarEvent.isActive, 1)));
      const twins = same.filter((x) => x.eventId !== eventId && isSameEvent(x, d));
      const theirs = await eventBatches(twins.map((x) => x.eventId), tx);
      // The same title on the same days may stand there once for each group of batches.
      if (
        twins.some((x) => {
          const other = theirs.get(x.eventId);
          return !other || !batchIds || other.some((id) => batchIds.includes(id));
        })
      ) {
        return { error: `${d.title} is already on the calendar for these days.` };
      }

      const values = {
        ayId: placed.ayId,
        title: d.title,
        eventType: type.code,
        eventTypeId: type.valueId,
        startDate: d.startDate,
        endDate: d.endDate,
        description: d.note || null,
        isHoliday: noClasses ? 1 : 0,
      };
      let id = eventId;
      if (id !== null) {
        await tx.update(calendarEvent).set(values).where(eq(calendarEvent.eventId, id));
      } else {
        const [res] = await tx.insert(calendarEvent).values({ ...values, isActive: 1, createdBy: session.userId });
        id = Number(res.insertId);
      }
      if (!sameBatches(before?.batchIds ?? null, batchIds)) {
        await tx.delete(calendarEventBatch).where(eq(calendarEventBatch.eventId, id));
        if (batchIds) await tx.insert(calendarEventBatch).values(batchIds.map((batchId) => ({ eventId: id!, batchId })));
      }
      const wasOff = before !== null && (await eventsWithStaffOff([id], tx)).has(id);
      if (staffOff !== wasOff) {
        await tx
          .insert(calendarEventOption)
          .values({ eventId: id, staffOff: staffOff ? 1 : 0 })
          .onDuplicateKeyUpdate({ set: { staffOff: staffOff ? 1 : 0 } });
      }
      const [row] = await tx.select().from(calendarEvent).where(eq(calendarEvent.eventId, id));
      const after = await readEntry(tx, row);
      const covers = after.isActive && after.noClasses ? await cancelCoversOn(tx, daysOf(after), today) : [];
      await recordAudit(
        {
          userId: session.userId,
          action: before ? "calendar_event.update" : "calendar_event.create",
          entityName: "calendar_event",
          entityId: id,
          ...(before ? { oldValue: before } : {}),
          newValue: { ...after, ...(covers.length > 0 ? { coversCancelled: covers.map((c) => c.subId) } : {}) },
        },
        tx,
      );
      return { before, after, covers };
    });
  } catch (e) {
    if (isPendingMigration(e)) return { error: PENDING };
    throw e;
  }
  if ("error" in result) return { error: result.error! };

  const { before, after, covers } = result;
  const was = before?.isActive ? before : null;
  const moved =
    !was ||
    was.startDate !== after.startDate ||
    was.endDate !== after.endDate ||
    !sameBatches(was.batchIds, after.batchIds);
  const stopsNow = after.isActive && after.noClasses;
  const offNow = after.isActive && after.staffOff;
  const more = await afterDaysChanged({
    covers: [{ title: after.title, list: covers }],
    stopped: stopsNow && (moved || !was?.noClasses) ? [daysOf(after)] : [],
    reopened: was && (moved || !stopsNow) ? spanToReopen(was, today) : null,
    staffDays:
      offNow !== (was?.staffOff ?? false) || (offNow && moved)
        ? [...(offNow ? [daysOf(after)] : []), ...(was?.staffOff ? [daysOf(was)] : [])]
        : [],
    checkPapers: true,
    userId: session.userId,
  });
  // Classes that are back may have their teacher at the hospital or on exam duty.
  await followDuties(session.userId);
  const names = new Map(open.map((b) => [b.batchId, b.name]));
  const told = after.isActive
    ? await tell(formData, before ? "changed" : "added", before, after, session.userId, names)
    : "";

  refresh();
  back(formData, "notice", `${after.title} ${before ? "saved" : "added"}.${more}${told}`);
}

/** Adds the holidays that were ticked. */
export async function addHolidays(_prev: Result, formData: FormData): Promise<Result> {
  const session = await requirePermission("academics.calendar.edit");
  const col = (name: string) => formData.getAll(name).map((v) => String(v).trim());
  const [titles, starts, ends] = [col("title"), col("startDate"), col("endDate")];
  const rows = titles.map((title, i) => ({ title, startDate: starts[i] ?? "", endDate: ends[i] || starts[i] || "" }));
  if (rows.length === 0) return { error: "Tick at least one holiday." };
  if (rows.length > 60) return { error: "Add at most 60 holidays at a time." };

  const today = todayKolkataIso();
  const [years, types] = await Promise.all([
    listYearSpans(),
    getMaster("calendar_event_type", { includeInactive: true }),
  ]);
  const type = types.find((t) => t.code === "holiday");
  if (!type) return { error: "The kind Holiday is missing under Masters." };

  const placed: Array<{ title: string; startDate: string; endDate: string; ayId: number }> = [];
  for (const x of rows) {
    if (!x.title) return { error: x.startDate ? `Enter the name of the holiday on ${formatIndiaDate(x.startDate)}.` : "Enter the name of the holiday." };
    if (x.title.length > 255) return { error: "A holiday's name is too long." };
    if (!x.startDate) return { error: `${x.title}: enter the first day.` };
    const at = placeEvent(x, years, today);
    if (at.error !== undefined) return { error: `${x.title}: ${at.error}` };
    if (placed.some((p) => isSameEvent(p, x))) return { error: `${x.title} is in the list twice.` };
    placed.push({ ...x, ayId: at.ayId });
  }
  const days = placed.map((p) => ({ from: p.startDate, to: p.endDate, batchIds: null }));

  const result = await withTransaction(async (tx) => {
    const existing = await tx.select().from(calendarEvent).where(eq(calendarEvent.isActive, 1));
    const twice = placed.find((p) => existing.some((x) => isSameEvent(x, p)));
    if (twice) return { error: `${twice.title} is already on the calendar for that day.` };
    const covers: Array<{ title: string; list: CancelledCover[] }> = [];
    for (const [i, p] of placed.entries()) {
      const [res] = await tx.insert(calendarEvent).values({
        ayId: p.ayId,
        title: p.title,
        eventType: type.code,
        eventTypeId: type.valueId,
        startDate: p.startDate,
        endDate: p.endDate,
        isHoliday: 1,
        isActive: 1,
        createdBy: session.userId,
      });
      const list = await cancelCoversOn(tx, days[i], today);
      covers.push({ title: p.title, list });
      await recordAudit(
        {
          userId: session.userId,
          action: "calendar_event.create",
          entityName: "calendar_event",
          entityId: Number(res.insertId),
          newValue: {
            title: p.title,
            type: type.code,
            startDate: p.startDate,
            endDate: p.endDate,
            noClasses: true,
            isActive: true,
            ...(list.length > 0 ? { coversCancelled: list.map((c) => c.subId) } : {}),
          },
        },
        tx,
      );
    }
    return { covers };
  });
  if ("error" in result) return { error: result.error! };

  const more = await afterDaysChanged({
    covers: result.covers,
    stopped: days,
    reopened: null,
    staffDays: days,
    checkPapers: true,
    userId: session.userId,
  });
  // One message for all of them, not one each.
  const ahead = placed.filter((p) => p.endDate >= today).sort((x, y) => x.startDate.localeCompare(y.startDate));
  let told = "";
  if (formData.get("tell") === "1" && ahead.length > 0) {
    const n = await tellAboutCalendar({
      kind: "added",
      title: ahead.length === 1 ? `${ahead[0].title}, ${when(ahead[0])}` : `${ahead.length} holidays on the calendar`,
      body:
        ahead.length === 1
          ? "No classes."
          : `${ahead.slice(0, 4).map((p) => `${p.title} ${when(p)}`).join(", ")}${ahead.length > 4 ? ` and ${ahead.length - 4} more` : ""}.`,
      month: ahead[0].startDate.slice(0, 7),
      batchIds: null,
      except: session.userId,
    });
    told = n > 0 ? ` ${plural(n, "person", "people")} told.` : " There was nobody to tell.";
  }
  refresh();
  back(formData, "notice", `${plural(placed.length, "holiday")} added.${more}${told}`);
}

export async function toggleCalendarEventActive(formData: FormData): Promise<void> {
  const session = await requirePermission("academics.calendar.edit");
  const eventId = Number(formData.get("id"));
  const on = Number(formData.get("nextActive")) === 1;
  const today = todayKolkataIso();
  const [years, open] = await Promise.all([listYearSpans(), listCalendarBatches()]);

  const result = await withTransaction(async (tx) => {
    const [row] = Number.isInteger(eventId)
      ? await tx.select().from(calendarEvent).where(eq(calendarEvent.eventId, eventId)).for("update")
      : [];
    if (!row) return { error: "This entry was not found." };
    if ((row.isActive === 1) === on) return { error: `${row.title} is already switched ${on ? "on" : "off"}.` };
    const year = years.find((y) => y.ayId === row.ayId);
    if (year?.endDate && year.endDate < today) {
      return { error: `${year.label} is over, so its calendar can't be changed.` };
    }
    const e = await readEntry(tx, row);
    let covers: CancelledCover[] = [];
    if (on) {
      // Old entries can have wrong dates: they must be put right first.
      const placed = placeEvent(e, years, today);
      if (placed.error !== undefined) return { error: `Edit ${e.title} first. ${placed.error}` };
      const same = await tx
        .select()
        .from(calendarEvent)
        .where(and(eq(calendarEvent.startDate, e.startDate), eq(calendarEvent.isActive, 1)));
      const twins = same.filter((x) => isSameEvent(x, e));
      const theirs = await eventBatches(twins.map((x) => x.eventId), tx);
      if (twins.some((x) => !e.batchIds || !theirs.get(x.eventId) || theirs.get(x.eventId)!.some((id) => e.batchIds!.includes(id)))) {
        return { error: `${e.title} is already on the calendar for these days.` };
      }
      if (e.noClasses) covers = await cancelCoversOn(tx, daysOf(e), today);
    }
    await tx.update(calendarEvent).set({ isActive: on ? 1 : 0 }).where(eq(calendarEvent.eventId, eventId));
    await recordAudit(
      {
        userId: session.userId,
        action: on ? "calendar_event.activate" : "calendar_event.deactivate",
        entityName: "calendar_event",
        entityId: eventId,
        oldValue: { isActive: !on },
        newValue: { isActive: on, ...(covers.length > 0 ? { coversCancelled: covers.map((c) => c.subId) } : {}) },
      },
      tx,
    );
    return { e, covers };
  });
  if ("error" in result) back(formData, "error", result.error!);

  const { e, covers } = result;
  const more = await afterDaysChanged({
    covers: [{ title: e.title, list: covers }],
    stopped: on && e.noClasses ? [daysOf(e)] : [],
    reopened: on ? null : spanToReopen(e, today),
    staffDays: e.staffOff ? [daysOf(e)] : [],
    checkPapers: true,
    userId: session.userId,
  });
  // Classes that are back may have their teacher at the hospital or on exam duty.
  await followDuties(session.userId);
  const names = new Map(open.map((b) => [b.batchId, b.name]));
  const told = await tell(formData, on ? "added" : "cancelled", null, e, session.userId, names);
  refresh();
  back(formData, "notice", `${e.title} switched ${on ? "on" : "off"}.${more}${told}`);
}
