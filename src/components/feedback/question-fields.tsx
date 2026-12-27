import s from "@/components/sky/sky.module.css";
import { RATING_LABELS } from "@/lib/feedback-rules";

import f from "./feedback.module.css";

type Question = { questionId: number; questionText: string; answerType: string; isRequired: boolean };

/** The questions as a student answers them; also the preview of a form. */
export function QuestionFields({ questions }: { questions: readonly Question[] }) {
  return (
    <ol className={f.answer}>
      {questions.map((q, i) => {
        const name = `q${q.questionId}`;
        const ask = (
          <>
            {i + 1}. {q.questionText}
            {q.isRequired ? null : <span className={f.optional}>if you like</span>}
          </>
        );
        return (
          <li key={q.questionId}>
            {q.answerType === "rating" ? (
              <fieldset>
                <legend>{ask}</legend>
                <div className={f.stars}>
                  {[1, 2, 3, 4, 5].map((n) => (
                    <label key={n}>
                      <input type="radio" name={name} value={n} />
                      <b>{n} ★</b>
                      {RATING_LABELS[n]}
                    </label>
                  ))}
                </div>
              </fieldset>
            ) : (
              <>
                <label className={f.ask} htmlFor={name}>
                  {ask}
                </label>
                <textarea id={name} name={name} rows={3} maxLength={2000} className={s.textarea} />
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}
