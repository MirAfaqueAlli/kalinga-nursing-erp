import { notFound } from "next/navigation";

import { ExamPrintBar } from "@/components/exams/print-bar";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { getInstitutionName, getInternship } from "@/lib/internships";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

export default async function InternshipCertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth();
  const { id } = await params;
  const internshipId = Number(id);
  if (!Number.isInteger(internshipId) || internshipId <= 0) notFound();
  const i = await getInternship(internshipId);
  const isOwner = i?.ownerUserId === user.userId;
  // The intern's own certificate, or staff who can see internship records; anyone else gets 404.
  if (!i || i.status !== "completed" || !i.certificateNo || (!isOwner && !hasAnyPermission(user, ["internship.record.view", "internship.record.manage", "internship.record.department"]))) notFound();
  const institutionName = await getInstitutionName();

  return (
    <div className="mx-auto max-w-3xl">
      <ExamPrintBar title={`Certificate ${i.certificateNo}`} subtitle="Internship completion" backHref={isOwner ? "/internships/my" : `/internships/${i.internshipId}`} />
      <article className="rounded-xl border-4 border-double border-slate-300 bg-white p-10 text-center text-slate-800 print:border-slate-400">
        <h1 className="text-2xl font-bold uppercase tracking-wide">{institutionName}</h1>
        <p className="mt-1 text-sm text-slate-500">Internship Completion Certificate</p>
        <p className="mt-10 text-base">This is to certify that</p>
        <p className="mt-2 text-2xl font-semibold">{i.studentName}</p>
        {i.admissionNo ? <p className="text-sm text-slate-500">Admission No. {i.admissionNo}</p> : null}
        <p className="mt-6 text-base">has satisfactorily completed the</p>
        <p className="mt-2 text-xl font-semibold">{i.courseTitle}</p>
        <p className="mt-2 text-sm text-slate-600">
          from {formatIndiaDate(i.startDate)} to {formatIndiaDate(i.completedOn ?? i.endDate)}, completing {i.hoursDone} hours of supervised clinical duty
          {i.performanceLabel ? `, with an overall performance of “${i.performanceLabel}”` : ""}.
        </p>
        <div className="mt-14 flex items-end justify-between text-sm">
          <div className="text-left">
            <div>Certificate No. {i.certificateNo}</div>
            <div>Date: {i.certificateIssuedOn ? formatIndiaDate(i.certificateIssuedOn) : "—"}</div>
          </div>
          <div className="border-t border-slate-400 px-6 pt-1">Principal</div>
        </div>
      </article>
    </div>
  );
}
