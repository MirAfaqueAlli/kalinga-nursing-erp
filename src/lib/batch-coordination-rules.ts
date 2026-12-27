// Who may run a batch's day-to-day work. Pure: no database access.
//
// Each task has an "any" permission for every batch (held by the Principal,
// Vice-Principal or office), a ".coordinate" one that covers only the batches
// the user coordinates (`batch.coordinator_staff_id`) and, for some tasks, a
// ".department" one that covers the batches of departments the user heads
// (the batch's programme's department).

export const SECTION_COORDINATE = "student.section.coordinate";
export const TIMETABLE_COORDINATE = "academics.timetable.coordinate";
export const SUBSTITUTION_COORDINATE = "academics.substitution.coordinate";
export const PROMOTE_COORDINATE = "student.promote.coordinate";
export const TIMETABLE_DEPARTMENT = "academics.timetable.department";
export const SUBSTITUTION_DEPARTMENT = "academics.substitution.department";

export type BatchScope = {
  /** Every batch. */
  all: boolean;
  /** The user's staff record, if any. */
  staffId: number | null;
  /** Batches the user coordinates or whose department they head, and may act on (empty when `all`). */
  batchIds: ReadonlySet<number>;
  /** The scope includes department batches, so refusals should mention departments. */
  viaDepartment?: boolean;
};

export function buildBatchScope(params: {
  hasAny: boolean;
  hasOwn: boolean;
  staffId: number | null;
  coordinatedBatchIds: readonly number[];
  /** Holds the ".department" permission for this task. */
  hasDepartment?: boolean;
  /** Batches of the departments the user heads. */
  departmentBatchIds?: readonly number[];
}): BatchScope {
  if (params.hasAny) return { all: true, staffId: params.staffId, batchIds: new Set() };
  const ids = new Set<number>();
  if (params.hasOwn && params.staffId != null) for (const id of params.coordinatedBatchIds) ids.add(id);
  if (params.hasDepartment) for (const id of params.departmentBatchIds ?? []) ids.add(id);
  return { all: false, staffId: params.staffId, batchIds: ids, viaDepartment: params.hasDepartment === true };
}

export function batchInScope(scope: BatchScope, batchId: number | null | undefined): boolean {
  if (batchId == null) return false;
  return scope.all || scope.batchIds.has(batchId);
}

/** Whether the user may act on at least one batch. */
export function scopeHasAny(scope: BatchScope): boolean {
  return scope.all || scope.batchIds.size > 0;
}

export const NOT_YOUR_BATCH = "You can do this only for batches you coordinate.";
export const NOT_YOUR_BATCH_OR_DEPARTMENT =
  "You can do this only for batches you coordinate or that belong to departments you head.";

/** The refusal that fits the scope. */
export function notYourBatchMessage(scope: BatchScope): string {
  return scope.viaDepartment ? NOT_YOUR_BATCH_OR_DEPARTMENT : NOT_YOUR_BATCH;
}
