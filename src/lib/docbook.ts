import { asc, eq } from "drizzle-orm";
import type { ReactNode } from "react";

import { db } from "@/db";
import { academicYear, batch, enrollment, institution, programme } from "@/db/schema";
import { getDocbookSections } from "@/lib/docbook-registry";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import {
  getStudentLeaveLedgersByYear,
  type StudentYearLeaveLedger,
} from "@/lib/student-leave";
import { getStudent, type StudentProfileDTO } from "@/lib/students";

export type DocbookInstitutionInfo = {
  institutionId: number;
  name: string;
  councilRegNo: string | null;
  universityAffiliation: string | null;
  address: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  logoUrl: string | null;
};

export type DocbookRenderContext = {
  student: StudentProfileDTO;
  institution: DocbookInstitutionInfo;
  leaveLedgers: StudentYearLeaveLedger[];
  printedOnIndia: string;
  firstEnrollmentBatchYear: string | null;
};

export type DocbookSectionRenderer = {
  key: string;
  order: number;
  title: string;
  description: string;
  ownerChunk: string;
  render: (ctx: DocbookRenderContext) => Promise<ReactNode> | ReactNode;
};

const rendererRegistry = new Map<string, DocbookSectionRenderer>();

/**
 * Future chunks (C9 subject hours, C14 paper results & exam summary, C16 clinical)
 * register ordered JSX section renderers here so `/students/[id]/docbook` picks
 * them up automatically in order without modifying the core docbook page.
 */
export function registerDocbookSectionRenderer(def: DocbookSectionRenderer): void {
  rendererRegistry.set(def.key, def);
}

export function getDocbookSectionRenderers(): DocbookSectionRenderer[] {
  const registeredMeta = getDocbookSections();
  const orderMap = new Map(registeredMeta.map((m) => [m.key, m.order]));
  return [...rendererRegistry.values()].sort(
    (a, b) => (orderMap.get(a.key) ?? a.order) - (orderMap.get(b.key) ?? b.order),
  );
}

export async function loadDocbookRenderContext(
  studentId: number,
): Promise<DocbookRenderContext | null> {
  const profile = await getStudent(studentId);
  if (!profile) return null;

  const [instRows, leaveLedgers, batchYearRows] = await Promise.all([
    db.select().from(institution).limit(1),
    getStudentLeaveLedgersByYear(studentId),
    db
      .select({
        startYear: batch.startYear,
        endYear: batch.endYear,
        programmeName: programme.name,
        ayLabel: academicYear.label,
      })
      .from(enrollment)
      .innerJoin(batch, eq(enrollment.batchId, batch.batchId))
      .innerJoin(programme, eq(batch.programmeId, programme.programmeId))
      .innerJoin(academicYear, eq(enrollment.ayId, academicYear.ayId))
      .where(eq(enrollment.studentId, studentId))
      .orderBy(asc(enrollment.yearNo), asc(enrollment.enrollmentId))
      .limit(1),
  ]);

  const inst = instRows[0];
  const firstBatch = batchYearRows[0];

  return {
    student: profile,
    institution: {
      institutionId: inst?.institutionId ?? 0,
      name: inst?.name ?? "Nursing College",
      councilRegNo: inst?.councilRegNo ?? null,
      universityAffiliation: inst?.universityAffiliation ?? null,
      address: inst?.address ?? null,
      phone: inst?.phone ?? null,
      email: inst?.email ?? null,
      website: inst?.website ?? null,
      logoUrl: inst?.logoUrl ?? null,
    },
    leaveLedgers,
    printedOnIndia: formatIndiaDate(todayKolkataIso()),
    firstEnrollmentBatchYear: firstBatch
      ? `${firstBatch.programmeName} (${firstBatch.startYear}–${firstBatch.endYear})`
      : null,
  };
}
