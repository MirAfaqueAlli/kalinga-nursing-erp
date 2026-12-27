/**
 * Live DB audit for the admissions safety fixes (33) and document review (35).
 * (Merit lists were removed from the app; their tables from 34 stay unused.) Run after applying the migrations and `npm run db:seed`:
 *   npx tsx --env-file=.env.local src/scripts/verify-admissions.ts
 */
import { sql } from "drizzle-orm";

import { db } from "@/db";

async function rows<T>(q: ReturnType<typeof sql>): Promise<T[]> {
  const [r] = await db.execute(q);
  return r as unknown as T[];
}

async function main() {
  const problems: string[] = [];

  const uk = await rows<{ Key_name: string; Non_unique: number }>(
    sql`SHOW INDEX FROM student WHERE Key_name = 'uk_student_application'`,
  );
  if (uk.length === 0 || Number(uk[0].Non_unique) !== 0) {
    problems.push("student.uk_student_application unique key missing (apply 33_admission_safety.sql)");
  }

  for (const column of ["review_status", "replaces_doc_id"]) {
    const c = await rows<{ n: number }>(sql`
      SELECT COUNT(*) AS n FROM information_schema.columns
      WHERE table_schema = DATABASE() AND table_name = 'application_document' AND column_name = ${column}`);
    if (Number(c[0]?.n) !== 1) {
      problems.push(`application_document.${column} missing (apply 35_application_document_review.sql)`);
    }
  }

  const drift = await rows<{ n: number }>(sql`
    SELECT COUNT(*) AS n FROM information_schema.columns
    WHERE table_schema = DATABASE() AND table_name = 'application_document' AND column_name = 'review_status'`);
  if (Number(drift[0]?.n) === 1) {
    const bad = await rows<{ n: number }>(sql`
      SELECT COUNT(*) AS n FROM application_document
      WHERE (verified = 1 AND review_status <> 'verified') OR (verified = 0 AND review_status = 'verified')`);
    if (Number(bad[0]?.n) > 0) problems.push(`${bad[0].n} application documents disagree on verified vs review_status`);
  }

  const tpl = await rows<{ n: number }>(sql`
    SELECT COUNT(*) AS n FROM message_template WHERE code = 'application_document_reupload' AND is_active = 1`);
  if (Number(tpl[0]?.n) !== 1) problems.push("template application_document_reupload missing (run db:seed)");

  const meritPerms = await rows<{ code: string }>(
    sql`SELECT code FROM permission WHERE code LIKE 'student.merit.%'`,
  );
  if (meritPerms.length) problems.push(`merit permissions still present: ${meritPerms.map((p) => p.code).join(", ")}`);

  const approved = await rows<{ n: number }>(sql`
    SELECT COUNT(*) AS n FROM master_value v JOIN master_type t ON t.master_type_id = v.master_type_id
    WHERE t.code = 'application_status' AND v.code = 'approved'`);
  if (Number(approved[0]?.n) !== 1) problems.push("application_status 'approved' missing (run db:seed)");

  const setting = await rows<{ n: number }>(
    sql`SELECT COUNT(*) AS n FROM system_setting WHERE \`key\` = 'admissions.required_documents_by_programme'`,
  );
  if (Number(setting[0]?.n) !== 1) problems.push("setting admissions.required_documents_by_programme missing (run db:seed)");

  const dupStudents = await rows<{ application_id: number }>(sql`
    SELECT application_id FROM student WHERE application_id IS NOT NULL
    GROUP BY application_id HAVING COUNT(*) > 1`);
  if (dupStudents.length) problems.push(`applications with more than one student: ${dupStudents.map((d) => d.application_id).join(", ")}`);

  if (problems.length) {
    console.error("ADMISSIONS AUDIT FAILED:\n - " + problems.join("\n - "));
    process.exit(1);
  }
  console.log("ADMISSIONS AUDIT PASSED");
  process.exit(0);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
