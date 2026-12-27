/**
 * Checks whether two inclusive YYYY-MM-DD date ranges `[startA, endA]` and
 * `[startB, endB]` overlap. If either range lacks start/end dates, returns false.
 */
export function datesOverlap(
  startA: string | null | undefined,
  endA: string | null | undefined,
  startB: string | null | undefined,
  endB: string | null | undefined,
): boolean {
  if (!startA || !endA || !startB || !endB) return false;
  return startA <= endB && startB <= endA;
}
