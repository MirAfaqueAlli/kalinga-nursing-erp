import { CalendarClock, ChevronRight, ClipboardList, Printer, Ticket } from "lucide-react";
import Link from "next/link";

import x from "@/components/exams/exams.module.css";
import { OutcomePill } from "@/components/exams/outcome";
import { RegisterPapers } from "@/components/exams/register-papers";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { ordinalYear } from "@/lib/batch-rules";
import { daysUntil, lastMarks, nextPaper, writtenMarks } from "@/lib/exam-paper-rules";
import { clockSpan } from "@/lib/exam-schedule-rules";
import { getStudentExamOverview, getYearResultsForStudent, type ExamPaper, type StudentExamOverview, type StudentYearResult } from "@/lib/exams";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

const num = (n: number) => String(Number(n.toFixed(2)));
const severalTypes = (papers: readonly ExamPaper[]) => new Set(papers.map((p) => p.examTypeId)).size > 1;
/** Minutes since midnight in India (UTC+5:30). */
const indiaMinutes = () => Math.floor(Date.now() / 60_000 + 330) % 1440;

/** A student's exams: what is coming, results, and the result of each year. */
export default async function MyExamsPage({ searchParams }: { searchParams: Promise<{ show?: string; error?: string; notice?: string }> }) {
  const session = await requirePermission("student.self.view");
  const [sp, overview] = await Promise.all([searchParams, getStudentExamOverview(session.userId)]);
  if (!overview) {
    return (
      <SkyPage>
        <SkyHero badge="Exams" title="My Exams" />
        <SkyEmpty icon={<ClipboardList size={22} aria-hidden />} title="Your login is not linked to a student record" text="Ask the office to link it." />
      </SkyPage>
    );
  }
  const years = (await getYearResultsForStudent(overview.student.studentId)).filter((y) => y.result.courses.some((c) => c.components.some((m) => m.mark)));
  const show = sp.show === "results" || (sp.show === "year" && years.length > 0) ? sp.show : "coming";
  const tab = (key: string, label: string, value: number | null) => ({ label, value, href: key === "coming" ? "/exams/my" : `/exams/my?show=${key}`, active: show === key });

  return (
    <SkyPage>
      <SkyHero
        badge="Exams"
        title="My Exams"
        tabs={[tab("coming", "Coming", overview.upcoming.length), tab("results", "Results", overview.results.length), ...(years.length ? [tab("year", "Year result", null)] : [])]}
        tabsLabel="My exams"
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      {show === "coming" ? <Coming o={overview} /> : show === "results" ? <Results o={overview} /> : <Years years={years} />}
    </SkyPage>
  );
}

function Coming({ o }: { o: StudentExamOverview }) {
  const today = todayKolkataIso();
  const next = nextPaper(o.upcoming.flatMap((u) => u.papers), today, indiaMinutes());
  if (o.upcoming.length === 0 && o.supplementary.length === 0) return <SkyEmpty icon={<CalendarClock size={22} aria-hidden />} title="No exams coming up" />;
  return (
    <div className={sky.stack}>
      {o.supplementary.map((s) => {
        const open = s.papers.filter((p) => !p.registered);
        const several = severalTypes(s.papers);
        return open.length === 0 ? null : (
          <section key={s.header.examId} className={`${sky.card} ${sky.cardPad} ${sky.rise} ${x.offer}`}>
            <div>
              <h2 className={x.progress}>{s.header.name}</h2>
              <p className={x.small}>
                You can write {open.length === 1 ? "1 paper" : `${open.length} papers`} again.
                {s.header.startDate ? ` Register before ${formatIndiaDate(s.header.startDate)}.` : ""}
              </p>
            </div>
            <RegisterPapers
              exam={s.header.name}
              fee={o.supplementaryFee}
              papers={open.map((p) => ({
                value: `${p.scheduleId}-${p.enrollmentId}`,
                title: several ? `${p.courseTitle} (${p.componentLabel})` : p.courseTitle,
                about: [`Last marks: ${lastMarks(p.lastMarks, p.lastAbsent, p.lastNotPermitted)}`, p.examDate ? formatIndiaDate(p.examDate) : null].filter(Boolean).join(" · "),
              }))}
            />
          </section>
        );
      })}

      {next?.examDate ? (
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          <dl className={x.facts}>
            <Fact label="Next paper" value={next.courseTitle} />
            <Fact label={daysUntil(next.examDate, today)} value={formatIndiaDate(next.examDate)} />
            <Fact label="Time" value={clockSpan(next.startTime, next.durationMin) || "Not set"} />
          </dl>
        </section>
      ) : null}

      {o.upcoming.map((u) => {
        const several = severalTypes(u.papers);
        const ticket = u.hallTicket;
        return (
          <section key={u.header.examId} className={`${sky.card} ${sky.rise}`}>
            <div className={x.examTop}>
              <div>
                <h2 className={x.progress}>{u.header.name}</h2>
                {u.examRoll ? <p className={x.small}>Exam roll no. {u.examRoll}</p> : null}
                {ticket.applies && !ticket.issued ? (
                  ticket.blockReason ? (
                    <p className={x.bad}>Your hall ticket is held back: {ticket.blockReason.replace(/\.$/, "")}. Ask the exam office.</p>
                  ) : (
                    <p className={x.small}>Your hall ticket is not ready yet.</p>
                  )
                ) : null}
              </div>
              <div className={x.rowActions}>
                {u.papers.length ? (
                  <Link href={`/exams/${u.header.examId}/print?doc=timetable`} prefetch={false} className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                    <Printer size={14} aria-hidden /> Timetable
                  </Link>
                ) : null}
                {ticket.applies && ticket.issued ? (
                  <Link href={`/exams/hall-ticket/${u.header.examId}`} prefetch={false} className={`${sky.button} ${sky.primary} ${sky.small}`}>
                    <Ticket size={14} aria-hidden /> Hall ticket
                  </Link>
                ) : null}
              </div>
            </div>
            <div className={`${sky.tableWrap} ${x.flat}`}>
              <table className={sky.table}>
                <thead>
                  <tr>
                    <th>Date</th>
                    <th>Time</th>
                    <th>Subject</th>
                    <th className={sky.num}>Full marks</th>
                  </tr>
                </thead>
                <tbody>
                  {u.papers.map((p) => (
                    <tr key={p.scheduleId} className={p.examDate && p.examDate < today ? x.gone : undefined}>
                      <td className={x.day}>
                        <strong>{p.examDate ? formatIndiaDate(p.examDate) : "No date yet"}</strong>
                        {p.examDate ? <small>{p.examDate < today ? "Over" : daysUntil(p.examDate, today)}</small> : null}
                      </td>
                      <td className={x.day}>{clockSpan(p.startTime, p.durationMin) || "–"}</td>
                      <td className={x.subject}>
                        <strong>{p.courseTitle}</strong>
                        <small>{several ? `${p.courseCode} · ${p.componentLabel}` : p.courseCode}</small>
                      </td>
                      <td className={sky.num} data-label="Full marks">
                        {writtenMarks(p) || "–"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        );
      })}
    </div>
  );
}

function Results({ o }: { o: StudentExamOverview }) {
  if (o.results.length === 0) return <SkyEmpty icon={<ClipboardList size={22} aria-hidden />} title="No results yet" />;
  return (
    <section className={`${sky.card} ${sky.rise}`}>
      <ul className={x.exams}>
        {o.results.map((r) => {
          const marks = r.status !== "withheld" && r.status !== "not_permitted";
          return (
            <li key={r.header.examId}>
              <Link href={`/exams/my/${r.header.examId}`} className={x.myResult}>
                <span>
                  <strong>{r.header.name}</strong>
                  <small>{[r.header.yearNo ? ordinalYear(r.header.yearNo) : null, r.header.publishedOn ? formatIndiaDate(r.header.publishedOn) : null].filter(Boolean).join(" · ")}</small>
                </span>
                <span>
                  {marks ? (
                    <>
                      <strong>{num(r.pct)}%</strong>
                      <small>
                        {num(r.total)} of {num(r.max)}
                      </small>
                    </>
                  ) : null}
                </span>
                <OutcomePill outcome={r.status} />
                <ChevronRight size={18} aria-hidden />
              </Link>
            </li>
          );
        })}
      </ul>
    </section>
  );
}

const YEAR_STATUS: Record<string, [string, string]> = { pass: ["Pass", "pillGreen"], fail: ["Fail", "pillRed"], incomplete: ["Not complete yet", "pillAmber"] };

function Years({ years }: { years: StudentYearResult[] }) {
  const pill = (status: string) => <span className={`${sky.pill} ${sky[YEAR_STATUS[status]?.[1] ?? "pillGrey"]}`}>{YEAR_STATUS[status]?.[0] ?? status}</span>;
  return (
    <div className={sky.stack}>
      {years.map((y) => (
        <section key={y.yearNo} className={`${sky.card} ${sky.rise}`}>
          <div className={x.examTop}>
            <h2 className={x.progress}>
              {ordinalYear(y.yearNo)}
              {y.ayLabel ? `, ${y.ayLabel}` : ""}
            </h2>
            <div className={x.rowActions}>
              {y.result.pct !== null ? <strong>{num(y.result.pct)}%</strong> : null}
              {y.result.division ? <strong>{y.result.division}</strong> : null}
              {pill(y.result.status)}
            </div>
          </div>
          <div className={`${sky.tableWrap} ${x.flat}`}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th>Subject</th>
                  <th className={sky.num}>Marks</th>
                  <th className={sky.num}>%</th>
                  <th>Grade</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {y.result.courses.map((c) => (
                  <tr key={c.courseId}>
                    <td className={x.subject}>
                      <strong>{c.title}</strong>
                      <small>
                        {c.pct === null ? `${c.components.filter((m) => m.mark || m.inTotal).length} of ${c.components.length} papers have results` : c.code}
                      </small>
                    </td>
                    <td className={sky.num} data-label="Marks">
                      {c.pct === null ? "–" : `${num(c.total)} of ${num(c.max)}`}
                    </td>
                    <td className={sky.num} data-label="%">
                      {c.pct === null ? "–" : num(c.pct)}
                    </td>
                    <td data-label="Grade">{(c.pct === null ? null : c.grade) ?? "–"}</td>
                    <td data-label="Result">{pill(c.status)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      ))}
    </div>
  );
}

function Fact({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value}</dd>
    </div>
  );
}
