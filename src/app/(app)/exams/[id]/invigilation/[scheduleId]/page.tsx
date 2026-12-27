import { notFound, redirect } from "next/navigation";

import { DutyPicker, type PickerStaff } from "@/components/exams/duty-picker";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { clockSpan, inOrder } from "@/lib/exam-schedule-rules";
import { getExamHeader } from "@/lib/exams";
import { getExamInvigilation } from "@/lib/invigilation";
import { DUTY_EDITABLE_EXAM_STATUSES } from "@/lib/invigilation-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { canTeach } from "@/lib/timetable-rules";

export const dynamic = "force-dynamic";

/** Choose the invigilators of one paper. */
export default async function ChooseInvigilatorsPage({ params }: { params: Promise<{ id: string; scheduleId: string }> }) {
  await requirePermission("exams.exam.manage");
  const { id, scheduleId: sid } = await params;
  const examId = Number(id);
  const header = Number.isInteger(examId) && examId > 0 ? await getExamHeader(examId) : null;
  if (!header) notFound();
  const { papers, dutyCounts } = await getExamInvigilation(examId, header.status);
  const one = papers.find((p) => p.paper.scheduleId === Number(sid));
  if (!one) notFound();
  if (!one.windowLabel || !(DUTY_EDITABLE_EXAM_STATUSES as readonly string[]).includes(header.status)) redirect(`/exams/${examId}/invigilation`);

  const several = new Set(papers.map((p) => p.paper.examTypeId)).size > 1;
  const people: PickerStaff[] = [
    ...one.duties.map((d) => ({
      staffId: d.staffId,
      name: d.staffName,
      teaches: canTeach(d.staffType),
      role: d.role,
      blocked: d.problem,
      notes: d.warnings,
      duties: dutyCounts.find((c) => c.staffId === d.staffId)?.count ?? 0,
    })),
    ...one.options.map((o) => ({ staffId: o.staffId, name: o.name, teaches: canTeach(o.staffType), role: null, blocked: o.blockedReason, notes: o.warnings, duties: o.dutiesInExam })),
  ];
  const others = papers
    .filter((p) => p !== one && p.windowLabel)
    .sort((a, b) => inOrder(a.paper, b.paper))
    .map(({ paper, duties }) => ({
      scheduleId: paper.scheduleId,
      title: several ? `${paper.courseTitle} (${paper.componentLabel})` : paper.courseTitle,
      when: `${formatIndiaDate(paper.examDate)}, ${clockSpan(paper.startTime, paper.durationMin)}`,
      people: duties.length,
    }));

  return (
    <SkyPage>
      <SkyHero
        back={{ href: `/exams/${examId}/invigilation` }}
        badge="Invigilation"
        badgeText={header.name}
        title={one.paper.courseTitle}
        text={`${formatIndiaDate(one.paper.examDate)}, ${clockSpan(one.paper.startTime, one.paper.durationMin)}`}
      />
      <DutyPicker examId={examId} scheduleId={one.paper.scheduleId} people={people} others={others} />
    </SkyPage>
  );
}
