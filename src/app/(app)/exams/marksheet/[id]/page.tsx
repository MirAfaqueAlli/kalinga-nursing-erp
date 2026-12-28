import { notFound } from "next/navigation";

import { MarksheetSheet } from "@/components/exams/documents";
import d from "@/components/exams/documents.module.css";
import { PrintView } from "@/components/exams/print-view";
import { SkyBanner } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { getMarksheetEnrollment, getMarksheetView, getStudentForUser } from "@/lib/exams";
import { loadLetterhead } from "@/lib/letterhead";

export const dynamic = "force-dynamic";

export default async function MarksheetPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const session = await requireAnyPermission(["exams.result.view", "exams.result.publish", "student.self.view"]);
  const { id } = await params;
  const marksheetId = Number(id);
  if (!Number.isInteger(marksheetId) || marksheetId <= 0) notFound();
  const isStaff = hasAnyPermission(session, ["exams.result.view", "exams.result.publish"]);
  if (!isStaff) {
    // Students see only their own marksheets; anything else is "not found".
    const [me, owner] = await Promise.all([getStudentForUser(session.userId), getMarksheetEnrollment(marksheetId)]);
    if (!me || owner == null || !me.enrollments.some((e) => e.enrollmentId === owner)) notFound();
  }
  const v = await getMarksheetView(marksheetId);
  if (!v) notFound();
  // A withheld result's marksheet is not shown to the student.
  if (v.withheld && !isStaff) notFound();

  return (
    <PrintView back={isStaff ? `/exams/${v.header.examId}/results` : `/exams/my/${v.header.examId}`} doc="marksheet" title="Marksheet" text={`${v.student.name}, ${v.header.name}`}>
      {v.withheld ? (
        <div className={d.screen}>
          <SkyBanner tone="error" message={`This result is on hold${v.withheld.reason ? `: ${v.withheld.reason}` : ""}. Don't hand the marksheet over until it is released.`} />
        </div>
      ) : null}
      <MarksheetSheet v={v} head={await loadLetterhead()} />
    </PrintView>
  );
}
