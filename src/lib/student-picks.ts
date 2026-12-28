/** The students of a box where one is typed and chosen from a list. */
import { asc, eq, sql, type SQL } from "drizzle-orm";

import { db } from "@/db";
import { batch, enrollment, student } from "@/db/schema";
import { rollNoShown } from "@/lib/roll-no";
import { pickLabel, type StudentPick } from "@/lib/student-pick-rules";

export async function listStudentPicks(where: SQL | undefined): Promise<StudentPick[]> {
  const rows = await db
    .select({ studentId: student.studentId, name: student.name, admissionNo: student.admissionNo, rollNo: rollNoShown, batchName: batch.name })
    .from(student)
    .leftJoin(enrollment, eq(enrollment.enrollmentId, sql`(SELECT MAX(own.enrollment_id) FROM enrollment own WHERE own.student_id = student.student_id)`))
    .leftJoin(batch, eq(enrollment.batchId, batch.batchId))
    .where(where)
    .orderBy(asc(student.name));
  return rows.map((x) => ({ ...x, label: pickLabel(x) }));
}
