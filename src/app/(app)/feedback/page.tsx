import { MessageSquareText } from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import { Answered, loadFormChoices, percent, plural, Stars, whoText } from "@/components/feedback/feedback-parts";
import f from "@/components/feedback/feedback.module.css";
import { NewFormButton } from "@/components/feedback/form-dialogs";
import { SkyBand, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAuth } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { formHref, FORMS_PATH, FORMS_VIEW, getFormOptions, getFormResults, listForms } from "@/lib/feedback";
import { FEEDBACK_TYPE_LABELS, isFinished, overallAverage } from "@/lib/feedback-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

const daysBetween = (from: string, to: string) => Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
const closesText = (left: number, on: string) => (left === 0 ? "Closes today" : left === 1 ? "Closes tomorrow" : left <= 7 ? `Closes in ${left} days` : `Closes on ${formatIndiaDate(on)}`);

/** What students are answering now, what closes soon and the newest results. */
export default async function FeedbackOverviewPage() {
  const user = await requireAuth();
  if (!hasAnyPermission(user, FORMS_VIEW)) redirect(hasPermission(user, "student.self.view") ? "/feedback/my" : "/feedback/about-me");
  const manages = hasPermission(user, "feedback.form.manage");
  const seesForms = manages || hasPermission(user, "feedback.form.view");
  const seesResults = hasPermission(user, "feedback.result.view");
  const today = todayKolkataIso();
  const [{ ays }, choices] = await Promise.all([getFormOptions(), manages ? loadFormChoices() : null]);
  const forms = await listForms(null);
  const year = ays[0]?.ayId;
  const open = forms.filter((x) => x.phase === "open").sort((x, y) => x.closesOn!.localeCompare(y.closesOn!));
  const drafts = forms.filter((x) => x.phase === "draft");
  const waiting = forms.filter((x) => x.phase === "scheduled");
  const closed = forms.filter((x) => isFinished(x.phase));
  const latest = seesResults
    ? await Promise.all(
        closed
          .toSorted((x, y) => (y.closedAt ?? y.closesOn!).localeCompare(x.closedAt ?? x.closesOn!))
          .slice(0, 5)
          .map(async (x) => ({ ...x, average: overallAverage((await getFormResults(x)).blocks) })),
      )
    : [];
  const students = open.reduce((n, x) => n + x.counts.students, 0);
  const finished = open.reduce((n, x) => n + x.counts.finished, 0);

  return (
    <SkyPage>
      <SkyHero badge="Feedback" title="Feedback" actions={choices ? <NewFormButton choices={choices} /> : null} />
      {forms.length === 0 ? (
        <section className={`${sky.card} ${sky.rise}`}>
          <SkyEmpty icon={<MessageSquareText size={26} />} title="No feedback forms yet" text="Ask students about their teachers, their subjects or the college." />
        </section>
      ) : (
        <>
          <div className={`${a.bandWrap} ${sky.rise}`}>
            <SkyBand
              label="Feedback now"
              items={[
                { label: "Open now", value: open.length, href: `${FORMS_PATH}?status=open` },
                { label: "Answered everything", value: students > 0 ? `${percent(finished, students)}%` : "–" },
                { label: drafts.length === 1 ? "Draft" : "Drafts", value: drafts.length, href: `${FORMS_PATH}?status=draft` },
                { label: "Closed this year", value: closed.filter((x) => x.ayId === year).length, href: `${FORMS_PATH}?status=closed` },
              ]}
            />
          </div>
          <div className={f.columns}>
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>Open now</h2>
              </div>
              {open.length === 0 ? (
                <p className={f.none}>
                  {waiting.length > 0 ? `No form is open. The next one opens on ${formatIndiaDate(waiting.map((x) => x.opensOn!).sort()[0])}.` : "No form is open."}
                </p>
              ) : (
                <ul className={f.rows}>
                  {open.map((x) => {
                    const left = daysBetween(today, x.closesOn!);
                    return (
                      <li key={x.formId}>
                        <Link href={formHref(x.formId, seesForms ? "answered" : "results")}>
                          <span>
                            {x.title}
                            <small>
                              <span className={left <= 3 ? f.soon : undefined}>{closesText(left, x.closesOn!)}</span>, {x.counts.finished} of {plural(x.counts.students, "student")} finished
                            </small>
                          </span>
                          <Answered counts={x.counts} />
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            {seesResults ? (
              <section className={`${sky.card} ${sky.rise}`}>
                <div className={st.head}>
                  <h2>Latest results</h2>
                </div>
                {latest.length === 0 ? (
                  <p className={f.none}>Results come when a form closes.</p>
                ) : (
                  <ul className={f.rows}>
                    {latest.map((x) => (
                      <li key={x.formId}>
                        <Link href={formHref(x.formId, "results")}>
                          <span>
                            {x.title}
                            <small>
                              {FEEDBACK_TYPE_LABELS[x.formType]}, {whoText(x)}, {percent(x.counts.answered, x.counts.asked)}% answered
                            </small>
                          </span>
                          {x.average === null ? <span className={f.muted}>Too few answers</span> : <Stars average={x.average} />}
                        </Link>
                      </li>
                    ))}
                  </ul>
                )}
              </section>
            ) : null}
          </div>
        </>
      )}
    </SkyPage>
  );
}
