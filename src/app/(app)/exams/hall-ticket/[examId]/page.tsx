import { notFound, redirect } from "next/navigation";

import { HallTicketSheet } from "@/components/exams/documents";
import { PrintView } from "@/components/exams/print-view";
import { requireAnyPermission } from "@/lib/auth";
import { mayOpenExam } from "@/lib/student-access";
import { hasAnyPermission } from "@/lib/auth/can";
import { getHallTicketView, getStudentForUser } from "@/lib/exams";
import { loadLetterhead } from "@/lib/letterhead";

export const dynamic = "force-dynamic";

export default async function HallTicketPrintPage({
  params,
  searchParams,
}: {
  params: Promise<{ examId: string }>;
  searchParams: Promise<{ enrollment?: string }>;
}) {
  const session = await requireAnyPermission(["exams.exam.view", "exams.hallticket.manage", "student.self.view"]);
  const { examId: raw } = await params;
  const sp = await searchParams;
  const examId = Number(raw);
  if (!Number.isInteger(examId) || examId <= 0) notFound();
  const isStaff = hasAnyPermission(session, ["exams.exam.view", "exams.hallticket.manage"]);

  let enrollmentId = Number(sp.enrollment) || 0;
  if (!isStaff) {
    // A student sees only their own ticket, whatever the query says.
    const me = await getStudentForUser(session.userId);
    if (!me) redirect("/403");
    const ids = me.enrollments.map((e) => e.enrollmentId);
    if (enrollmentId && !ids.includes(enrollmentId)) notFound();
    if (!enrollmentId) {
      for (const id of ids) {
        if (await getHallTicketView(examId, id)) {
          enrollmentId = id;
          break;
        }
      }
    }
  }
  if (!enrollmentId) notFound();
  const v = await getHallTicketView(examId, enrollmentId);
  if (!v || (isStaff && !(await mayOpenExam(session, v.header)))) notFound();

  return (
    <PrintView back={isStaff ? `/exams/${examId}/hall-tickets` : "/exams/my"} doc="hall-ticket" title="Hall ticket" text={`${v.student.name}, ${v.header.name}`}>
      <HallTicketSheet v={v} head={await loadLetterhead()} />
    </PrintView>
  );
}
