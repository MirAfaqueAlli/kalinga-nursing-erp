import { ChevronRight, ListChecks } from "lucide-react";
import Link from "next/link";

import x from "@/components/exams/exams.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { getStaffIdForUser } from "@/lib/clinical";
import { clockSpan } from "@/lib/exam-schedule-rules";
import { countAwaitingTeacherReview, listMyPapers, type MyPaperRow } from "@/lib/exams";
import { formatIndiaDate } from "@/lib/leave-rules";
import { listTaughtOfferingIds } from "@/lib/teaching-access";

export const dynamic = "force-dynamic";

const TABS = [
  ["open", "To enter", "No marks to enter now"],
  ["coming", "Coming papers", "No papers coming up"],
  ["done", "Submitted", "Nothing submitted yet"],
] as const;

export default async function MyPapersPage({ searchParams }: { searchParams: Promise<{ show?: string; error?: string; notice?: string }> }) {
  const session = await requireAnyPermission(["exams.mark.enter", "exams.mark.manage"]);
  const [sp, papers, staffId] = await Promise.all([
    searchParams,
    listMyPapers(session.userId),
    hasPermission(session, "exams.mark.enter") ? getStaffIdForUser(session.userId) : null,
  ]);
  const reviews = staffId ? await countAwaitingTeacherReview(await listTaughtOfferingIds(staffId)) : 0;
  const [show, , empty] = TABS.find(([key]) => key === sp.show) ?? TABS[0];
  const shown = papers.filter((p) => p.state === show);
  // The latest first once they are done.
  if (show === "done") shown.reverse();

  return (
    <SkyPage>
      <SkyHero
        badge="Exams"
        title="My Papers"
        actions={
          reviews > 0 ? (
            <Link href="/exams/reevaluation" className={`${sky.button} ${sky.ghost}`}>
              {reviews} re-evaluation {reviews === 1 ? "request" : "requests"}
            </Link>
          ) : null
        }
        tabs={
          papers.length > 0
            ? TABS.map(([key, label]) => ({
                label,
                value: papers.filter((p) => p.state === key).length,
                href: key === "open" ? "/exams/marks" : `/exams/marks?show=${key}`,
                active: key === show,
              }))
            : undefined
        }
        tabsLabel="My papers"
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      {shown.length === 0 ? (
        <SkyEmpty icon={<ListChecks size={22} aria-hidden />} title={papers.length === 0 ? "No exam papers for your subjects yet" : empty} />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <div className={`${x.exam} ${x.examHead}`} aria-hidden>
            <span>Subject</span>
            <span>Exam</span>
            <span>Date</span>
            <span>Full marks</span>
            <span>Marks</span>
            <span />
          </div>
          <ul className={x.exams}>
            {shown.map((p) => (
              <li key={p.scheduleId}>
                {p.state === "coming" ? (
                  <div className={x.exam}>
                    <Paper p={p} />
                    <span />
                  </div>
                ) : (
                  <Link href={`/exams/${p.examId}/papers/${p.scheduleId}`} className={x.exam}>
                    <Paper p={p} />
                    <ChevronRight size={18} aria-hidden />
                  </Link>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </SkyPage>
  );
}

function Paper({ p }: { p: MyPaperRow }) {
  return (
    <>
      <span>
        <strong>{p.courseTitle}</strong>
        <small>{p.courseCode}</small>
      </span>
      <span>
        {p.examName}
        <small>{p.examName.includes(p.componentLabel) ? p.batchName : `${p.batchName} · ${p.componentLabel}`}</small>
      </span>
      <span>
        {p.examDate ? formatIndiaDate(p.examDate) : "No date yet"}
        <small>{clockSpan(p.startTime, p.durationMin)}</small>
      </span>
      <span>
        {p.maxMarks} <em>marks</em>
      </span>
      <span>
        {p.state === "coming" ? (
          <span className={`${sky.pill} ${sky.pillSky}`}>From that day</span>
        ) : p.state === "done" ? (
          <span className={`${sky.pill} ${sky.pillGreen}`}>Submitted</span>
        ) : (
          <span className={`${sky.pill} ${p.entered < p.roster ? sky.pillAmber : sky.pillSky}`}>
            {p.entered < p.roster ? `${p.entered} of ${p.roster} entered` : "Ready to submit"}
          </span>
        )}
      </span>
    </>
  );
}
