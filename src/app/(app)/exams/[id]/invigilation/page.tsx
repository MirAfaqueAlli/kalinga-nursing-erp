import { CalendarClock } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { examTabs } from "@/components/exams/exam-tabs";
import x from "@/components/exams/exams.module.css";
import { PrintMenu } from "@/components/exams/print-menu";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { mayOpenExam } from "@/lib/student-access";
import { hasPermission } from "@/lib/auth/can";
import { clockSpan, inOrder } from "@/lib/exam-schedule-rules";
import { getExamHeader } from "@/lib/exams";
import { getExamInvigilation } from "@/lib/invigilation";
import { DUTY_EDITABLE_EXAM_STATUSES } from "@/lib/invigilation-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** Who watches each paper. */
export default async function ExamInvigilationPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ error?: string; notice?: string }> }) {
  const session = await requireAnyPermission(["exams.exam.view", "exams.exam.manage", "exams.hallticket.manage"]);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const examId = Number(id);
  const header = Number.isInteger(examId) && examId > 0 ? await getExamHeader(examId) : null;
  if (!header || header.status === "draft" || !(await mayOpenExam(session, header))) notFound();
  const canManage = hasPermission(session, "exams.exam.manage");
  const editable = canManage && (DUTY_EDITABLE_EXAM_STATUSES as readonly string[]).includes(header.status);
  const papers = (await getExamInvigilation(examId, header.status)).papers.sort((a, b) => inOrder(a.paper, b.paper));
  const several = new Set(papers.map((p) => p.paper.examTypeId)).size > 1;
  const path = `/exams/${examId}/invigilation`;
  const canPrint = hasPermission(session, "exams.exam.view") || canManage;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/exams" }}
        badge="Exams"
        badgeText={header.batchName}
        title={header.name}
        actions={
          canPrint && papers.length > 0 ? (
            <PrintMenu
              items={[
                { label: "Duty list", href: `/exams/${examId}/print?doc=duties` },
                { label: "Attendance sheets", href: `/exams/${examId}/print?doc=attendance` },
              ]}
            />
          ) : null
        }
        tabs={examTabs(session, header, "invigilation")}
        tabsLabel="Exam"
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      {papers.length === 0 ? (
        <SkyEmpty icon={<CalendarClock size={22} aria-hidden />} title="This exam has no papers" />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <ul className={x.watch}>
            {papers.map(({ paper, windowLabel, duties }) => {
              const problems = duties.filter((d) => d.problem);
              return (
                <li key={paper.scheduleId}>
                  <span className={x.day}>
                    <strong>{paper.examDate ? formatIndiaDate(paper.examDate) : "No date yet"}</strong>
                    <small>{clockSpan(paper.startTime, paper.durationMin)}</small>
                  </span>
                  <span className={x.subject}>
                    <strong>{paper.courseTitle}</strong>
                    <small>{several ? `${paper.courseCode} · ${paper.componentLabel}` : paper.courseCode}</small>
                  </span>
                  <span className={x.people}>
                    {duties.map((d) => (
                      <span key={d.staffId} className={`${sky.pill} ${d.problem ? sky.pillRed : sky.pillSky}`}>
                        {d.staffName}
                        {d.role === "invigilator" ? "" : ` (${d.role})`}
                      </span>
                    ))}
                    {duties.length === 0 ? <span className={`${sky.pill} ${sky.pillAmber}`}>Nobody yet</span> : null}
                    {problems.map((d) => (
                      <small key={d.staffId} className={x.bad}>
                        {d.staffName}: {d.problem}
                      </small>
                    ))}
                  </span>
                  <span className={x.rowActions}>
                    {!editable ? null : windowLabel ? (
                      <Link href={`${path}/${paper.scheduleId}`} className={`${sky.button} ${duties.length ? sky.ghost : sky.primary} ${sky.small}`}>
                        {duties.length ? "Change" : "Choose"}
                      </Link>
                    ) : (
                      <Link href={`/exams/${examId}/edit`} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                        Set date and time
                      </Link>
                    )}
                  </span>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </SkyPage>
  );
}
