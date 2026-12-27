import { Ban, Pencil, RotateCcw, Send, Undo2 } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { examTabs } from "@/components/exams/exam-tabs";
import x from "@/components/exams/exams.module.css";
import { PrintMenu, type PrintItem } from "@/components/exams/print-menu";
import { RemindMarks } from "@/components/exams/remind-marks";
import { ReturnMarks } from "@/components/exams/return-marks";
import { STAGE_PILL } from "@/components/exams/stage";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkyMore } from "@/components/sky/more-menu";
import { SkySubmit } from "@/components/sky/submit";
import { db } from "@/db";
import { requireAnyPermission } from "@/lib/auth";
import { mayOpenExam } from "@/lib/student-access";
import { hasPermission } from "@/lib/auth/can";
import { ordinalYear } from "@/lib/batch-rules";
import { categoryPassList } from "@/lib/exam-pass";
import { categoryPassNote, markEntryBlockReason } from "@/lib/exam-rules";
import { listExamBatches, listSubjectsWithoutPaper } from "@/lib/exam-schedule";
import { clockSpan, dayNotes, examStage, inOrder, NO_DAYS, STAGE_LABEL, weekday } from "@/lib/exam-schedule-rules";
import { listMissingMarks } from "@/lib/exam-tell";
import { canUserEnterPaper, examRoster, getExamHeader, getExamPapers, type ExamPaper } from "@/lib/exams";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

import { changeExamStatusAction } from "../actions";
import { publishScheduleAction } from "../schedule-actions";

export const dynamic = "force-dynamic";

export default async function ExamPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requireAnyPermission([
    "exams.exam.view",
    "exams.exam.manage",
    "exams.result.view",
    "exams.result.publish",
    "exams.hallticket.manage",
    "exams.mark.manage",
  ]);
  const [{ id }, sp] = await Promise.all([params, searchParams]);
  const examId = Number(id);
  const header = Number.isInteger(examId) && examId > 0 ? await getExamHeader(examId) : null;
  if (!header || !(await mayOpenExam(session, header))) notFound();
  const canManage = hasPermission(session, "exams.exam.manage");
  const canPublish = hasPermission(session, "exams.result.publish");
  const draft = header.status === "draft";
  if (draft && !canManage && !canPublish) notFound();
  const canUnlock = hasPermission(session, "exams.mark.manage");
  const mayEnter = { manage: canUnlock, enter: hasPermission(session, "exams.mark.enter") };
  const open = header.status === "scheduled" || header.status === "ongoing";
  const today = todayKolkataIso();

  const all = await getExamPapers(examId);
  const papers = [...all].sort(inOrder);
  const ids = papers.map((p) => p.scheduleId);
  const [enterable, roster, left, missing, batches] = await Promise.all([
    Promise.all(papers.map((p) => canUserEnterPaper(session.userId, p.scheduleId, mayEnter))),
    // Of a supplementary exam each paper has its own students.
    header.kind === "supplementary" ? null : examRoster(db, header, ids),
    listSubjectsWithoutPaper(header),
    canManage || canPublish ? listMissingMarks(header) : [],
    canManage && (draft || open) && header.yearNo
      ? listExamBatches({ examId, batchId: header.batchId, ayId: header.ayId, yearNo: header.yearNo })
      : [],
  ]);
  const lower = categoryPassNote(await categoryPassList())?.replace(/^Pass marks: |\.$/g, "");
  const days = batches[0]?.days ?? NO_DAYS;
  const stage = examStage({ ...header, papers: papers.length, lockedPapers: 0 }, today);
  const several = new Set(papers.map((p) => p.examTypeId)).size > 1;
  const notes = papers.flatMap((p) => dayNotes(p.examDate ?? "", days, today).map((n) => `${p.courseTitle}, ${formatIndiaDate(p.examDate)}: ${n}`));
  const incomplete = papers.length === 0 || papers.some((p) => !p.examDate || !p.startTime || !p.durationMin || !p.maxMarks);
  const path = `/exams/${examId}`;
  const canType = (p: ExamPaper) =>
    markEntryBlockReason({ examStatus: header.status, examDate: p.examDate, today, paperLocked: p.lockedAt !== null, paperActive: p.isActive }) === null;
  // Who can do something about it sees which marks are late.
  const late = new Map(missing.map((m) => [m.scheduleId, header.marksBy === "teachers" && m.teachers.length === 0 ? "No teacher yet" : "Not submitted"]));
  const file = (doc: string) => `${path}/print?doc=${doc}`;
  const prints: PrintItem[] =
    papers.length === 0 || header.status === "cancelled"
      ? []
      : [
          { label: "Timetable", href: file("timetable") },
          { label: "Timetable in Excel", href: `${path}/export?doc=timetable`, excel: true },
          ...(!draft && (canManage || hasPermission(session, "exams.exam.view") || hasPermission(session, "exams.hallticket.manage"))
            ? [{ label: "Attendance sheets", href: file("attendance") }]
            : []),
        ];
  const status = (to: string, label: string, text: string, opts: { reason?: boolean; danger?: boolean; pending: string }) => (
    <form action={changeExamStatusAction}>
      <input type="hidden" name="examId" value={examId} />
      <input type="hidden" name="to" value={to} />
      <input type="hidden" name="returnTo" value={path} />
      <p>{text}</p>
      {opts.reason ? (
        <label style={{ display: "block", marginTop: 14 }}>
          <span className={sky.label}>Reason</span>
          <input name="reason" className={sky.input} required minLength={5} maxLength={255} />
        </label>
      ) : null}
      <div className={sky.dialogActions}>
        <SkyCancel label="Back" />
        <SkySubmit className={`${sky.button} ${opts.danger ? sky.dangerSolid : sky.primary}`} pendingLabel={opts.pending}>
          {label}
        </SkySubmit>
      </div>
    </form>
  );
  const more = [
    ...(canManage && (draft || open)
      ? [
          {
            key: "cancel",
            label: "Cancel exam",
            icon: <Ban size={15} aria-hidden />,
            title: "Cancel this exam?",
            content: status("cancelled", "Cancel exam", draft ? "Nobody has seen it yet. It goes to Cancelled." : "Students, teachers and invigilators are told.", {
              danger: true,
              pending: "Cancelling…",
            }),
          },
        ]
      : []),
    ...(canPublish && header.status === "published"
      ? [
          {
            key: "withdraw",
            label: "Withdraw results",
            icon: <Undo2 size={15} aria-hidden />,
            title: "Withdraw the results?",
            content: status("ongoing", "Withdraw", "Students can't see them until they are published again.", { reason: true, danger: true, pending: "Withdrawing…" }),
          },
        ]
      : []),
  ];

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/exams" }}
        badge="Exams"
        badgeText={header.batchName}
        title={header.name}
        actions={
          <>
            <PrintMenu items={prints} />
            {canManage && (draft || open) ? (
              <Link href={`${path}/edit`} className={`${sky.button} ${sky.ghost}`}>
                <Pencil size={15} aria-hidden /> Edit
              </Link>
            ) : null}
            {canManage && draft && !incomplete ? (
              <SkyDialogButton label="Publish schedule" icon={<Send size={15} aria-hidden />} className={`${sky.button} ${sky.primary}`} title="Publish this schedule?">
                <form action={publishScheduleAction}>
                  <input type="hidden" name="examId" value={examId} />
                  <p>
                    {header.kind === "supplementary"
                      ? "Students who have to write a paper again, and the subject teachers, get a message."
                      : `Students of ${header.batchName} and the subject teachers get a message.`}
                  </p>
                  {notes.length ? (
                    <div className={x.check}>
                      <strong>Please check</strong>
                      <ul>
                        {notes.map((n) => (
                          <li key={n}>{n}</li>
                        ))}
                      </ul>
                    </div>
                  ) : null}
                  <div className={sky.dialogActions}>
                    <SkyCancel label="Back" />
                    <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Publishing…">
                      Publish
                    </SkySubmit>
                  </div>
                </form>
              </SkyDialogButton>
            ) : null}
            {(canManage || canPublish) && header.marksBy === "teachers" ? <RemindMarks examId={examId} missing={missing} returnTo={path} /> : null}
            {canManage && header.status === "cancelled" ? (
              <form action={changeExamStatusAction}>
                <input type="hidden" name="examId" value={examId} />
                <input type="hidden" name="to" value="draft" />
                <input type="hidden" name="returnTo" value={path} />
                <SkySubmit className={`${sky.button} ${sky.ghost}`} pendingLabel="Bringing back…">
                  <RotateCcw size={15} aria-hidden /> Bring back
                </SkySubmit>
              </form>
            ) : null}
            {more.length ? <SkyMore items={more} /> : null}
          </>
        }
        tabs={examTabs(session, header, "schedule")}
        tabsLabel="Exam"
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />

      <div className={sky.stack}>
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <dl className={x.facts}>
            <Fact label="Status">
              <span className={`${sky.pill} ${sky[STAGE_PILL[stage]]}`}>{STAGE_LABEL[stage]}</span>
            </Fact>
            <Fact label="Year">
              {header.yearNo ? `${ordinalYear(header.yearNo)}, ` : ""}
              {header.ayLabel}
            </Fact>
            <Fact label="Dates">
              {header.startDate ? formatIndiaDate(header.startDate) : "Not set"}
              {header.endDate && header.endDate !== header.startDate ? ` – ${formatIndiaDate(header.endDate)}` : ""}
            </Fact>
            <Fact label="Kind">
              {header.kind === "internal" ? (
                "Internal test"
              ) : header.kind === "final" ? (
                "Final exam"
              ) : (
                <Link href={`/exams/${header.parentExamId}`} className={sky.link}>
                  Supplementary
                </Link>
              )}
            </Fact>
            {header.kind === "supplementary" ? null : <Fact label="Classes">{header.noClasses ? "None during the exam" : "Stop only at paper times"}</Fact>}
            <Fact label="Hall ticket">{header.hallTickets ? "Given by the college" : "No"}</Fact>
            <Fact label="Marks entered by">{header.marksBy === "office" ? "Exam office" : "Subject teachers"}</Fact>
            {papers.some((p) => p.internalPart) ? <Fact label="Marks are for">Paper and internal</Fact> : null}
            {lower ? <Fact label="Lower pass marks">{lower}</Fact> : null}
            <Fact label="Year result">{papers.some((p) => p.componentId !== null) ? "Counts" : "Doesn't count"}</Fact>
            {header.publishedOn ? <Fact label="Results published">{formatIndiaDate(header.publishedOn)}</Fact> : null}
          </dl>
        </section>

        <section className={`${sky.card} ${sky.rise}`}>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Subject</th>
                  <th className={sky.num}>Full marks</th>
                  <th className={sky.num}>Pass marks</th>
                  {draft ? null : <th>Marks</th>}
                  {draft ? null : <th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {papers.map((p, i) => {
                  const about = dayNotes(p.examDate ?? "", open || draft ? days : NO_DAYS, "0000-01-01").filter((n) => n !== "Sunday");
                  return (
                    <tr key={p.scheduleId}>
                      <td className={x.day}>
                        {p.examDate ? (
                          <>
                            <strong>{formatIndiaDate(p.examDate)}</strong>
                            <small className={about.length ? x.look : undefined}>{[weekday(p.examDate), ...about].join(" · ")}</small>
                          </>
                        ) : (
                          "No date yet"
                        )}
                      </td>
                      <td className={x.day}>{clockSpan(p.startTime, p.durationMin) || "–"}</td>
                      <td className={x.subject}>
                        <strong>{p.courseTitle}</strong>
                        <small>{several ? `${p.courseCode} · ${p.componentLabel}` : p.courseCode}</small>
                      </td>
                      <td data-label="Full marks" className={sky.num}>
                        {p.maxMarks || "–"}
                        {p.internalPart ? <small className={x.inside}>{p.internalPart.max} internal</small> : null}
                      </td>
                      <td data-label="Pass marks" className={sky.num}>{p.maxMarks ? p.passMarks : "–"}</td>
                      {draft ? null : (
                        <td data-label="Marks" className={x.day}>
                          {p.lockedAt ? (
                            <span className={`${sky.pill} ${sky.pillGreen}`}>Submitted</span>
                          ) : p.examDate && p.examDate > today && p.entered === 0 ? (
                            "–"
                          ) : (
                            `${p.entered}${roster ? ` of ${roster.length}` : ""} entered`
                          )}
                          {late.has(p.scheduleId) && (p.entered > 0 || late.get(p.scheduleId) !== "Not submitted") ? <small className={x.look}>{late.get(p.scheduleId)}</small> : null}
                        </td>
                      )}
                      {draft ? null : (
                        <td>
                          <div className={x.rowActions}>
                            {enterable[i] && header.marksBy === "office" ? (
                              canType(p) || p.entered > 0 ? (
                                <Link href={`${path}/marks`} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                                  {canType(p) ? "Enter marks" : "View marks"}
                                </Link>
                              ) : null
                            ) : enterable[i] && (canType(p) || p.entered > 0) ? (
                              <Link href={`${path}/papers/${p.scheduleId}`} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                                {canType(p) ? "Enter marks" : "View marks"}
                              </Link>
                            ) : null}
                            {canUnlock && p.lockedAt && open ? (
                              <ReturnMarks small scheduleId={p.scheduleId} subject={p.courseTitle} returnTo={path} byTeachers={header.marksBy === "teachers"} />
                            ) : null}
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          {left.length > 0 && header.status !== "cancelled" ? <p className={x.note}>No paper in this exam: {left.join(", ")}</p> : null}
        </section>
      </div>
    </SkyPage>
  );
}

function Fact({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{children}</dd>
    </div>
  );
}
