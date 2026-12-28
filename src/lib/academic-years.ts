import { and, count, countDistinct, eq, isNotNull, sql } from "drizzle-orm";

import { db } from "@/db";
import { academicYear, calendarEvent, courseOffering, enrollment, feeStructure, leaveEntitlement } from "@/db/schema";
import { isFeeSet } from "@/lib/fee-set";

import type { YearFacts, YearSpan } from "./academic-year-rules";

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

/** The numbers on the card of every academic year, by ayId. */
export async function loadYearFacts(years: readonly YearSpan[]): Promise<Map<number, YearFacts>> {
  const [students, offerings, staffRules, studentRules, holidays, fees] = await Promise.all([
    db.select({ ayId: enrollment.ayId, n: count() }).from(enrollment).where(eq(enrollment.status, "active")).groupBy(enrollment.ayId),
    db.select({ ayId: courseOffering.ayId, n: count() }).from(courseOffering).where(eq(courseOffering.isActive, 1)).groupBy(courseOffering.ayId),
    db
      .select({ ayId: leaveEntitlement.ayId, n: count() })
      .from(leaveEntitlement)
      .where(and(eq(leaveEntitlement.isActive, 1), isNotNull(leaveEntitlement.designationId)))
      .groupBy(leaveEntitlement.ayId),
    db
      .select({ ayId: leaveEntitlement.ayId, n: count() })
      .from(leaveEntitlement)
      .where(and(eq(leaveEntitlement.isActive, 1), isNotNull(leaveEntitlement.programmeId), isNotNull(leaveEntitlement.yearNo)))
      .groupBy(leaveEntitlement.ayId),
    db
      .select({ ayId: calendarEvent.ayId, n: count() })
      .from(calendarEvent)
      .where(and(eq(calendarEvent.isHoliday, 1), eq(calendarEvent.isActive, 1)))
      .groupBy(calendarEvent.ayId),
    db
      .select({ ayId: feeStructure.ayId, n: countDistinct(sql`concat(${feeStructure.programmeId}, ':', ${feeStructure.yearNo})`) })
      .from(feeStructure)
      .where(isFeeSet())
      .groupBy(feeStructure.ayId),
  ]);
  const of = (rows: Array<{ ayId: number | null; n: number }>, ayId: number) => Number(rows.find((r) => r.ayId === ayId)?.n ?? 0);
  return new Map(
    years.map(({ ayId }) => [
      ayId,
      {
        students: of(students, ayId),
        classOfferings: of(offerings, ayId),
        fees: of(fees, ayId),
        staffLeaveRules: of(staffRules, ayId),
        studentLeaveRules: of(studentRules, ayId),
        holidays: of(holidays, ayId),
      },
    ]),
  );
}
