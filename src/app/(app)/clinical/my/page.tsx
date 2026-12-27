import { AssessmentView } from "@/components/clinical/assessment-view";
import { ClearanceSummary } from "@/components/clinical/health-clearance-view";
import { LogbookView } from "@/components/clinical/logbook-view";
import { ErrorBanner, PageHeader, SuccessBanner } from "@/components/page";
import { requireAuth } from "@/lib/auth";
import { getStudentIdForUser, getStudentLogbook } from "@/lib/clinical";
import { getStudentAssessment } from "@/lib/clinical-assessment";
import { getStudentClearance } from "@/lib/clinical-health";

export const dynamic = "force-dynamic";

export default async function MyClinicalPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireAuth();
  const sp = await searchParams;
  const studentId = await getStudentIdForUser(session.userId);
  const [book, assessment, health] = studentId
    ? await Promise.all([getStudentLogbook(studentId), getStudentAssessment(studentId), getStudentClearance(studentId)])
    : [null, null, null];

  return (
    <div className="mx-auto max-w-6xl">
      <PageHeader
        title="My Clinical Log Book"
        description="Your ward postings, duty hours, procedures for your instructor to verify, case studies and evaluations."
      />
      <ErrorBanner message={sp.error} />
      <SuccessBanner message={sp.notice} />
      {book && assessment ? (
        <div className="space-y-6">
          {health ? <ClearanceSummary data={health} mode="student" /> : null}
          <LogbookView book={book} mode="student" />
          <AssessmentView data={assessment} postings={book.postings} mode="student" />
        </div>
      ) : (
        <div className="rounded-xl border border-amber-200 bg-amber-50 p-5 text-sm text-amber-900">
          Your login is not linked to a student record, so there is no clinical log book to show.
        </div>
      )}
    </div>
  );
}
