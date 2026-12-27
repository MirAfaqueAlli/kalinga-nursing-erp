import { notFound } from "next/navigation";
import { FileX } from "lucide-react";

import { DocbookPrintView, DocbookSheet } from "@/components/docbook/form";
import { SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { loadDocbookForms } from "@/lib/docbook-form";
import { loadLetterhead } from "@/lib/letterhead";
import { getStudentAccess, levelInBatch, STUDENT_TAUGHT } from "@/lib/student-access";
import { getBatchRecords, listRecordBatches } from "@/lib/student-record";
import { isGnm } from "@/lib/student-record-rules";

export const dynamic = "force-dynamic";

/** The docbooks of a whole GNM batch, one page for each student. */
export default async function BatchDocbooksPrintPage({ searchParams }: { searchParams: Promise<{ batch?: string }> }) {
  const session = await requireAnyPermission(["student.docbook.view", STUDENT_TAUGHT]);
  const batchId = Number((await searchParams).batch);
  if (!hasPermission(session, "student.docbook.view") && levelInBatch(await getStudentAccess(session), batchId) !== "full") notFound();
  const batch = (await listRecordBatches()).find((b) => b.batchId === batchId);
  if (!batch || !isGnm(batch.programme)) notFound();
  const rows = await getBatchRecords(batchId);
  const staying = rows.filter((r) => !r.dropped);
  const back = `/students/docbooks?batch=${batchId}`;
  if (staying.length === 0) {
    return (
      <SkyPage>
        <SkyHero back={{ href: back }} badge="Docbook" title={batch.name} />
        <SkyEmpty icon={<FileX size={22} aria-hidden />} title="No students in this batch" />
      </SkyPage>
    );
  }
  const [forms, { letterhead }] = await Promise.all([loadDocbookForms(staying.map((r) => r.studentId)), loadLetterhead()]);
  const left = rows.length - staying.length;
  return (
    <DocbookPrintView
      back={back}
      badgeText={batch.name}
      title={`${forms.length} ${forms.length === 1 ? "docbook" : "docbooks"}`}
      text={left > 0 ? `${left} who left the course ${left === 1 ? "is" : "are"} not included` : undefined}
    >
      {forms.map((d) => (
        <DocbookSheet key={d.studentId} d={d} college={letterhead} />
      ))}
    </DocbookPrintView>
  );
}
