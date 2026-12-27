"use server";

import type { ClassRow } from "@/components/attendance/student-classes";
import { ATTENDANCE_REPORT } from "@/lib/attendance-day";
import { requireAnyPermission } from "@/lib/auth";
import { isValidIsoDate } from "@/lib/leave-rules";
import { loadStudentDay } from "@/lib/student-attendance";

/** The classes behind one box of the register, with what this person may change. */
export async function openDayAction(p: { enrollmentId: number; date: string; offeringId: number | null }): Promise<ClassRow[] | null> {
  const session = await requireAnyPermission([...ATTENDANCE_REPORT]);
  const id = (n: unknown) => Number.isInteger(n) && Number(n) > 0;
  if (!id(p?.enrollmentId) || !isValidIsoDate(String(p.date)) || !(p.offeringId === null || id(p.offeringId))) return null;
  return loadStudentDay(session, { enrollmentId: p.enrollmentId, date: p.date, offeringId: p.offeringId });
}
