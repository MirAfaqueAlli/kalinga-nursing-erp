// Whose student records somebody may open. Pure: no database access.
//
// `student.profile.view` opens every student (Principal, office, accounts…).
// `student.profile.taught` is for teachers: a short card of the students in the
// batches they teach, and the full record of the batch they coordinate.
// `student.profile.contact` is for the Accountant: who every student is and how
// to reach the family, nothing more.

import { hasPermission } from "@/lib/auth/can";

export const STUDENT_VIEW = "student.profile.view";
export const STUDENT_TAUGHT = "student.profile.taught";
export const STUDENT_CONTACT = "student.profile.contact";
/** Any of them opens the Student Directory; what is in it follows `StudentAccess`. */
export const STUDENT_PAGES = [STUDENT_VIEW, STUDENT_TAUGHT, STUDENT_CONTACT] as const;

/** "full": the whole record. "contact": also parents, address and all guardians. "card": name, photo, roll no. and phone numbers. */
export type StudentLevel = "full" | "contact" | "card" | null;

export type StudentAccess = {
  /** Every student, in full. */
  all: boolean;
  /** Batches they coordinate. */
  full: ReadonlySet<number>;
  /** Batches they teach. */
  card: ReadonlySet<number>;
  /** Every student, but only who it is and how to reach the family. */
  contact?: boolean;
};

type Viewer = { isSuper: boolean; permissions: string[] };

/** A teacher and nothing more: sees only their own batches, here and in exams and overviews. */
export function isTeacherView(user: Viewer): boolean {
  return !user.isSuper && hasPermission(user, STUDENT_TAUGHT) && !hasPermission(user, STUDENT_VIEW);
}

export function levelInBatch(access: StudentAccess, batchId: number | null | undefined): StudentLevel {
  if (access.all) return "full";
  if (batchId != null && access.full.has(batchId)) return "full";
  if (access.contact) return "contact";
  return batchId != null && access.card.has(batchId) ? "card" : null;
}

/** The batches a teacher sees; null: every batch. */
export function seenBatchIds(access: StudentAccess): number[] | null {
  return access.all || access.contact ? null : [...new Set([...access.full, ...access.card])];
}

/** What a full record needs, for a file of a student: papers and health only with the full record. */
export function mayOpenStudentFile(level: StudentLevel, kind: "photo" | "paper"): boolean {
  return level === "full" || (level !== null && kind === "photo");
}
