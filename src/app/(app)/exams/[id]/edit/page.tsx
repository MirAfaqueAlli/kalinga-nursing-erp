import { notFound, redirect } from "next/navigation";

import { ExamEditor } from "@/components/exams/exam-editor";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { listExamBatches, listExamTypes, toDraftPaper } from "@/lib/exam-schedule";
import { paperId } from "@/lib/exam-schedule-rules";
import { getExamHeader, getExamPapers } from "@/lib/exams";
import { todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

export default async function EditExamPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requirePermission("exams.exam.manage");
  const examId = Number((await params).id);
  const header = Number.isInteger(examId) && examId > 0 ? await getExamHeader(examId) : null;
  if (!header || header.yearNo === null) notFound();
  if (header.status === "published" || header.status === "cancelled") redirect(`/exams/${examId}`);
  const papers = await getExamPapers(examId);
  const examTypeIds = [...new Set(papers.flatMap((p) => (p.examTypeId ? [p.examTypeId] : [])))];
  if (examTypeIds.length === 0) examTypeIds.push(header.examTypeId);
  const [batches, types] = await Promise.all([
    listExamBatches({ examId, batchId: header.batchId, ayId: header.ayId, yearNo: header.yearNo }),
    listExamTypes(examTypeIds),
  ]);
  return (
    <SkyPage>
      <SkyHero back={{ href: `/exams/${examId}` }} badge="Exams" badgeText={header.batchName} title={header.name} />
      <ExamEditor
        batches={batches}
        types={types}
        exam={{
          examId,
          was: header.updatedAt,
          status: header.status,
          batchId: header.batchId,
          ayId: header.ayId,
          yearNo: header.yearNo,
          name: header.name,
          kind: header.kind,
          noClasses: header.noClasses,
          hallTicket: header.hallTickets,
          marksBy: header.marksBy,
          counts: papers.some((p) => p.componentId !== null),
          withInternal: papers.some((p) => p.internalPart !== null),
          examTypeIds,
          papers: papers.map(toDraftPaper),
          locked: papers.filter((p) => p.entered > 0).map(paperId),
        }}
        today={todayKolkataIso()}
        typesHref={hasPermission(session, "curriculum.exam_type.view") ? "/curriculum/grading" : null}
        ready
      />
    </SkyPage>
  );
}
