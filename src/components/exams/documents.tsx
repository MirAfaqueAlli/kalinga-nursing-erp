import type { ReactNode } from "react";

import type { ExamDocument } from "@/lib/exam-documents";
import { markText, paperSummary } from "@/lib/exam-marks-rules";
import { passMarksText } from "@/lib/exam-rules";
import { resultWord, writtenMarks } from "@/lib/exam-paper-rules";
import { clockSpan } from "@/lib/exam-schedule-rules";
import type { ExamHeader, ExamPaper, HallTicketView, MarksheetView } from "@/lib/exams";
import { ordinalYear } from "@/lib/batch-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { principalSignatureLines, type Letterhead } from "@/lib/letterhead-rules";

import d from "./documents.module.css";

export type Paperhead = { letterhead: Letterhead; principalName: string | null };

const num = (n: number) => String(Number(n.toFixed(2)));
const time = (p: Pick<ExamPaper, "startTime" | "durationMin">) => clockSpan(p.startTime, p.durationMin) || "–";
const weekday = (date: string) => new Date(`${date}T00:00:00Z`).toLocaleDateString("en-IN", { weekday: "short", timeZone: "UTC" });
const classOf = (h: ExamHeader) => [h.batchName, h.yearNo ? ordinalYear(h.yearNo) : null, h.ayLabel].filter(Boolean).join(", ");

function Sheet({ head, title, about, children, className = "" }: { head: Paperhead; title: string; about: ReactNode; children: ReactNode; className?: string }) {
  const l = head.letterhead;
  return (
    <article className={`${d.sheet} ${className}`}>
      <header className={d.head}>
        {l.logoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={l.logoUrl} alt="" />
        ) : null}
        <div>
          <strong>{l.name}</strong>
          {[l.address, l.contactLine].map((x) => (x ? <span key={x}>{x}</span> : null))}
        </div>
      </header>
      <h2>{title}</h2>
      {about}
      {children}
    </article>
  );
}

const About = ({ h }: { h: ExamHeader }) => (
  <p className={d.sub}>
    {h.name}
    <br />
    {classOf(h)}
  </p>
);

function Signs({ signs }: { signs: ReadonlyArray<readonly string[]> }) {
  return (
    <div className={d.signs}>
      {signs.map((lines) => (
        <div key={lines.join()}>
          {lines.map((x) => (
            <span key={x}>{x}</span>
          ))}
        </div>
      ))}
    </div>
  );
}

function PaperRows({ papers, several, marks }: { papers: readonly ExamPaper[]; several: boolean; marks: boolean }) {
  return (
    <div className={d.scroll}>
      <table className={d.table}>
        <thead>
          <tr>
            <th>Date</th>
            <th>Time</th>
            <th>Subject</th>
            {several ? <th>Paper</th> : null}
            {marks ? <th className={d.num}>Full marks</th> : <th className={d.sign}>Invigilator&apos;s signature</th>}
          </tr>
        </thead>
        <tbody>
          {papers.map((p) => (
            <tr key={p.scheduleId}>
              <td className={d.keep}>{p.examDate ? `${formatIndiaDate(p.examDate)}, ${weekday(p.examDate)}` : "To be announced"}</td>
              <td className={d.keep}>{time(p)}</td>
              <td>
                {p.courseTitle} ({p.courseCode})
              </td>
              {several ? <td>{p.componentLabel}</td> : null}
              {marks ? <td className={d.num}>{writtenMarks(p)}</td> : <td />}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function HallTicketSheet({ v, head }: { v: HallTicketView; head: Paperhead }) {
  const s = v.student;
  return (
    <Sheet head={head} title="Hall Ticket" about={<About h={v.header} />} className={d.ticket}>
      <div className={d.who}>
        <dl>
          <dt>Name</dt>
          <dd>{s.name}</dd>
          <dt>Roll No.</dt>
          <dd>{s.rollNo ?? "–"}</dd>
          {v.examRoll ? (
            <>
              <dt>Exam Roll No.</dt>
              <dd>{v.examRoll}</dd>
            </>
          ) : null}
          <dt>Admission No.</dt>
          <dd>{s.admissionNo}</dd>
          {s.registrationNo ? (
            <>
              <dt>Registration No.</dt>
              <dd>{s.registrationNo}</dd>
            </>
          ) : null}
          <dt>Ticket No.</dt>
          <dd>
            HT-{v.header.examId}-{v.ticket.ticketId}
            {v.ticket.issuedOn ? `, ${formatIndiaDate(v.ticket.issuedOn)}` : ""}
          </dd>
        </dl>
        {s.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img className={d.photo} src={s.photoUrl} alt="" />
        ) : (
          <div className={d.photo}>Photo</div>
        )}
      </div>
      <PaperRows papers={v.papers} several={new Set(v.papers.map((p) => p.examTypeId)).size > 1} marks={false} />
      <ul className={d.rules}>
        <li>Bring this hall ticket to every paper.</li>
        <li>Mobile phones, notes and books are not allowed in the exam hall.</li>
      </ul>
      <Signs signs={[["Student"], principalSignatureLines(head.principalName)]} />
    </Sheet>
  );
}

const RESULT: Record<string, string> = { pass: "Pass", fail: "Not passed", absent: "Absent" };

export function MarksheetSheet({ v, head }: { v: MarksheetView; head: Paperhead }) {
  const several = new Set(v.lines.map((l) => l.componentLabel)).size > 1;
  return (
    <Sheet head={head} title="Statement of Marks" about={<About h={v.header} />}>
      <div className={d.who}>
        <dl>
          <dt>Name</dt>
          <dd>{v.student.name}</dd>
          {v.student.fatherName ? (
            <>
              <dt>Father&apos;s name</dt>
              <dd>{v.student.fatherName}</dd>
            </>
          ) : null}
          <dt>Roll No.</dt>
          <dd>{v.student.rollNo ?? "–"}</dd>
          {v.examRoll ? (
            <>
              <dt>Exam Roll No.</dt>
              <dd>{v.examRoll}</dd>
            </>
          ) : null}
          <dt>Admission No.</dt>
          <dd>{v.student.admissionNo}</dd>
          {v.student.councilEnrollmentNo ? (
            <>
              <dt>Registration No.</dt>
              <dd>{v.student.councilEnrollmentNo}</dd>
            </>
          ) : null}
        </dl>
        <dl>
          <dt>Serial No.</dt>
          <dd>{v.serialNo}</dd>
          {v.issuedOn ? (
            <>
              <dt>Issued</dt>
              <dd>{formatIndiaDate(v.issuedOn)}</dd>
            </>
          ) : null}
          {v.revisedOn ? (
            <>
              <dt>Revised</dt>
              <dd>{formatIndiaDate(v.revisedOn)}</dd>
            </>
          ) : null}
        </dl>
      </div>
      <div className={d.scroll}>
        <table className={d.table}>
          <thead>
            <tr>
              <th>Subject</th>
              {several ? <th>Paper</th> : null}
              <th className={d.num}>Full marks</th>
              <th className={d.num}>Pass marks</th>
              <th className={d.num}>Marks</th>
              <th>Result</th>
            </tr>
          </thead>
          <tbody>
            {v.lines.map((l) => (
              <tr key={l.scheduleId}>
                <td>
                  {l.courseTitle} ({l.courseCode})
                </td>
                {several ? <td>{l.componentLabel}</td> : null}
                <td className={d.num}>{l.maxMarks}</td>
                <td className={d.num}>{l.passMarks}</td>
                <td className={d.num}>{markText(l) || "–"}</td>
                <td>{RESULT[l.outcome] ?? "–"}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td colSpan={several ? 2 : 1}>Total</td>
              <td className={d.num}>{num(v.max)}</td>
              <td />
              <td className={d.num}>{num(v.total)}</td>
              <td />
            </tr>
          </tfoot>
        </table>
      </div>
      <p className={d.sums}>
        <span>
          Percentage: <strong>{num(v.pct)}%</strong>
        </span>
        {v.grade ? (
          <span>
            Grade: <strong>{v.grade}</strong>
          </span>
        ) : null}
        <span>
          Result: <strong>{RESULT[v.status] ?? "–"}</strong>
        </span>
      </p>
      <Signs signs={[["Checked by"], principalSignatureLines(head.principalName)]} />
    </Sheet>
  );
}

/** How many subjects fit on an A4 sheet across. */
const COLUMNS = 14;

export function ExamSheets({ data, head }: { data: ExamDocument; head: Paperhead }) {
  const h = data.header;
  const principal = principalSignatureLines(head.principalName);
  switch (data.doc) {
    case "timetable":
      return (
        <Sheet head={head} title="Exam Timetable" about={<About h={h} />}>
          {h.status === "draft" ? <p className={d.draft}>Draft, not published</p> : null}
          <PaperRows papers={data.papers} several={data.several} marks />
          <Signs signs={[principal]} />
        </Sheet>
      );
    case "attendance":
      return data.sheets.map(({ paper, rows }) => (
        <Sheet
          key={paper.scheduleId}
          head={head}
          title="Exam Attendance"
          about={
            <p className={d.sub}>
              {h.name}, {classOf(h)}
              <br />
              <strong>
                {paper.courseTitle} ({paper.courseCode}){data.several ? `, ${paper.componentLabel}` : ""}
              </strong>
              <br />
              {paper.examDate ? `${formatIndiaDate(paper.examDate)}, ${time(paper)}` : "No date yet"}
            </p>
          }
        >
          <div className={d.scroll}>
            <table className={d.table}>
              <thead>
                <tr>
                  <th>No.</th>
                  <th>Roll no.</th>
                  <th>Student</th>
                  <th>Answer book no.</th>
                  <th className={d.sign}>Signature</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={r.admissionNo}>
                    <td className={d.num}>{i + 1}</td>
                    <td className={d.keep}>{r.rollNo ?? r.admissionNo}</td>
                    <td>{r.name}</td>
                    <td />
                    <td>{r.sits ? "" : "No hall ticket"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className={d.sums}>
            <span>Students: {rows.length}</span>
            <span>Present: ________</span>
            <span>Absent: ________</span>
          </p>
          <Signs signs={[["Invigilator"], ["Chief invigilator"]]} />
        </Sheet>
      ));
    case "marks":
      return (
        <Sheet
          head={head}
          title="Marks List"
          about={
            <p className={d.sub}>
              {h.name}, {classOf(h)}
              <br />
              <strong>
                {data.paper.courseTitle} ({data.paper.courseCode}){data.several ? `, ${data.paper.componentLabel}` : ""}
              </strong>
              <br />
              {data.paper.examDate ? `${formatIndiaDate(data.paper.examDate)}. ` : ""}Full marks {data.paper.maxMarks}, pass marks {passMarksText(data.paper, data.categories)}
            </p>
          }
        >
          {data.paper.lockedAt ? null : <p className={d.draft}>Not submitted yet</p>}
          <div className={d.scroll}>
            <table className={d.table}>
              <thead>
                <tr>
                  <th>No.</th>
                  <th>Roll no.</th>
                  <th>Student</th>
                  <th className={d.num}>Marks</th>
                  <th>Result</th>
                </tr>
              </thead>
              <tbody>
                {data.rows.map((r, i) => (
                  <tr key={r.enrollmentId}>
                    <td className={d.num}>{i + 1}</td>
                    <td className={d.keep}>{r.rollNo ?? r.admissionNo}</td>
                    <td>{r.name}</td>
                    <td className={d.num}>{markText(r)}</td>
                    <td>{r.permitted || r.outcome !== "pending" ? (RESULT[r.outcome] ?? "") : "Not permitted"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <Signs signs={[["Subject teacher"], principal]} />
        </Sheet>
      );
    case "results": {
      const parts = Array.from({ length: Math.max(1, Math.ceil(data.papers.length / COLUMNS)) }, (_, i) => data.papers.slice(i * COLUMNS, (i + 1) * COLUMNS));
      return parts.map((papers, at) => {
        const last = at === parts.length - 1;
        const sums = papers.map((p) => paperSummary(data.rows.map((r) => r.marks[p.scheduleId])));
        return (
          <Sheet key={at} head={head} title={parts.length > 1 ? `Results, sheet ${at + 1} of ${parts.length}` : "Results"} about={<About h={h} />} className={d.wide}>
            {h.status === "published" ? null : <p className={d.draft}>Not published yet</p>}
            <div className={d.scroll}>
              <table className={d.table}>
                <thead>
                  <tr>
                    <th>Roll no.</th>
                    <th>Student</th>
                    {papers.map((p) => (
                      <th key={p.scheduleId} className={d.num}>
                        {p.courseCode}
                        {data.several ? <small>{p.componentLabel}</small> : null}
                        <small>of {p.maxMarks}</small>
                      </th>
                    ))}
                    {last ? (
                      <>
                        <th className={d.num}>Total</th>
                        <th className={d.num}>%</th>
                        <th>Grade</th>
                        <th>Result</th>
                      </>
                    ) : null}
                  </tr>
                </thead>
                <tbody>
                  {data.rows.map((r) => {
                    const done = r.status !== "not_permitted" && r.pendingPapers === 0;
                    return (
                      <tr key={r.enrollmentId}>
                        <td className={d.keep}>{r.examRoll ?? r.rollNo ?? r.admissionNo}</td>
                        <td>{r.name}</td>
                        {papers.map((p) => (
                          <td key={p.scheduleId} className={d.num}>
                            {r.marks[p.scheduleId] ? markText(r.marks[p.scheduleId]) || "–" : "–"}
                          </td>
                        ))}
                        {last ? (
                          <>
                            <td className={d.num}>{done ? `${num(r.total)}/${num(r.max)}` : r.status === "not_permitted" ? "–" : num(r.total)}</td>
                            <td className={d.num}>{done ? num(r.pct) : "–"}</td>
                            <td>{done ? (r.grade ?? "–") : "–"}</td>
                            <td>{resultWord(r)}</td>
                          </>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
                <tfoot>
                  <tr>
                    <td colSpan={2}>Average</td>
                    {sums.map((x, i) => (
                      <td key={papers[i].scheduleId} className={d.num}>
                        {x.average ?? "–"}
                      </td>
                    ))}
                    {last ? <td colSpan={4} /> : null}
                  </tr>
                  <tr>
                    <td colSpan={2}>Not passed</td>
                    {sums.map((x, i) => (
                      <td key={papers[i].scheduleId} className={d.num}>
                        {x.notPassed}
                      </td>
                    ))}
                    {last ? <td colSpan={4} /> : null}
                  </tr>
                </tfoot>
              </table>
            </div>
            <p className={d.key}>{[...new Map(papers.map((p) => [p.courseCode, `${p.courseCode}: ${p.courseTitle}`])).values()].join(". ")}. AB: absent.</p>
            <Signs signs={[["Checked by"], principal]} />
          </Sheet>
        );
      });
    }
    case "duties":
      return (
        <Sheet head={head} title="Invigilation Duties" about={<About h={h} />}>
          <div className={d.scroll}>
            <table className={d.table}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Time</th>
                  <th>Subject</th>
                  <th>On duty</th>
                  <th className={d.sign}>Signature</th>
                </tr>
              </thead>
              <tbody>
                {data.papers.flatMap(({ paper, duties }) =>
                  (duties.length ? duties : [null]).map((x, i) => (
                    <tr key={`${paper.scheduleId}-${x?.staffId ?? 0}`}>
                      {i === 0 ? (
                        <>
                          <td rowSpan={duties.length || 1} className={d.keep}>
                            {paper.examDate ? formatIndiaDate(paper.examDate) : "–"}
                          </td>
                          <td rowSpan={duties.length || 1} className={d.keep}>
                            {time(paper)}
                          </td>
                          <td rowSpan={duties.length || 1}>
                            {paper.courseTitle} ({paper.courseCode})
                          </td>
                        </>
                      ) : null}
                      <td>{x ? `${x.staffName}${x.role === "invigilator" ? "" : `, ${x.roleLabel.toLowerCase()}`}` : "Nobody yet"}</td>
                      <td />
                    </tr>
                  )),
                )}
              </tbody>
            </table>
          </div>
          <Signs signs={[principal]} />
        </Sheet>
      );
    case "tickets":
      return data.tickets.map((v) => <HallTicketSheet key={v.ticket.ticketId} v={v} head={head} />);
    case "marksheets":
      return data.sheets.map((v) => <MarksheetSheet key={v.marksheetId} v={v} head={head} />);
  }
}
