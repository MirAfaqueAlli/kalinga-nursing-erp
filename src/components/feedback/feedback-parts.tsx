import type { ReactNode } from "react";

import { SkyHero, sky, type BandItem } from "@/components/sky/kit";
import { hasPermission } from "@/lib/auth/can";
import { formHref, FORMS_PATH, getFormOptions, getPublishPreview, istDay, listForms, type FormHeader } from "@/lib/feedback";
import { FEEDBACK_TYPE_LABELS, FORM_PHASE_LABELS, RATING_LABELS, stars, TARGET_WORD, type Counts, type FormPhase, type QuestionResult, type TargetResult } from "@/lib/feedback-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

import f from "./feedback.module.css";
import { ChangeFormButton, CloseButton, DeleteDraftButton, NewFormButton, PublishButton, TakeBackButton, type FormChoices, type FormValues } from "./form-dialogs";

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
export const percent = (part: number, whole: number) => (whole > 0 ? Math.floor((part / whole) * 100) : 0);

const TONE: Record<FormPhase, string> = { draft: sky.pillGrey, scheduled: sky.pillSky, open: sky.pillGreen, ended: sky.pillGrey, closed: sky.pillGrey };
export const PhasePill = ({ phase }: { phase: FormPhase }) => <span className={`${sky.pill} ${TONE[phase]}`}>{FORM_PHASE_LABELS[phase]}</span>;

export function Meter({ value, label, wide }: { value: number; label: string; wide?: boolean }) {
  return (
    <span className={`${f.meter} ${wide ? f.wide : ""}`}>
      <b>{label}</b>
      <span className={f.track} aria-hidden>
        <i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
      </span>
    </span>
  );
}
export const Answered = ({ counts }: { counts: Counts }) => <Meter value={percent(counts.answered, counts.asked)} label={`${percent(counts.answered, counts.asked)}%`} />;
export const Stars = ({ average }: { average: number | null }) => (average === null ? <span className={f.muted}>–</span> : <Meter value={average * 20} label={`${stars(average)} ★`} />);

export const whoText = (form: Pick<FormHeader, "batchName">) => form.batchName ?? "All students";
export const audienceText = (form: Pick<FormHeader, "batchName" | "ayLabel">) => `${whoText(form)}, ${form.ayLabel}`;
export function whenText(form: Pick<FormHeader, "phase" | "opensOn" | "closesOn" | "closedAt">) {
  const closes = form.closesOn ? formatIndiaDate(form.closesOn) : null;
  if (form.phase === "scheduled") return `Opens on ${formatIndiaDate(form.opensOn!)}`;
  if (form.phase === "closed" && form.closedAt) return `Closed on ${formatIndiaDate(istDay(form.closedAt))}`;
  if (form.phase === "ended") return `Closed on ${closes}`;
  if (form.phase === "draft") return closes ? `Closes on ${closes}` : "No closing date yet";
  return `Closes on ${closes}`;
}

const values = (x: FormHeader): FormValues => ({
  formId: x.formId,
  phase: x.phase,
  ayId: x.ayId,
  batchId: x.batchId,
  batchName: x.batchName,
  title: x.title,
  instructions: x.instructions,
  formType: x.formType,
  isAnonymous: x.isAnonymous,
  opensOn: x.opensOn,
  closesOn: x.closesOn,
});

/** What the windows for a new or changed form offer. */
export async function loadFormChoices(): Promise<FormChoices> {
  const [{ ays, batches }, forms] = await Promise.all([getFormOptions(), listForms(null)]);
  return { ays, batches, old: forms.filter((x) => x.questions > 0 && x.phase !== "draft").slice(0, 30).map((x) => ({ formId: x.formId, title: x.title, formType: x.formType, ayLabel: x.ayLabel })) };
}

/** The top of a form's three pages: what it is, the tabs, and what can be done now. */
export async function FormHead({ form, user, active, answered, extra }: { form: FormHeader; user: Parameters<typeof hasPermission>[0]; active: "questions" | "answered" | "results"; answered: number | null; extra?: ReactNode }) {
  const manages = hasPermission(user, "feedback.form.manage");
  const seesForm = manages || hasPermission(user, "feedback.form.view");
  const draft = form.phase === "draft";
  const running = form.phase === "open" || form.phase === "scheduled";
  const [choices, preview] = await Promise.all([manages ? loadFormChoices() : null, manages && draft ? getPublishPreview(form) : null]);
  const tabs: BandItem[] = [
    ...(seesForm ? [{ label: "Questions", value: null, href: formHref(form.formId), active: active === "questions" }] : []),
    ...(seesForm && !draft ? [{ label: "Answered", value: null, href: formHref(form.formId, "answered"), active: active === "answered" }] : []),
    ...(hasPermission(user, "feedback.result.view") && !draft ? [{ label: "Results", value: null, href: formHref(form.formId, "results"), active: active === "results" }] : []),
  ];
  const what = form.formType === "faculty" ? "teacher" : "subject";
  return (
    <SkyHero
      badge="Feedback"
      badgeText={FORM_PHASE_LABELS[form.phase]}
      title={form.title}
      text={`${FEEDBACK_TYPE_LABELS[form.formType]} · ${audienceText(form)} · ${whenText(form)}${form.isAnonymous ? "" : " · with names"}`}
      back={{ href: FORMS_PATH }}
      tabs={tabs.length > 1 ? tabs : undefined}
      tabsLabel="Form"
      actions={
        <>
          {choices ? (
            <>
              {draft ? <DeleteDraftButton formId={form.formId} title={form.title} /> : null}
              {running && answered === 0 ? <TakeBackButton formId={form.formId} /> : null}
              {form.phase !== "closed" ? <ChangeFormButton choices={choices} form={values(form)} /> : null}
              {running ? <CloseButton formId={form.formId} /> : null}
              {draft ? null : <NewFormButton choices={choices} from={values(form)} quiet />}
            </>
          ) : null}
          {extra}
          {preview ? (
            <PublishButton
              formId={form.formId}
              problem={preview.problem}
              lines={[
                `${plural(preview.students, "student")} will be asked${form.formType === "general" ? "" : ` about ${plural(preview.targets, what)}`}.`,
                `It ${form.opensOn && form.opensOn > todayKolkataIso() ? `opens on ${formatIndiaDate(form.opensOn)} and ` : ""}closes on ${form.closesOn ? formatIndiaDate(form.closesOn) : ""}.`,
                ...(preview.withoutLogin > 0 ? [`${plural(preview.withoutLogin, "student")} ${preview.withoutLogin === 1 ? "has" : "have"} no login and can't answer.`] : []),
                ...(preview.nothingToAnswer > 0 ? [`${plural(preview.nothingToAnswer, "student")} ${preview.nothingToAnswer === 1 ? "has" : "have"} no ${what} yet, so nothing to answer.`] : []),
                "The questions can't change after that.",
              ]}
            />
          ) : null}
        </>
      }
    />
  );
}

/** Question by question: the average, how the stars are spread, and what was written. */
export function QuestionResults({ questions }: { questions: readonly QuestionResult[] }) {
  return (
    <div className={f.detail}>
      {questions.map((q, i) => (
        <div key={q.questionId}>
          <h3>
            {i + 1}. {q.questionText}
          </h3>
          {q.rating ? (
            <div className={f.spread}>
              <div className={f.average}>
                {stars(q.rating.average)}
                <small>{plural(q.rating.count, "answer")}</small>
              </div>
              <dl>
                {[5, 4, 3, 2, 1].map((n) => {
                  const count = q.rating!.distribution[n - 1];
                  return [
                    <dt key={`t${n}`}>
                      {n} ★ {RATING_LABELS[n]}
                    </dt>,
                    <dd key={`b${n}`}>
                      <span className={f.track} aria-hidden>
                        <i style={{ width: `${percent(count, q.rating!.count)}%` }} />
                      </span>
                    </dd>,
                    <dd key={`n${n}`}>{count}</dd>,
                  ];
                })}
              </dl>
            </div>
          ) : q.comments.length === 0 ? (
            <p className={f.muted}>Nobody wrote anything.</p>
          ) : (
            <ul className={f.comments}>
              {q.comments.map((c, k) => (
                <li key={k}>
                  {c.text}
                  {c.name ? <small>{c.name}</small> : null}
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </div>
  );
}

export const tooFew = (b: Pick<TargetResult, "answered">, min: number) => `Only ${b.answered} answered. Shown from ${min}, so nobody can be recognised.`;
export const targetWord = (form: Pick<FormHeader, "formType">) => TARGET_WORD[form.formType];
