import { notFound, redirect } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import { Answered, FormHead, percent, plural } from "@/components/feedback/feedback-parts";
import f from "@/components/feedback/feedback.module.css";
import { RemindButton } from "@/components/feedback/form-dialogs";
import { SkyBand, SkyBanner, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formHref, getFormHeader, getFormProgress } from "@/lib/feedback";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** How many students answered, batch by batch. Names only for a form that keeps names. */
export default async function FormAnsweredPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requireAnyPermission(["feedback.form.view", "feedback.form.manage"]), params, searchParams]);
  const form = /^\d{1,9}$/.test(id) ? await getFormHeader(Number(id)) : null;
  if (!form) notFound();
  if (form.phase === "draft") redirect(formHref(form.formId));
  const { counts, batches, withoutLogin, remindedOn, pending } = await getFormProgress(form);
  const left = counts.students - counts.finished;
  const remindedToday = remindedOn === todayKolkataIso();
  const canRemind = form.phase === "open" && left > 0 && !remindedToday && hasPermission(user, "feedback.form.manage");

  return (
    <SkyPage>
      <FormHead form={form} user={user} active="answered" answered={counts.answered} extra={canRemind ? <RemindButton formId={form.formId} students={left} /> : null} />
      <SkyBanner tone="ok" message={sp.notice} />
      <div className={`${a.bandWrap} ${sky.rise}`}>
        <SkyBand
          label="Answered"
          items={[
            { label: counts.students === 1 ? "Student asked" : "Students asked", value: counts.students },
            { label: "Finished", value: counts.finished },
            ...(form.formType === "general" ? [] : [{ label: "Partly", value: counts.started }]),
            { label: "Not started", value: counts.students - counts.finished - counts.started },
          ]}
        />
      </div>
      {withoutLogin > 0 ? <p className={`${f.muted} ${f.gap}`}>{plural(withoutLogin, "more student")} {withoutLogin === 1 ? "has" : "have"} no login and can&rsquo;t answer.</p> : null}
      <div className={f.stack}>
        <section className={`${sky.card} ${sky.rise}`}>
          <div className={st.head}>
            <h2>Batches</h2>
            {remindedOn ? <span className={f.muted}>Last reminder {remindedToday ? "today" : `on ${formatIndiaDate(remindedOn)}`}</span> : null}
          </div>
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Batch</th>
                  <th scope="col">Answers</th>
                  <th scope="col" className={sky.num}>Asked</th>
                  <th scope="col" className={sky.num}>Finished</th>
                  <th scope="col" className={sky.num}>Not finished</th>
                </tr>
              </thead>
              <tbody>
                {batches.map((b) => (
                  <tr key={b.batchName}>
                    <td>
                      <b>{b.batchName}</b>
                    </td>
                    <td data-label="Answers">
                      <Answered counts={b} />
                    </td>
                    <td data-label="Asked" className={sky.num}>{b.students}</td>
                    <td data-label="Finished" className={sky.num}>
                      {b.finished} ({percent(b.finished, b.students)}%)
                    </td>
                    <td data-label="Not finished" className={sky.num}>{b.students - b.finished}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        {pending.length > 0 ? (
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={st.head}>
              <h2>Not finished</h2>
            </div>
            <div className={sky.tableWrap}>
              <table className={sky.table}>
                <thead>
                  <tr>
                    <th scope="col">Student</th>
                    <th scope="col">Batch</th>
                    <th scope="col" className={sky.num}>Still to answer</th>
                  </tr>
                </thead>
                <tbody>
                  {pending.map((p) => (
                    <tr key={p.userId}>
                      <td>
                        <b>{p.name}</b>
                        <span className={f.sub}>{p.admissionNo}</span>
                      </td>
                      <td data-label="Batch">{p.batchName}</td>
                      <td data-label="Still to answer" className={sky.num}>
                        {p.left} of {p.asked}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        ) : null}
      </div>
    </SkyPage>
  );
}
