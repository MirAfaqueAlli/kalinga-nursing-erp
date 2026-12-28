import { sql } from "drizzle-orm";

/**
 * The student's one number. It is unique in a batch, so a promotion moves it to the new
 * year's enrollment and leaves the old one empty: an earlier year takes it from there.
 * To show, in a query on `enrollment`; not for saving.
 */
export const rollNoShown = sql<string | null>`COALESCE(enrollment.roll_no, (
  SELECT later.roll_no FROM enrollment later
  WHERE later.student_id = enrollment.student_id AND later.batch_id = enrollment.batch_id AND later.roll_no IS NOT NULL
  ORDER BY later.enrollment_id DESC LIMIT 1
))`;

/**
 * The number to show beside a name, in a query on `student`: the latest roll no., and the
 * admission no. only for somebody who never had one.
 */
export const studentNo = sql<string>`COALESCE((
  SELECT own.roll_no FROM enrollment own
  WHERE own.student_id = student.student_id AND own.roll_no IS NOT NULL
  ORDER BY own.enrollment_id DESC LIMIT 1
), student.admission_no)`;
