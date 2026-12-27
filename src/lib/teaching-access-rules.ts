/**
 * Pure rules for "may this person act on this course offering?".
 *
 * A teacher may act on an offering they teach: they coordinate it or are an
 * active member of its faculty. For attendance only, they may also act on one
 * timetable slot they teach (the slot's own teacher) or cover on that date (an
 * assigned or accepted substitute). Holders of the matching "any" permission
 * (and Super Admin, through hasPermission) may act on every offering.
 */

/** Substitution statuses under which the substitute is the class's teacher for that date. */
export const COVERING_SUBSTITUTION_STATUSES = ["assigned", "accepted"] as const;

export type TeachingAccessFacts = {
  /** Holds the "any offering" permission for this action (or is Super Admin). */
  hasAnyPermission: boolean;
  /** The actor's staff record, if any. */
  staffId: number | null;
  /** The actor coordinates the offering or is active offering faculty. */
  teachesOffering: boolean;
  /** Attendance only: the actor teaches or covers this slot on this date. */
  coversSlot?: boolean;
};

export function decideTeachingAccess(facts: TeachingAccessFacts): boolean {
  if (facts.hasAnyPermission) return true;
  if (facts.staffId == null) return false;
  return facts.teachesOffering || facts.coversSlot === true;
}

export type SlotCoverFacts = {
  staffId: number;
  slotStaffId: number | null;
  slotOfferingId: number;
  offeringId: number;
  /** Substitute for this slot on the session date, and that row's status. */
  substitute: { staffId: number | null; status: string } | null;
};

/** Whether a staff member teaches or covers a slot of this offering on the date in question. */
export function staffCoversSlot(facts: SlotCoverFacts): boolean {
  if (facts.slotOfferingId !== facts.offeringId) return false;
  if (facts.slotStaffId != null && facts.slotStaffId === facts.staffId) return true;
  const sub = facts.substitute;
  return Boolean(
    sub &&
      sub.staffId === facts.staffId &&
      (COVERING_SUBSTITUTION_STATUSES as readonly string[]).includes(sub.status),
  );
}

/** Scope of offerings an actor may act on: all, or a fixed set. */
export type TeachingScope =
  | { all: true; staffId: number | null }
  | { all: false; staffId: number | null; offeringIds: ReadonlySet<number> };

export function scopeIncludes(scope: TeachingScope, offeringId: number): boolean {
  return scope.all || scope.offeringIds.has(offeringId);
}

/** Every enrollment being saved must be on the class roster (or already in the register). */
export function findEnrollmentsOutsideRoster(
  requested: readonly number[],
  allowed: ReadonlySet<number>,
): number[] {
  return [...new Set(requested.filter((id) => !allowed.has(id)))];
}
