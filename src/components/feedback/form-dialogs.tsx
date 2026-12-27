"use client";

import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useId, useState, useTransition, type ReactNode } from "react";

import {
  addQuestionsAction,
  changeQuestionAction,
  closeAction,
  createFormAction,
  deleteDraftAction,
  moveQuestionAction,
  publishAction,
  remindAction,
  removeQuestionAction,
  takeBackAction,
  updateFormAction,
} from "@/app/(app)/feedback/actions";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";
import { ANSWER_LABELS, FEEDBACK_TYPE_HELP, FEEDBACK_TYPE_LABELS, FEEDBACK_TYPES, type FeedbackType, type FormPhase } from "@/lib/feedback-rules";

import f from "./feedback.module.css";

const primary = `${s.button} ${s.primary}`;
const ghost = `${s.button} ${s.ghost}`;
const small = `${ghost} ${s.small}`;

export type FormChoices = {
  ays: Array<{ ayId: number; label: string }>;
  batches: Array<{ batchId: number; name: string }>;
  /** Older forms whose questions can be taken over. */
  old: Array<{ formId: number; title: string; formType: FeedbackType; ayLabel: string }>;
};
export type FormValues = {
  formId: number;
  phase: FormPhase;
  ayId: number;
  batchId: number | null;
  batchName: string | null;
  title: string;
  instructions: string | null;
  formType: FeedbackType;
  isAnonymous: boolean;
  opensOn: string | null;
  closesOn: string | null;
};

function Field({ label, optional, children }: { label: string; optional?: boolean; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label className={s.label} htmlFor={id}>
        {label}
        {optional ? <span className={f.optional}>if you like</span> : null}
      </label>
      {children(id)}
    </div>
  );
}

function FormFields({ choices, form, from }: { choices: FormChoices; form?: FormValues; from?: FormValues }) {
  const base = form ?? from;
  const [about, setAbout] = useState<FeedbackType>(base?.formType ?? "faculty");
  const [start, setStart] = useState(from ? String(from.formId) : "ready");
  const draft = !form || form.phase === "draft";
  const old = choices.old.filter((x) => x.formType === about);
  // A batch that has passed out can stay on its own draft, but a new form can't take it.
  const batches = form?.batchId && !choices.batches.some((b) => b.batchId === form.batchId) ? [{ batchId: form.batchId, name: form.batchName ?? "" }, ...choices.batches] : choices.batches;
  const batch = base?.batchId && batches.some((b) => b.batchId === base.batchId) ? base.batchId : "";
  return (
    <div className={f.fields}>
      {form ? <input type="hidden" name="formId" value={form.formId} /> : null}
      {draft ? (
        <>
          <div>
            <div className={f.two}>
              <Field label="About">
                {(id) => (
                  <select
                    id={id}
                    name="about"
                    className={s.select}
                    value={about}
                    onChange={(e) => {
                      setAbout(e.target.value as FeedbackType);
                      setStart((v) => (v === "empty" ? v : "ready"));
                    }}
                  >
                    {FEEDBACK_TYPES.map((t) => (
                      <option key={t} value={t}>
                        {FEEDBACK_TYPE_LABELS[t]}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
              <Field label="Academic year">
                {(id) => (
                  <select id={id} name="ayId" className={s.select} defaultValue={form?.ayId ?? choices.ays[0]?.ayId}>
                    {choices.ays.map((a) => (
                      <option key={a.ayId} value={a.ayId}>
                        {a.label}
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            </div>
            <p className={f.hint}>{FEEDBACK_TYPE_HELP[about]}.</p>
          </div>
          {form ? null : (
            <Field label="Start with">
              {(id) => (
                <select id={id} name="start" className={s.select} value={start} onChange={(e) => setStart(e.target.value)}>
                  <option value="ready">Ready questions (you can change them)</option>
                  {old.map((x) => (
                    <option key={x.formId} value={x.formId}>
                      Questions of {x.title}, {x.ayLabel}
                    </option>
                  ))}
                  <option value="empty">No questions</option>
                </select>
              )}
            </Field>
          )}
        </>
      ) : null}
      <Field label="Name of the form">
        {(id) => <input id={id} name="title" autoComplete="off" maxLength={150} className={s.input} defaultValue={form?.title} placeholder={`e.g. ${FEEDBACK_TYPE_LABELS[about]}, first half of the year`} />}
      </Field>
      {draft ? (
        <Field label="Who answers">
          {(id) => (
            <select id={id} name="batchId" className={s.select} defaultValue={batch}>
              <option value="">All students</option>
              {batches.map((b) => (
                <option key={b.batchId} value={b.batchId}>
                  {b.name}
                </option>
              ))}
            </select>
          )}
        </Field>
      ) : null}
      <div className={f.two}>
        {draft || form?.phase === "scheduled" ? (
          <Field label="Opens on">
            {(id) => (
              <>
                <input id={id} type="date" name="opensOn" className={s.input} defaultValue={form?.opensOn ?? ""} />
                <p className={f.hint}>Empty: as soon as it is published.</p>
              </>
            )}
          </Field>
        ) : null}
        <Field label="Last day to answer">{(id) => <input id={id} type="date" name="closesOn" className={s.input} defaultValue={form?.closesOn ?? ""} />}</Field>
      </div>
      <Field label="Note for the students" optional>
        {(id) => <textarea id={id} name="note" rows={2} maxLength={1000} className={s.textarea} defaultValue={base?.instructions ?? ""} />}
      </Field>
      {draft ? (
        <label className={s.check}>
          <input type="checkbox" name="hideNames" value="1" defaultChecked={base?.isAnonymous ?? true} />
          Hide the students&rsquo; names
        </label>
      ) : null}
    </div>
  );
}

/** A new form; `from`: use an older one again. */
export function NewFormButton({ choices, from, quiet }: { choices: FormChoices; from?: FormValues; quiet?: boolean }) {
  return (
    <SkyDialogButton label={from ? "Use again" : "New form"} icon={from ? undefined : <Plus size={16} aria-hidden />} title={from ? `Use ${from.title} again` : "New feedback form"} className={quiet ? ghost : primary}>
      <KeepForm action={createFormAction} submitLabel="Save draft" pendingLabel="Saving…">
        <FormFields choices={choices} from={from} />
      </KeepForm>
    </SkyDialogButton>
  );
}

export function ChangeFormButton({ choices, form }: { choices: FormChoices; form: FormValues }) {
  return (
    <SkyDialogButton label="Change" title="Change the form" className={ghost}>
      <KeepForm key={JSON.stringify(form)} action={updateFormAction} submitLabel="Save" pendingLabel="Saving…">
        <FormFields choices={choices} form={form} />
      </KeepForm>
    </SkyDialogButton>
  );
}

function Ask({ label, title, action, submit, className, danger, formId, children }: { label: string; title: string; action: Parameters<typeof KeepForm>[0]["action"]; submit: string; className: string; danger?: boolean; formId: number; children: ReactNode }) {
  return (
    <SkyDialogButton label={label} title={title} className={className}>
      <KeepForm action={action} submitLabel={submit} pendingLabel="Saving…" danger={danger}>
        <input type="hidden" name="formId" value={formId} />
        {children}
      </KeepForm>
    </SkyDialogButton>
  );
}

/** `lines`: who will be asked; `problem`: why it can't be published yet. */
export function PublishButton({ formId, lines, problem }: { formId: number; lines: string[]; problem: string | null }) {
  if (problem) {
    return (
      <SkyDialogButton label="Publish" title="Not ready yet" className={primary}>
        <p>{problem}</p>
        <div className={s.dialogActions}>
          <SkyCancel label="Close" />
        </div>
      </SkyDialogButton>
    );
  }
  return (
    <Ask label="Publish" title="Publish this form?" action={publishAction} submit="Publish" className={primary} formId={formId}>
      <ul className={f.facts}>
        {lines.map((l) => (
          <li key={l}>{l}</li>
        ))}
      </ul>
    </Ask>
  );
}

export const TakeBackButton = ({ formId }: { formId: number }) => (
  <Ask label="Take back" title="Take this form back?" action={takeBackAction} submit="Take back" className={ghost} formId={formId}>
    <p>Nobody has answered yet. It becomes a draft again, so you can correct it.</p>
  </Ask>
);

export const CloseButton = ({ formId }: { formId: number }) => (
  <Ask label="Close now" title="Close this form now?" action={closeAction} submit="Close" className={ghost} formId={formId}>
    <p>Students can&rsquo;t answer any more and the results open. It can&rsquo;t be opened again.</p>
  </Ask>
);

export const DeleteDraftButton = ({ formId, title }: { formId: number; title: string }) => (
  <Ask label="Delete" title={`Delete ${title}?`} action={deleteDraftAction} submit="Delete" className={`${s.button} ${s.danger}`} danger formId={formId}>
    <p>No student has seen this draft.</p>
  </Ask>
);

export const RemindButton = ({ formId, students }: { formId: number; students: number }) => (
  <Ask label="Remind" title={students === 1 ? "Remind 1 student?" : `Remind ${students} students?`} action={remindAction} submit="Send reminder" className={primary} formId={formId}>
    <p>Everybody who has something left to answer gets a message in their bell.</p>
  </Ask>
);

function AnswerKind({ answerType = "rating", required = true }: { answerType?: string; required?: boolean }) {
  return (
    <>
      <Field label="How students answer">
        {(id) => (
          <select id={id} name="answerType" className={s.select} defaultValue={answerType}>
            {Object.entries(ANSWER_LABELS).map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        )}
      </Field>
      <label className={s.check}>
        <input type="checkbox" name="required" value="1" defaultChecked={required} />
        Must be answered
      </label>
    </>
  );
}

export function AddQuestionsButton({ formId }: { formId: number }) {
  return (
    <Ask label="Add questions" title="Add questions" action={addQuestionsAction} submit="Add" className={small} formId={formId}>
      <div className={f.fields}>
        <Field label="Questions, one on each line">{(id) => <textarea id={id} name="questions" rows={5} className={s.textarea} />}</Field>
        <AnswerKind />
      </div>
    </Ask>
  );
}

export function QuestionTools({ formId, question, first, last }: { formId: number; question: { questionId: number; questionText: string; answerType: string; isRequired: boolean }; first: boolean; last: boolean }) {
  const [moving, start] = useTransition();
  const move = (up: boolean) => start(() => moveQuestionAction(formId, question.questionId, up).then(() => undefined));
  return (
    <div className={f.tools}>
      <button type="button" className={f.arrow} aria-label="Move up" disabled={first || moving} onClick={() => move(true)}>
        <ArrowUp size={16} aria-hidden />
      </button>
      <button type="button" className={f.arrow} aria-label="Move down" disabled={last || moving} onClick={() => move(false)}>
        <ArrowDown size={16} aria-hidden />
      </button>
      <Ask label="Change" title="Change the question" action={changeQuestionAction} submit="Save" className={small} formId={formId}>
        <input type="hidden" name="questionId" value={question.questionId} />
        <div className={f.fields} key={JSON.stringify(question)}>
          <Field label="Question">{(id) => <textarea id={id} name="question" rows={3} maxLength={500} className={s.textarea} defaultValue={question.questionText} />}</Field>
          <AnswerKind answerType={question.answerType} required={question.isRequired} />
        </div>
      </Ask>
      <Ask label="Remove" title="Remove this question?" action={removeQuestionAction} submit="Remove" className={small} danger formId={formId}>
        <input type="hidden" name="questionId" value={question.questionId} />
        <p>{question.questionText}</p>
      </Ask>
    </div>
  );
}
