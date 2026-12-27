import { ChevronRight, ClipboardList, Plus } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { STAGE_PILL } from "@/components/exams/stage";
import x from "@/components/exams/exams.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { ordinalYear } from "@/lib/batch-rules";
import { EXAMS_PENDING, examsReady } from "@/lib/exam-schedule";
import { examStage, STAGE_LABEL, type ExamStage } from "@/lib/exam-schedule-rules";
import { listExams, type ExamListRow } from "@/lib/exams";
import { getStudentAccess, isTeacherView, seenBatchIds } from "@/lib/student-access";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

const STAFF_EXAM_PERMISSIONS = [
  "exams.exam.view",
  "exams.exam.manage",
  "exams.mark.enter",
  "exams.mark.manage",
  "exams.result.view",
  "exams.result.publish",
  "exams.hallticket.manage",
  "exams.reevaluation.manage",
];
type Show = "" | "published" | "cancelled";
/** What is next first: drafts, then the nearest exam. */
const ORDER: Record<ExamStage, number> = { now: 0, marks: 1, draft: 2, coming: 3, published: 4, cancelled: 5 };

export default async function ExamsPage({
  searchParams,
}: {
  searchParams: Promise<{ show?: string; batchId?: string; ayId?: string; q?: string; error?: string; notice?: string }>;
}) {
  const session = await requireAuth();
  if (!hasAnyPermission(session, STAFF_EXAM_PERMISSIONS)) {
    // Students go to their own exams; other staff only have invigilation duties here.
    redirect(hasPermission(session, "student.self.view") ? "/exams/my" : "/exams/duties");
  }
  if (!hasAnyPermission(session, ["exams.exam.view", "exams.exam.manage", "exams.result.view", "exams.result.publish", "exams.hallticket.manage"])) {
    redirect("/exams/marks");
  }
  const canManage = hasPermission(session, "exams.exam.manage");
  const [sp, listed, ready, own] = await Promise.all([
    searchParams,
    listExams({ drafts: canManage || hasPermission(session, "exams.result.publish") }),
    examsReady(),
    // A teacher: the exams of the batches they teach.
    isTeacherView(session) ? getStudentAccess(session).then(seenBatchIds) : null,
  ]);
  const exams = own ? listed.filter((e) => own.includes(e.batchId)) : listed;
  const today = todayKolkataIso();
  const stage = new Map(exams.map((e) => [e.examId, examStage(e, today)]));

  const show: Show = sp.show === "published" || sp.show === "cancelled" ? sp.show : "";
  const q = (sp.q ?? "").trim();
  const batches = [...new Map(exams.map((e) => [e.batchId, e.batchName])).entries()];
  const years = [...new Map(exams.map((e) => [e.ayId, e.ayLabel])).entries()];
  const batchId = batches.some(([id]) => id === Number(sp.batchId)) ? Number(sp.batchId) : 0;
  const ayId = years.some(([id]) => id === Number(sp.ayId)) ? Number(sp.ayId) : 0;
  const found = exams.filter(
    (e) => (!batchId || e.batchId === batchId) && (!ayId || e.ayId === ayId) && (!q || `${e.name} ${e.examTypeName} ${e.batchName}`.toLowerCase().includes(q.toLowerCase())),
  );
  const inTab = (e: ExamListRow, tab: Show) => (tab ? e.status === tab : e.status !== "published" && e.status !== "cancelled");
  const shown = found.filter((e) => inTab(e, show));
  if (!show) {
    shown.sort(
      (a, b) =>
        ORDER[stage.get(a.examId)!] - ORDER[stage.get(b.examId)!] || (a.startDate ?? "9999").localeCompare(b.startDate ?? "9999") || a.examId - b.examId,
    );
  }

  const kept: Record<string, string> = {
    ...(batchId ? { batchId: String(batchId) } : {}),
    ...(ayId ? { ayId: String(ayId) } : {}),
    ...(q ? { q } : {}),
  };
  const tab = (value: Show, label: string) => ({
    label,
    value: found.filter((e) => inTab(e, value)).length,
    href: `/exams?${new URLSearchParams({ ...kept, ...(value ? { show: value } : {}) })}`,
    active: show === value,
  });
  const selects = [
    ...(batches.length > 1
      ? [{ name: "batchId", label: "Batch", value: batchId ? String(batchId) : "", options: [{ value: "", label: "All batches" }, ...batches.map(([id, name]) => ({ value: String(id), label: name }))] }]
      : []),
    ...(years.length > 1
      ? [{ name: "ayId", label: "Academic year", value: ayId ? String(ayId) : "", options: [{ value: "", label: "All years" }, ...years.map(([id, name]) => ({ value: String(id), label: name }))] }]
      : []),
  ];
  const create = (
    <Link href="/exams/new" className={`${sky.button} ${sky.primary}`}>
      <Plus size={16} aria-hidden /> New exam
    </Link>
  );

  return (
    <SkyPage>
      <SkyHero
        badge="Exams"
        title="All Exams"
        actions={
          canManage ? (
            <>
              <Link href="/exams/clinical-marks" className={`${sky.button} ${sky.ghost}`}>
                Clinical marks
              </Link>
              {ready ? create : null}
            </>
          ) : null
        }
        tabs={exams.length > 0 ? [tab("", "Current"), tab("published", "Results out"), tab("cancelled", "Cancelled")] : undefined}
        tabsLabel="Exams"
      />
      <SkyBanner tone="error" message={sp.error ?? (ready || !canManage ? undefined : EXAMS_PENDING)} />
      <SkyBanner tone="ok" message={sp.notice} />

      {exams.length > 5 || selects.length > 0 ? (
        <LeaveFilter
          key={`${q}-${batchId}-${ayId}`}
          action="/exams"
          hidden={show ? { show } : {}}
          q={exams.length > 5 ? q : undefined}
          searchLabel="Search exams"
          searchPlaceholder="Exam or type"
          selects={selects}
          clearHref={q || batchId || ayId ? "/exams" : null}
        />
      ) : null}

      {shown.length === 0 ? (
        <SkyEmpty
          icon={<ClipboardList size={22} aria-hidden />}
          title={exams.length === 0 ? "No exams yet" : show === "published" ? "No results published" : show === "cancelled" ? "No cancelled exams" : q || batchId || ayId ? "Nothing found" : "No exam at the moment"}
          action={canManage && ready && exams.length === 0 ? create : undefined}
        />
      ) : (
        <section className={`${sky.card} ${sky.rise}`}>
          <div className={`${x.exam} ${x.examHead}`} aria-hidden>
            <span>Exam</span>
            <span>Batch</span>
            <span>Dates</span>
            <span>Marks</span>
            <span>Status</span>
            <span />
          </div>
          <ul className={x.exams}>
            {shown.map((e) => {
              const now = stage.get(e.examId)!;
              return (
                <li key={e.examId}>
                  <Link href={`/exams/${e.examId}`} className={x.exam}>
                    <span>
                      <strong>{e.name}</strong>
                      <small>{e.kind === "supplementary" ? "Supplementary" : e.examTypeName}</small>
                    </span>
                    <span>
                      {e.batchName}
                      <small>
                        {e.yearNo ? `${ordinalYear(e.yearNo)}, ` : ""}
                        {e.ayLabel}
                      </small>
                    </span>
                    <span>
                      {e.startDate ? formatIndiaDate(e.startDate) : "No dates yet"}
                      {e.endDate && e.endDate !== e.startDate ? ` – ${formatIndiaDate(e.endDate)}` : ""}
                    </span>
                    <span>
                      {e.lockedPapers} of {e.papers} <em>papers with marks </em>ready
                    </span>
                    <span>
                      <span className={`${sky.pill} ${sky[STAGE_PILL[now]]}`}>{STAGE_LABEL[now]}</span>
                    </span>
                    <ChevronRight size={18} aria-hidden />
                  </Link>
                </li>
              );
            })}
          </ul>
        </section>
      )}
    </SkyPage>
  );
}
