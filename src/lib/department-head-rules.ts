/**
 * Pure helpers for choosing a department head (HOD). Safe to import from
 * client components (no database access).
 */
export const HOD_ROLE_NAME = "HOD";

export type HeadCandidate = {
  userId: number;
  username: string;
  /** Staff name when a staff profile is linked, else the username. */
  displayName: string;
  designation: string | null;
  deptId: number | null;
  deptName: string | null;
  hasHodRole: boolean;
  /** Departments this person currently heads. */
  heads: { deptId: number; name: string }[];
};

export type HeadCandidateRow = {
  userId: number;
  username: string;
  staffName: string | null;
  designation: string | null;
  deptId: number | null;
  deptName: string | null;
  hasHodRole: boolean;
};

/** Merge raw rows (one per user) with the department → head map. Pure. */
export function buildHeadCandidates(
  rows: HeadCandidateRow[],
  departments: { deptId: number; name: string; headUserId: number | null }[],
): HeadCandidate[] {
  const byUser = new Map<number, HeadCandidate>();
  for (const r of rows) {
    const existing = byUser.get(r.userId);
    if (existing) {
      // Prefer the row carrying a staff profile; keep the HOD flag sticky.
      existing.hasHodRole ||= r.hasHodRole;
      if (!existing.deptId && r.deptId) {
        existing.displayName = r.staffName ?? existing.displayName;
        existing.designation = r.designation;
        existing.deptId = r.deptId;
        existing.deptName = r.deptName;
      }
      continue;
    }
    byUser.set(r.userId, {
      userId: r.userId,
      username: r.username,
      displayName: r.staffName?.trim() || r.username,
      designation: r.designation,
      deptId: r.deptId,
      deptName: r.deptName,
      hasHodRole: r.hasHodRole,
      heads: [],
    });
  }
  for (const d of departments) {
    if (d.headUserId == null) continue;
    byUser.get(d.headUserId)?.heads.push({ deptId: d.deptId, name: d.name });
  }
  return [...byUser.values()].sort((a, b) =>
    a.displayName.localeCompare(b.displayName, "en", { sensitivity: "base" }),
  );
}

/**
 * Order candidates for one department: its own staff first, then HOD-role
 * holders, then everyone else; alphabetical inside each group. Pure.
 */
export function rankCandidatesForDept(
  candidates: HeadCandidate[],
  deptId: number,
): { own: HeadCandidate[]; others: HeadCandidate[] } {
  const own = candidates.filter((c) => c.deptId === deptId);
  const others = candidates
    .filter((c) => c.deptId !== deptId)
    .sort((a, b) => Number(b.hasHodRole) - Number(a.hasHodRole));
  return { own, others };
}

/** Case-insensitive match on name, username, designation and department. Pure. */
export function matchesCandidate(c: HeadCandidate, query: string): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return [c.displayName, c.username, c.designation, c.deptName]
    .filter(Boolean)
    .some((v) => (v as string).toLowerCase().includes(q));
}

/** Two-letter initials for an avatar. Pure. */
export function initialsOf(name: string): string {
  const parts = name
    .replace(/[^\p{L}\p{N}\s&-]/gu, " ")
    .split(/[\s&-]+/)
    .filter((p) => p && !/^(of|and|the)$/i.test(p));
  if (parts.length === 0) return "?";
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}
