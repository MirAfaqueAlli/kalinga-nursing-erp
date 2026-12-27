import { and, count, countDistinct, eq, isNotNull } from "drizzle-orm";

import { db } from "@/db";
import {
  academicYear,
  batch,
  calendarEvent,
  courseOffering,
  enrollment,
  feeStructure,
  leaveEntitlement,
  programme,
} from "@/db/schema";
import { isFeeSet } from "@/lib/fee-set";

import { previousYear, type YearFacts, type YearSpan } from "./academic-year-rules";

export * from "./academic-year-rules";

/** Every academic year, in the shape the rules use. */
export async function listYears(): Promise<(YearSpan & { institutionId: number })[]> {
  const rows = await db.select().from(academicYear);
  return rows.map((y) => ({
    ayId: y.ayId,
    institutionId: y.institutionId,
    label: y.label,
    startDate: y.startDate,
    endDate: y.endDate,
    isCurrent: y.isCurrent === 1,
  }));
}

/** The numbers and gaps for every academic year, keyed by ayId. */
export async function loadYearFacts(years: readonly YearSpan[]): Promise<Map<number, YearFacts>> {
  const [enrolled, offerings, staffRules, studentRules, holidays, fees, programmes, batches] =
    await Promise.all([
      db
        .select({ ayId: enrollment.ayId, batchId: enrollment.batchId, name: batch.name, n: count() })
        .from(enrollment)
        .innerJoin(batch, eq(batch.batchId, enrollment.batchId))
        .where(eq(enrollment.status, "active"))
        .groupBy(enrollment.ayId, enrollment.batchId, batch.name),
      db
        .select({ ayId: courseOffering.ayId, n: count() })
        .from(courseOffering)
        .where(eq(courseOffering.isActive, 1))
        .groupBy(courseOffering.ayId),
      db
        .select({ ayId: leaveEntitlement.ayId, n: count() })
        .from(leaveEntitlement)
        .where(and(eq(leaveEntitlement.isActive, 1), isNotNull(leaveEntitlement.designationId)))
        .groupBy(leaveEntitlement.ayId),
      db
        .select({ ayId: leaveEntitlement.ayId, n: count() })
        .from(leaveEntitlement)
        .where(
          and(
            eq(leaveEntitlement.isActive, 1),
            isNotNull(leaveEntitlement.programmeId),
            isNotNull(leaveEntitlement.yearNo),
          ),
        )
        .groupBy(leaveEntitlement.ayId),
      db
        .select({ ayId: calendarEvent.ayId, n: count() })
        .from(calendarEvent)
        .where(and(eq(calendarEvent.isHoliday, 1), eq(calendarEvent.isActive, 1)))
        .groupBy(calendarEvent.ayId),
      db
        .select({ ayId: feeStructure.ayId, programmeId: feeStructure.programmeId, n: countDistinct(feeStructure.structureId) })
        .from(feeStructure)
        .where(isFeeSet())
        .groupBy(feeStructure.ayId, feeStructure.programmeId),
      db
        .select({ programmeId: programme.programmeId, name: programme.name })
        .from(programme)
        .where(eq(programme.isActive, 1))
        .orderBy(programme.name),
      db
        .select({ programmeId: batch.programmeId, startYear: batch.startYear })
        .from(batch)
        .where(eq(batch.isActive, 1)),
    ]);

  const sumBy = (rows: Array<{ ayId: number | null; n: number }>) => {
    const m = new Map<number, number>();
    for (const r of rows) if (r.ayId != null) m.set(r.ayId, (m.get(r.ayId) ?? 0) + Number(r.n));
    return m;
  };
  const students = sumBy(enrolled);
  const offeringsBy = sumBy(offerings);
  const staffBy = sumBy(staffRules);
  const studentBy = sumBy(studentRules);
  const holidaysBy = sumBy(holidays);

  const out = new Map<number, YearFacts>();
  for (const y of years) {
    const prev = previousYear(years, y.ayId);
    const startYear = y.startDate ? Number(y.startDate.slice(0, 4)) : null;
    out.set(y.ayId, {
      ayId: y.ayId,
      students: students.get(y.ayId) ?? 0,
      classOfferings: offeringsBy.get(y.ayId) ?? 0,
      staffLeaveRules: staffBy.get(y.ayId) ?? 0,
      studentLeaveRules: studentBy.get(y.ayId) ?? 0,
      holidays: holidaysBy.get(y.ayId) ?? 0,
      programmesWithoutFees: programmes
        .filter((p) => !fees.some((f) => f.ayId === y.ayId && f.programmeId === p.programmeId))
        .map((p) => p.name),
      programmesWithoutNewBatch:
        startYear == null
          ? []
          : programmes
              .filter((p) => !batches.some((b) => b.programmeId === p.programmeId && Number(b.startYear) === startYear))
              .map((p) => p.name),
      batchesToPromote: prev
        ? enrolled
            .filter((e) => e.ayId === prev.ayId)
            .map((e) => ({ batchId: e.batchId, name: e.name, students: Number(e.n) }))
        : [],
      previousYear: prev ? { ayId: prev.ayId, label: prev.label } : null,
    });
  }
  return out;
}
