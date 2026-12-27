import { MessageSquareText } from "lucide-react";
import { notFound, redirect } from "next/navigation";

import { FormHead } from "@/components/feedback/feedback-parts";
import f from "@/components/feedback/feedback.module.css";
import { AddQuestionsButton, QuestionTools } from "@/components/feedback/form-dialogs";
import { QuestionFields } from "@/components/feedback/question-fields";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { SkyBanner, SkyEmpty, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formHref, FORMS_VIEW, getFormHeader, getFormProgress, getQuestions } from "@/lib/feedback";
import { ANSWER_LABELS, MAX_QUESTIONS } from "@/lib/feedback-rules";

export const dynamic = "force-dynamic";

/** A form's questions: changed while it is a draft, only read after that. */
export default async function FormQuestionsPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ notice?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requireAnyPermission(FORMS_VIEW), params, searchParams]);
  const form = /^\d{1,9}$/.test(id) ? await getFormHeader(Number(id)) : null;
  if (!form) notFound();
  const manages = hasPermission(user, "feedback.form.manage");
  if (!manages && !hasPermission(user, "feedback.form.view")) redirect(formHref(form.formId, "results"));
  const draft = form.phase === "draft";
  const [questions, progress] = await Promise.all([getQuestions(form.formId), draft ? null : getFormProgress(form)]);
  const edits = manages && draft;

  return (
    <SkyPage>
      <FormHead form={form} user={user} active="questions" answered={progress?.counts.answered ?? null} />
      <SkyBanner tone="ok" message={sp.notice} />
      <section className={`${sky.card} ${sky.rise}`}>
        <div className={st.head}>
          <h2>{questions.length === 1 ? "1 question" : `${questions.length} questions`}</h2>
          <div className={f.tools}>
            {questions.length > 0 ? (
              <SkyDialogButton label="Preview" title="What a student sees" className={`${sky.button} ${sky.ghost} ${sky.small}`}>
                <div className={f.preview}>
                  {form.instructions ? <p className={f.note}>{form.instructions}</p> : null}
                  <QuestionFields questions={questions} />
                </div>
                <div className={sky.dialogActions}>
                  <SkyCancel label="Close" />
                </div>
              </SkyDialogButton>
            ) : null}
            {edits && questions.length < MAX_QUESTIONS ? <AddQuestionsButton formId={form.formId} /> : null}
          </div>
        </div>
        {questions.length === 0 ? (
          <SkyEmpty icon={<MessageSquareText size={26} />} title="No questions yet" text={edits ? "Add at least one before publishing." : undefined} />
        ) : (
          <ol className={f.questions}>
            {questions.map((q, i) => (
              <li key={q.questionId}>
                <span className={f.no}>{i + 1}</span>
                <span className={f.question}>
                  {q.questionText}
                  <small>
                    {ANSWER_LABELS[q.answerType === "text" ? "text" : "rating"]}
                    {q.isRequired ? "" : ", can be left empty"}
                  </small>
                </span>
                {edits ? <QuestionTools formId={form.formId} question={q} first={i === 0} last={i === questions.length - 1} /> : null}
              </li>
            ))}
          </ol>
        )}
      </section>
    </SkyPage>
  );
}
