import { and, desc, eq, inArray, isNotNull, lte } from "drizzle-orm";

import { db, type Tx } from "@/db";
import { facultyProfile, staff, staffDocument, staffService } from "@/db/schema";
import { isPendingMigration } from "@/lib/db-errors";
import { addDaysIso, COUNCIL_REMINDER_DAYS } from "@/lib/staff-service-rules";

export * from "@/lib/staff-service-rules";

/**
 * Leaving details, council registration dates and staff documents (migration
 * 59). Until it is applied, reads return nothing and `ready` is false so pages
 * hide the fields.
 */
export type StaffService = {
  leftOn: string | null;
  leftReason: string | null;
  leftNote: string | null;
  councilValidTill: string | null;
};
export const NO_SERVICE: StaffService = { leftOn: null, leftReason: null, leftNote: null, councilValidTill: null };

async function tolerant<T>(p: Promise<T>): Promise<T | null> {
  try {
    return await p;
  } catch (e) {
    if (isPendingMigration(e)) return null;
    throw e;
  }
}

/** Everyone's service details, or one person's. */
export async function loadStaffService(staffId?: number): Promise<{ ready: boolean; of: Map<number, StaffService> }> {
  const rows = await tolerant(
    db
      .select({
        staffId: staffService.staffId,
        leftOn: staffService.leftOn,
        leftReason: staffService.leftReason,
        leftNote: staffService.leftNote,
        councilValidTill: staffService.councilValidTill,
      })
      .from(staffService)
      .where(staffId ? eq(staffService.staffId, staffId) : undefined),
  );
  return { ready: rows !== null, of: new Map((rows ?? []).map(({ staffId: id, ...x }) => [id, x])) };
}

export async function saveStaffService(tx: Tx, staffId: number, next: StaffService, actorUserId: number): Promise<void> {
  const values = { ...next, updatedBy: actorUserId };
  await tx.insert(staffService).values({ staffId, ...values }).onDuplicateKeyUpdate({ set: values });
}

/** Papers on a record, newest first; null before migration 59. */
export function listStaffDocuments(staffId: number) {
  return tolerant(
    db.select().from(staffDocument).where(eq(staffDocument.staffId, staffId)).orderBy(desc(staffDocument.docId)),
  );
}

/** Active staff whose council registration has ended or ends within the reminder time. */
export async function listCouncilDue(today: string, only: { deptIds?: ReadonlySet<number>; userId?: number } = {}) {
  if (only.deptIds && only.deptIds.size === 0) return [];
  const rows = await tolerant(
    db
      .select({ staffId: staff.staffId, validTill: staffService.councilValidTill })
      .from(staffService)
      .innerJoin(staff, eq(staffService.staffId, staff.staffId))
      .innerJoin(facultyProfile, eq(facultyProfile.staffId, staff.staffId))
      .where(
        and(
          eq(staff.status, "active"),
          inArray(staff.staffType, ["teaching", "clinical_instructor"]),
          isNotNull(facultyProfile.councilFacultyRegNo),
          lte(staffService.councilValidTill, addDaysIso(today, COUNCIL_REMINDER_DAYS)),
          only.deptIds ? inArray(staff.deptId, [...only.deptIds]) : undefined,
          only.userId ? eq(staff.userId, only.userId) : undefined,
        ),
      ),
  );
  return rows ?? [];
}
