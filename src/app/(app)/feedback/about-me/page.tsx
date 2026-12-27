import { MessageSquareText } from "lucide-react";

import { audienceText, plural, QuestionResults, tooFew } from "@/components/feedback/feedback-parts";
import f from "@/components/feedback/feedback.module.css";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAuth } from "@/lib/auth";
import { getResultsAboutMe } from "@/lib/feedback";
import { stars } from "@/lib/feedback-rules";

export const dynamic = "force-dynamic";

/** A teacher's own stars from closed forms. Written answers stay with the Principal. */
export default async function FeedbackAboutMePage() {
  const user = await requireAuth();
  const { enabled, staffId, minResponses, forms } = await getResultsAboutMe(user.userId);
  const empty = !enabled ? "The college does not show these results to teachers." : !staffId ? "This page is for teachers." : "Stars show here when a form about you or your subjects has closed.";
  return (
    <SkyPage>
      <SkyHero badge="Feedback" title="About My Teaching" text="The stars students gave. Nobody sees who gave them." />
      {forms.length === 0 ? (
        <section className={`${sky.card} ${sky.rise}`}>
          <SkyEmpty icon={<MessageSquareText size={26} />} title="Nothing to show" text={empty} />
        </section>
      ) : (
        <div className={f.stack}>
          {forms.flatMap(({ form, blocks }) =>
            blocks.map((b) => (
              <section key={`${form.formId}:${b.key}`} className={`${sky.card} ${sky.rise}`}>
                <div className={st.head}>
                  <h2>
                    {form.formType === "course" ? b.label : form.title}
                    <small>
                      {form.formType === "course" ? `${form.title}, ` : ""}
                      {audienceText(form)}
                    </small>
                  </h2>
                  {b.shown ? (
                    <b>
                      {stars(b.average)} ★ <span className={f.muted}>from {plural(b.answered, "student")}</span>
                    </b>
                  ) : null}
                </div>
                {b.shown ? <QuestionResults questions={b.questions} /> : <p className={f.none}>{tooFew(b, minResponses)}</p>}
              </section>
            )),
          )}
        </div>
      )}
    </SkyPage>
  );
}
