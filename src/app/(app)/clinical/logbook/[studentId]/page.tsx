import { notFound } from "next/navigation";

import { AssessmentView } from "@/components/clinical/assessment-view";
import { ClearanceSummary } from "@/components/clinical/health-clearance-view";
import { LogbookView } from "@/components/clinical/logbook-view";
import { PageHeader } from "@/components/page";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getStudentLogbook } from "@/lib/clinical";
import { getStudentAssessment } from "@/lib/clinical-assessment";
import { getStudentClearance } from "@/lib/clinical-health";

export const dynamic = "force-dynamic";

export default async function StudentLogbookPage({ params }: { params: Promise<{ studentId: string }> }) {
  const session = await requireAnyPermission(["clinical.logbook.view", "clinical.logbook.manage"]);
  const { studentId } = await params;
  const id = Number(studentId);
  if (!Number.isInteger(id) || id <= 0) notFound();
  const seeHealth =
    hasPermission(session, "clinical.health.view") || hasPermission(session, "clinical.health.record");
  const [book, assessment, health] = await Promise.all([
    getStudentLogbook(id),
    getStudentAssessment(id),
    seeHealth ? getStudentClearance(id) : Promise.resolve(null),
  ]);
  if (!book) notFound();

  return (
    <div className="mx-auto max-w-6xl space-y-6">
      <PageHeader
        title={`${book.studentName} — Clinical Log Book`}
        description={`Admission no. ${book.admissionNo}`}
        backHref="/clinical/logbook"
      />
      {health ? <ClearanceSummary data={health} mode="staff" detailHref={`/clinical/health/${id}`} /> : null}
      <LogbookView book={book} mode="staff" />
      <AssessmentView data={assessment} postings={book.postings} mode="staff" />
    </div>
  );
}
