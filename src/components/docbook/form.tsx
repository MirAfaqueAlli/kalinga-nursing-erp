import type { ReactNode } from "react";

import { SkyHero, SkyPage } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";
import type { DocbookForm } from "@/lib/docbook-form";
import type { HourBlock, MarkTable } from "@/lib/docbook-form-rules";

import f from "./form.module.css";
import { DocbookSheets } from "./sheets";

const Tick = () => (
  <svg viewBox="0 0 12 10" className={f.tick} role="img" aria-label="Yes">
    <path d="M1 5.5 4.2 9 11 1" fill="none" stroke="currentColor" strokeWidth="1.5" />
  </svg>
);

/** A label with its value on a line; an empty line can be filled in by hand. A long text also uses the width under its label. */
const Line = ({ label, children }: { label: string; children: string }) => (
  <div className={children.length > 45 ? f.long : f.line}>
    <span>{label}</span> <b>{children || "\u00a0"}</b>
  </div>
);

/** `side`: the year's label, in the first row of the year. */
function HourRows({ block, side }: { block: HourBlock; side: ReactNode }) {
  const t = block.total;
  return (
    <>
      {block.title ? (
        <tr>
          {side}
          <th colSpan={5} scope="rowgroup" className={f.part}>
            {block.title}
          </th>
        </tr>
      ) : null}
      {block.rows.map((r, i) => (
        <tr key={i}>
          {i === 0 && !block.title ? side : null}
          <td className={f.subject}>
            <span className={f.no}>{i + 1}.</span>
            {r.title}
          </td>
          <td className={f.mid}>{r.theory}</td>
          <td className={f.mid}>{r.theoryGot}</td>
          <td className={f.mid}>{r.practical}</td>
          <td className={f.mid}>{r.practicalGot}</td>
        </tr>
      ))}
      <tr className={f.total}>
        {block.rows.length === 0 && !block.title ? side : null}
        <td>
          <span className={f.sum}>
            TOTAL <i>{block.all}</i>
          </span>
        </td>
        <td className={f.mid}>{t.theory}</td>
        <td className={f.mid}>{t.theoryGot}</td>
        <td className={f.mid}>{t.practical}</td>
        <td className={f.mid}>{t.practicalGot}</td>
      </tr>
    </>
  );
}

const hourRowCount = (blocks: readonly HourBlock[]) => blocks.reduce((n, b) => n + b.rows.length + (b.title ? 2 : 1), 0);

/** The year, written upwards. */
const Side = ({ label, second }: { label: string; second?: string }) => (
  <span>
    {label}
    {second ? (
      <>
        <br />
        {second}
      </>
    ) : null}
  </span>
);

function MarkRows({ label, second, table }: { label: string; second?: string; table: MarkTable }) {
  return (
    <>
      {table.rows.map((r, i) => (
        <tr key={r.label}>
          {i === 0 ? (
            <th scope="rowgroup" rowSpan={table.rows.length + 1} className={f.side}>
              <Side label={label} second={second} />
            </th>
          ) : null}
          <td className={f.keep}>{r.label}</td>
          <td className={f.mid}>{r.internalMax || ""}</td>
          <td className={f.mid}>{r.internalGot}</td>
          <td className={f.mid}>{r.examMax || ""}</td>
          <td className={f.mid}>{r.examGot}</td>
          <td className={f.mid}>{r.max}</td>
          <td className={f.mid}>{r.got}</td>
        </tr>
      ))}
      <tr className={f.total}>
        <td>Total</td>
        <td className={f.mid}>{table.internalMax || ""}</td>
        <td />
        <td className={f.mid}>{table.examMax || ""}</td>
        <td />
        <td className={f.mid}>{table.max || ""}</td>
        <td className={f.mid}>{table.got}</td>
      </tr>
    </>
  );
}

const EDUCATION_ROWS = 4;

/** The college's cumulative record of one GNM student: one page, in the order of the printed form. */
export function DocbookSheet({ d, college }: { d: DocbookForm; college: { name: string; logoUrl: string | null } }) {
  const education = [...d.education, ...Array.from({ length: Math.max(0, EDUCATION_ROWS - d.education.length) }, () => null)];
  const last = d.board.filter((b) => b.part);
  const lastMarks = d.marks.length - 1;
  return (
    <article className={f.sheet} aria-label={`Docbook of ${d.name}`}>
      <header className={f.head}>
        <div className={f.logo}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          {college.logoUrl ? <img src={college.logoUrl} alt="" /> : null}
        </div>
        <div className={f.title}>
          <h1>{college.name}</h1>
          <p>Cumulative record of {d.programme} students</p>
        </div>
        {d.photoUrl ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={d.photoUrl} alt={`Photo of ${d.name}`} className={f.photo} />
        ) : (
          <div className={f.photo}>Photo</div>
        )}
        <div className={f.who}>
          <Line label="Name of the Student">{d.name}</Line>
          <Line label="Name of the Father:">{d.father}</Line>
          <div className={f.two}>
            <Line label="P.O.:">{d.postOffice}</Line>
            <Line label="Dist:">{d.district}</Line>
          </div>
          <Line label="Telephone No.:">{d.phone}</Line>
          <Line label="Date of Birth">{d.dob}</Line>
          <Line label="Category:">{d.category}</Line>
          <Line label="Religion">{d.religion}</Line>
          <Line label="Date of Admission:">{d.admittedOn}</Line>
        </div>
      </header>

      <div className={f.cols}>
        <section>
          <h2>Record of general education</h2>
          <table>
            <thead>
              <tr>
                <th>Academic Qualification</th>
                <th style={{ width: "46%" }}>Name of the Institution</th>
                <th>Year of Passing</th>
                <th>% Obtained</th>
              </tr>
            </thead>
            <tbody>
              {education.map((e, i) => (
                <tr key={i}>
                  <td>{e?.qualification}</td>
                  <td>{e?.institution}</td>
                  <td className={f.mid}>{e?.year}</td>
                  <td className={f.mid}>{e?.percent}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section>
          <h2>Leave status</h2>
          <table>
            <thead>
              <tr>
                <th rowSpan={2} style={{ width: "12%" }}>
                  Year
                </th>
                <th colSpan={2}>Annual Leave</th>
                <th colSpan={2}>Sick Leave</th>
                <th rowSpan={2} style={{ width: "28%" }}>
                  Preparatory Leave
                </th>
                <th rowSpan={2} style={{ width: "16%" }}>
                  Remarks
                </th>
              </tr>
              <tr>
                <th>Total</th>
                <th>Availed</th>
                <th>Total</th>
                <th>Availed</th>
              </tr>
            </thead>
            <tbody>
              {d.leave.map((y) => (
                <tr key={y.label}>
                  <th scope="row">{y.label}</th>
                  <td className={`${f.mid} ${f.keep}`}>{y.annualTotal}</td>
                  <td className={`${f.mid} ${f.keep}`}>{y.annualTaken}</td>
                  {y.noSickLeave ? (
                    <td colSpan={2} className={f.mid}>
                      No sick leave
                    </td>
                  ) : (
                    <>
                      <td className={`${f.mid} ${f.keep}`}>{y.sickTotal}</td>
                      <td className={`${f.mid} ${f.keep}`}>{y.sickTaken}</td>
                    </>
                  )}
                  <td className={f.mid}>{y.studyLeave}</td>
                  <td>{y.remarks}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      </div>

      <section className={f.attendance}>
        <h2>Percentage of attendance</h2>
        <table>
          <colgroup>
            <col style={{ width: "5%" }} />
            <col />
            <col style={{ width: "15.5%" }} />
            <col style={{ width: "11.5%" }} />
            <col style={{ width: "22%" }} />
            <col style={{ width: "11.5%" }} />
          </colgroup>
          <thead>
            <tr>
              <th rowSpan={2}>YEAR</th>
              <th rowSpan={2}>SUBJECT</th>
              <th colSpan={2}>THEORY</th>
              <th colSpan={2}>PRACTICAL</th>
            </tr>
            <tr>
              <th>Recommended hour</th>
              <th>Obtained hour</th>
              <th>Recommended hour</th>
              <th>Obtained hour</th>
            </tr>
          </thead>
          {d.hours.map((y) => (
            <tbody key={y.yearNo}>
              {y.blocks.map((b, i) => (
                <HourRows
                  key={i}
                  block={b}
                  side={
                    i === 0 ? (
                      <th scope="rowgroup" rowSpan={hourRowCount(y.blocks)} className={f.side}>
                        <span>{y.label}</span>
                      </th>
                    ) : null
                  }
                />
              ))}
            </tbody>
          ))}
        </table>
      </section>

      <div className={`${f.cols} ${f.exams}`}>
        <section>
          <h2>Result of examination</h2>
          <table>
            <colgroup>
              <col style={{ width: "8%" }} />
              <col style={{ width: "17%" }} />
              <col style={{ width: "9.5%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "9.5%" }} />
              <col style={{ width: "14%" }} />
              <col style={{ width: "12%" }} />
              <col style={{ width: "16%" }} />
            </colgroup>
            <thead>
              <tr>
                <th rowSpan={2}>Year</th>
                <th rowSpan={2}>Subject</th>
                <th colSpan={2}>Internal Marks</th>
                <th colSpan={2}>Council Marks</th>
                <th rowSpan={2}>Total Marks</th>
                <th rowSpan={2}>Marks Obtained</th>
              </tr>
              <tr>
                <th>Total</th>
                <th>Obtained</th>
                <th>Total</th>
                <th>Obtained</th>
              </tr>
            </thead>
            <tbody>
              {d.marks.map((m, i) => (
                <MarkRows key={m.label} label={m.label} second={i === lastMarks ? "Paper-I" : undefined} table={m.table} />
              ))}
              {d.school.table.rows.length > 0 ? (
                <>
                  <tr>
                    <th scope="rowgroup" rowSpan={d.school.table.rows.length + 3} className={f.side}>
                      <Side label={d.school.label} second="Paper-II" />
                    </th>
                    <th colSpan={7} className={f.part}>
                      {d.school.label} Paper - II (School Examination)
                    </th>
                  </tr>
                  <tr>
                    <th className={f.part}>Subject</th>
                    <th colSpan={2} className={f.part}>
                      Term Assessment
                    </th>
                    <th colSpan={2} className={f.part}>
                      School Exam.
                    </th>
                    <th className={f.part}>Total</th>
                    <th className={f.part}>Remarks</th>
                  </tr>
                  {d.school.table.rows.map((r) => (
                    <tr key={r.label}>
                      <td>{r.label}</td>
                      <td colSpan={2} className={f.mid}>
                        {r.internalMax || ""}
                      </td>
                      <td colSpan={2} className={f.mid}>
                        {r.examMax || ""}
                      </td>
                      <td className={f.mid}>{r.max}</td>
                      <td className={f.mid}>{r.got}</td>
                    </tr>
                  ))}
                  <tr className={f.total}>
                    <td>Total</td>
                    <td colSpan={2} className={f.mid}>
                      {d.school.table.internalMax || ""}
                    </td>
                    <td colSpan={2} className={f.mid}>
                      {d.school.table.examMax || ""}
                    </td>
                    <td className={f.mid}>{d.school.table.max}</td>
                    <td className={f.mid}>{d.school.table.got}</td>
                  </tr>
                </>
              ) : null}
            </tbody>
          </table>
        </section>

        <section className={f.right}>
          <h2>Summary of examination</h2>
          <table>
            <thead>
              <tr>
                <th>Year</th>
                <th>Roll No.</th>
                <th>Date of Publication</th>
                <th>Total Mark</th>
                <th>Obtained Marks</th>
                <th>% of Marks</th>
                <th>Division</th>
              </tr>
            </thead>
            <tbody>
              {d.summary.map((y) => (
                <tr key={y.label}>
                  <th scope="row">{y.label}</th>
                  <td className={f.mid}>{y.rollNo}</td>
                  <td className={f.mid}>{y.published}</td>
                  <td className={f.mid}>{y.total}</td>
                  <td className={f.mid}>{y.got}</td>
                  <td className={f.mid}>{y.pct}</td>
                  <td />
                </tr>
              ))}
            </tbody>
          </table>

          <table className={f.board}>
            <thead>
              <tr>
                <th rowSpan={2}>Board Exam.</th>
                {d.board
                  .filter((b) => !b.part)
                  .map((b) => (
                    <th key={b.label} rowSpan={2}>
                      {b.label}
                    </th>
                  ))}
                {last.length > 0 ? <th colSpan={last.length}>{last[0].label}</th> : null}
                <th>Whole Agg.</th>
              </tr>
              <tr>
                {last.map((b) => (
                  <th key={b.part}>{b.part.toUpperCase()}</th>
                ))}
                <th>{d.whole.total}</th>
              </tr>
            </thead>
            <tbody>
              <tr>
                <th scope="row">Attempt</th>
                {d.board.map((b, i) => (
                  <td key={i} className={f.mid}>
                    {b.attempted ? <Tick /> : null}
                  </td>
                ))}
                <td rowSpan={3} className={f.mid}>
                  {d.whole.got ? (
                    <>
                      {d.whole.got}
                      <br />
                      {d.whole.pct}
                    </>
                  ) : null}
                </td>
              </tr>
              <tr>
                <th scope="row">Repeat</th>
                {d.board.map((b, i) => (
                  <td key={i} className={f.mid}>
                    {b.repeat}
                  </td>
                ))}
              </tr>
              <tr>
                <th scope="row">Rank</th>
                {d.board.map((b, i) => (
                  <td key={i} className={f.mid}>
                    {b.rank}
                  </td>
                ))}
              </tr>
            </tbody>
          </table>

          <div className={f.lines}>
            <Line label="Monetary help received:">{d.monetaryHelp}</Line>
            <Line label="Extracurricular activity if any:">{d.activities}</Line>
            <Line label="Special awards received if any:">{d.awards}</Line>
          </div>
          <div className={f.end}>
            <div className={f.lines}>
              <Line label="Date of completion:">{d.completedOn}</Line>
              <Line label="Date of registration:">{d.registeredOn}</Line>
              {/* Given by the council, not kept in the ERP: written by hand. */}
              <Line label="Regd. No.:">{""}</Line>
            </div>
            <div className={f.sign}>Signature of the Principal</div>
          </div>
        </section>
      </div>
    </article>
  );
}

/** The page around the sheets: a bar on the screen, only the sheets on paper, one page each. */
export function DocbookPrintView({ back, badgeText, title, text, children }: { back: string; badgeText?: string; title: string; text?: string; children: ReactNode }) {
  return (
    <div>
      <style>{`@media print { @page { size: A4 portrait; margin: 7mm; } }`}</style>
      <div className={f.screen}>
        <SkyPage>
          <SkyHero back={{ href: back }} badge="Docbook" badgeText={badgeText} title={title} text={text} actions={<PrintButton doc="docbook" label="Print or save as PDF" />} />
        </SkyPage>
      </div>
      <DocbookSheets>{children}</DocbookSheets>
    </div>
  );
}
