import { notFound } from "next/navigation";

import { ExamPrintBar } from "@/components/exams/print-bar";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { formatIndiaDate } from "@/lib/leave-rules";
import { getTrainingCertificate } from "@/lib/training";

export const dynamic = "force-dynamic";

export default async function TrainingCertificatePage({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireAuth();
  const { id } = await params;
  const regId = Number(id);
  if (!Number.isInteger(regId) || regId <= 0) notFound();
  const c = await getTrainingCertificate(regId);
  // The student's own certificate, or staff who can see training records; anyone else gets 404.
  if (!c || (c.ownerUserId !== user.userId && !hasAnyPermission(user, ["training.program.view", "training.program.manage"]))) notFound();
  const back = c.ownerUserId === user.userId ? "/training/my" : "/training";

  return (
    <div className="mx-auto max-w-3xl">
      <ExamPrintBar title={`Certificate ${c.certificateNo}`} subtitle={c.programTitle} backHref={back} />
      <article className="rounded-xl border-4 border-double border-slate-300 bg-white p-10 text-center text-slate-800 print:border-slate-400">
        <h1 className="text-2xl font-bold uppercase tracking-wide">{c.institutionName}</h1>
        <p className="mt-1 text-sm text-slate-500">Certificate of Completion</p>
        <p className="mt-10 text-base">This is to certify that</p>
        <p className="mt-2 text-2xl font-semibold">{c.studentName}</p>
        {c.admissionNo ? <p className="text-sm text-slate-500">Admission No. {c.admissionNo}</p> : null}
        <p className="mt-6 text-base">has successfully completed</p>
        <p className="mt-2 text-xl font-semibold">{c.programTitle}</p>
        <p className="mt-2 text-sm text-slate-600">
          held from {formatIndiaDate(c.startDate)} to {formatIndiaDate(c.endDate)}
          {c.totalHours ? ` (${c.totalHours} hours)` : ""}
          {c.provider ? `, conducted by ${c.provider}` : ""}.
        </p>
        <div className="mt-14 flex items-end justify-between text-sm">
          <div className="text-left">
            <div>Certificate No. {c.certificateNo}</div>
            <div>Date: {formatIndiaDate(c.issuedOn)}</div>
          </div>
          <div className="border-t border-slate-400 px-6 pt-1">Principal</div>
        </div>
      </article>
    </div>
  );
}
