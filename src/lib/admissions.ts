/**
 * Admission-flow database helpers shared by the application page and the
 * admit action. Pure rules live in admission-rules.ts.
 */
import { and, eq, ne, sql } from "drizzle-orm";

import { db, type Tx } from "@/db";
import {
  admissionApplication,
  applicationDocument,
  feeStructure,
  masterType,
  masterValue,
  paymentPlan,
} from "@/db/schema";
import {
  checkDocumentReadiness,
  isSameApplicant,
  DEFAULT_REQUIRED_DOCS,
  resolveRequiredDocs,
  type DocReadiness,
  type DocRequirement,
} from "@/lib/admission-rules";
import { isFeeSet } from "@/lib/fee-set";
import { getSetting } from "@/lib/settings";

type Runner = Tx | typeof db;

/**
 * Fresh admissions to a programme in one academic year: students
 * whose first-ever enrollment is Year 1 of that programme in that year and has
 * not been dropped. Seniors and Year 1 repeaters don't count.
 */
export async function countFreshAdmissions(
  programmeId: number,
  ayId: number,
  runner: Runner = db,
): Promise<number> {
  const [rows] = await runner.execute(sql`
    SELECT COUNT(*) AS n
    FROM enrollment e
    JOIN batch b ON b.batch_id = e.batch_id
    WHERE b.programme_id = ${programmeId}
      AND e.ay_id = ${ayId}
      AND e.year_no = 1
      AND e.status <> 'dropped'
      AND NOT EXISTS (
        SELECT 1 FROM enrollment p
        WHERE p.student_id = e.student_id AND p.enrollment_id < e.enrollment_id
      )
  `);
  const first = (rows as unknown as Array<{ n: number | string }>)[0];
  return Number(first?.n ?? 0);
}

export async function getRequiredDocs(programmeId: number): Promise<DocRequirement[]> {
  const config = await getSetting<unknown>(
    "admissions.required_documents_by_programme",
    DEFAULT_REQUIRED_DOCS,
  );
  return resolveRequiredDocs(config, programmeId);
}

/** Document readiness for an application, with requirement codes resolved to labels. */
export async function getApplicationDocReadiness(
  applicationId: number,
  programmeId: number,
  runner: Runner = db,
): Promise<DocReadiness & { labelOf: (code: string) => string; requirements: DocRequirement[] }> {
  const [requirements, docs, types] = await Promise.all([
    getRequiredDocs(programmeId),
    runner
      .select({ verified: applicationDocument.verified, code: masterValue.code })
      .from(applicationDocument)
      .leftJoin(masterValue, eq(masterValue.valueId, applicationDocument.docTypeId))
      .where(
        and(
          eq(applicationDocument.applicationId, applicationId),
          eq(applicationDocument.isActive, 1),
        ),
      ),
    runner
      .select({ code: masterValue.code, label: masterValue.label })
      .from(masterValue)
      .innerJoin(masterType, eq(masterType.masterTypeId, masterValue.masterTypeId))
      .where(eq(masterType.code, "document_type")),
  ]);
  const labels = new Map(types.map((t) => [t.code, t.label]));
  const readiness = checkDocumentReadiness(
    requirements,
    docs.map((d) => ({ code: d.code ?? null, verified: d.verified === 1 })),
  );
  return {
    ...readiness,
    requirements,
    labelOf: (code: string) => labels.get(code) ?? code,
  };
}

/** True when a Year 1 fee and a payment plan exist, so admission can raise the first invoice. */
export async function hasYear1FeeSetup(
  programmeId: number,
  ayId: number,
  runner: Runner = db,
): Promise<boolean> {
  const [structures, plans] = await Promise.all([
    runner
      .select({ id: feeStructure.structureId })
      .from(feeStructure)
      .where(
        and(
          eq(feeStructure.programmeId, programmeId),
          eq(feeStructure.ayId, ayId),
          eq(feeStructure.yearNo, 1),
          isFeeSet(),
        ),
      )
      .limit(1),
    runner
      .select({ id: paymentPlan.planId })
      .from(paymentPlan)
      .where(eq(paymentPlan.isActive, 1))
      .limit(1),
  ]);
  return structures.length > 0 && plans.length > 0;
}

/**
 * An earlier, not-rejected application by the same person for the same
 * programme and year (same name and either the same DOB or the same phone).
 */
export async function findDuplicateApplication(
  programmeId: number,
  ayId: number,
  person: { name: string; dob: string | null; phone: string | null },
  runner: Runner = db,
): Promise<number | null> {
  const rows = await runner
    .select({
      applicationId: admissionApplication.applicationId,
      name: admissionApplication.applicantName,
      dob: admissionApplication.dob,
      phone: admissionApplication.phone,
    })
    .from(admissionApplication)
    .where(
      and(
        eq(admissionApplication.programmeId, programmeId),
        eq(admissionApplication.ayId, ayId),
        ne(admissionApplication.status, "rejected"),
      ),
    );
  return rows.find((a) => isSameApplicant(person, a))?.applicationId ?? null;
}
