import x from "@/components/exams/exams.module.css";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import { requirePermission } from "@/lib/auth";
import { ordinalYear } from "@/lib/batch-rules";
import { getClinicalMarksConfig, listClinicalMarksCourses, listExamTypeNames } from "@/lib/clinical-marks";

import { saveClinicalMarksConfigAction } from "../actions";

export const dynamic = "force-dynamic";

/** How clinical records turn into practical internal marks. */
export default async function ClinicalMarksPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  await requirePermission("exams.exam.manage");
  const [sp, cfg, examTypes] = await Promise.all([searchParams, getClinicalMarksConfig(), listExamTypeNames()]);
  const courses = await listClinicalMarksCourses(cfg.examType);
  const known = examTypes.includes(cfg.examType);
  const percent = { type: "number", min: 0, max: 100, className: sky.input } as const;

  return (
    <SkyPage>
      <SkyHero back={{ href: "/exams" }} badge="Exams" title="Clinical marks" text="Practical internal marks worked out from clinical evaluations and case studies. The teacher sees them while entering marks and decides." />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      <form action={saveClinicalMarksConfigAction} className={sky.stack}>
        <section className={`${sky.card} ${sky.cardPad} ${sky.rise}`}>
          {known ? null : <p className={x.warn}>There is no exam type called “{cfg.examType}”, so clinical marks are not used. Choose another.</p>}
          <div className={`${sky.fieldGrid} ${known ? "" : x.below}`}>
            <label className={sky.span2}>
              <span className={sky.label}>Exam type</span>
              <select name="examType" required defaultValue={known ? cfg.examType : ""} className={sky.select}>
                <option value="" disabled>
                  Choose
                </option>
                {examTypes.map((name) => (
                  <option key={name}>{name}</option>
                ))}
              </select>
            </label>
            <label>
              <span className={sky.label}>Evaluations, %</span>
              <input name="evaluation" required defaultValue={cfg.split.evaluation} {...percent} />
            </label>
            <label>
              <span className={sky.label}>Case studies, %</span>
              <input name="caseStudies" required defaultValue={cfg.split.caseStudies} {...percent} />
            </label>
          </div>
          <div className={x.boxes}>
            <label>
              <input type="checkbox" name="enabled" defaultChecked={cfg.enabled} /> Use clinical records for these marks
            </label>
            <label>
              <input type="checkbox" name="roundToWhole" defaultChecked={cfg.roundToWhole} /> Round to whole marks
            </label>
          </div>
        </section>
        {courses.length > 0 ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <h2 className={x.typeName}>Subjects that differ</h2>
            <p className={x.under}>Leave empty to use {cfg.split.evaluation}% and {cfg.split.caseStudies}%.</p>
            <div className={`${sky.tableWrap} ${x.flat}`}>
              <table className={sky.table}>
                <thead>
                  <tr>
                    <th>Subject</th>
                    <th>Course</th>
                    <th className={sky.num}>Marks</th>
                    <th>Evaluations, %</th>
                    <th>Case studies, %</th>
                  </tr>
                </thead>
                <tbody>
                  {courses.map((c) => {
                    const own = cfg.courses[String(c.ccId)];
                    return (
                      <tr key={c.ccId}>
                        <td className={x.subject}>
                          <strong>{c.title}</strong>
                          <small>{c.code}</small>
                        </td>
                        <td>
                          {c.programmeName}, {ordinalYear(c.yearNo)}
                        </td>
                        <td className={sky.num} data-label="Marks">
                          {c.maxMarks}
                        </td>
                        <td data-label="Evaluations, %">
                          <input name={`ev_${c.ccId}`} defaultValue={own?.evaluation ?? ""} aria-label={`Evaluations for ${c.title}`} {...percent} className={`${sky.input} ${x.short}`} />
                        </td>
                        <td data-label="Case studies, %">
                          <input name={`cs_${c.ccId}`} defaultValue={own?.caseStudies ?? ""} aria-label={`Case studies for ${c.title}`} {...percent} className={`${sky.input} ${x.short}`} />
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
        <div className={x.saveBar}>
          <div>
            <span>Marks already saved don&apos;t change.</span>
            <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Saving…">
              Save
            </SkySubmit>
          </div>
        </div>
      </form>
    </SkyPage>
  );
}
