/**
 * Days without classes: calendar entries (for the whole college or some
 * batches) and exams ticked "No classes during this exam" (for their batch).
 * Everything that plans, shows or covers classes asks here.
 */
import { and, eq, gte, inArray, isNull, lte, notInArray, or } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { calendarEvent, calendarEventBatch, calendarEventOption, exam, examOption } from "@/db/schema";
import { offFor, staffAreOff, type OffSpan } from "@/lib/academic-calendar-rules";
import { isPendingMigration } from "@/lib/db-errors";
import { EXAM_NOT_ON } from "@/lib/exam-rules";
import { listIsoDatesBetween } from "@/lib/timetable-rules";

type Exec = typeof db | Tx;

/** Until migration 60 is applied its tables are simply empty. */
export async function orNone<T>(read: PromiseLike<T[]>): Promise<T[]> {
  try {
    return await read;
  } catch (e) {
    if (isPendingMigration(e)) return [];
    throw e;
  }
}

/** The batches each entry is for; an entry that isn't here is for the whole college. */
export async function eventBatches(eventIds: readonly number[], exec: Exec = db): Promise<Map<number, number[]>> {
  const out = new Map<number, number[]>();
  if (eventIds.length === 0) return out;
  const rows = await orNone(
    exec.select().from(calendarEventBatch).where(inArray(calendarEventBatch.eventId, [...eventIds])),
  );
  for (const x of rows) out.set(x.eventId, [...(out.get(x.eventId) ?? []), x.batchId]);
  return out;
}

/** The vacations during which the staff are off too. */
export async function eventsWithStaffOff(eventIds: readonly number[], exec: Exec = db): Promise<Set<number>> {
  if (eventIds.length === 0) return new Set();
  const rows = await orNone(
    exec
      .select({ eventId: calendarEventOption.eventId })
      .from(calendarEventOption)
      .where(and(inArray(calendarEventOption.eventId, [...eventIds]), eq(calendarEventOption.staffOff, 1))),
  );
  return new Set(rows.map((x) => x.eventId));
}

/** Everything that stops classes between two dates, for whom, and whether the staff are off too. */
export async function listOffSpans(from: string, to: string, exec: Exec = db): Promise<OffSpan[]> {
  const [events, exams] = await Promise.all([
    exec
      .select({
        eventId: calendarEvent.eventId,
        title: calendarEvent.title,
        eventType: calendarEvent.eventType,
        startDate: calendarEvent.startDate,
        endDate: calendarEvent.endDate,
      })
      .from(calendarEvent)
      .where(
        and(
          eq(calendarEvent.isHoliday, 1),
          eq(calendarEvent.isActive, 1),
          lte(calendarEvent.startDate, to),
          or(gte(calendarEvent.endDate, from), and(isNull(calendarEvent.endDate), gte(calendarEvent.startDate, from))),
        ),
      )
      .orderBy(calendarEvent.startDate, calendarEvent.eventId),
    orNone(
      exec
        .select({ examId: exam.examId, title: exam.name, startDate: exam.startDate, endDate: exam.endDate, batchId: exam.batchId })
        .from(exam)
        .innerJoin(examOption, eq(examOption.examId, exam.examId))
        .where(
          and(eq(examOption.noClasses, 1), notInArray(exam.status, [...EXAM_NOT_ON]), lte(exam.startDate, to), gte(exam.endDate, from)),
        )
        .orderBy(exam.startDate, exam.examId),
    ),
  ]);
  const ids = events.map((e) => e.eventId);
  const [batches, staffOff] = await Promise.all([eventBatches(ids, exec), eventsWithStaffOff(ids, exec)]);
  return [
    ...events.map((e): OffSpan => {
      const batchIds = batches.get(e.eventId) ?? null;
      return {
        title: e.title,
        from: e.startDate!,
        to: e.endDate ?? e.startDate!,
        batchIds,
        staffOff: staffAreOff({ eventType: e.eventType, noClasses: true, batchIds, staffOff: staffOff.has(e.eventId) }),
      };
    }),
    ...exams.map((x): OffSpan => ({ examId: x.examId, title: x.title, from: x.startDate!, to: x.endDate!, batchIds: [x.batchId], staffOff: false })),
  ];
}

/** Why a batch has no classes on a day, or null. Without a batch: only what is for the whole college. */
export async function whyNoClasses(date: string, batchId: number | null): Promise<string | null> {
  return offFor(await listOffSpans(date, date), date, batchId);
}

/** The days between two dates without classes for a batch, or ("staff") on which the staff are off: date → title. */
export async function daysOffBetween(from: string, to: string, who: "staff" | { batchId: number }): Promise<Map<string, string>> {
  const spans = (await listOffSpans(from, to)).filter((x) => who !== "staff" || x.staffOff);
  const out = new Map<string, string>();
  for (const d of listIsoDatesBetween(from, to)) {
    const title = offFor(spans, d, who === "staff" ? null : who.batchId);
    if (title) out.set(d, title);
  }
  return out;
}
