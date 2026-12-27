"use client";

import { Flag } from "lucide-react";
import { useId, useState, type ReactNode } from "react";

import { answerCaseAction, readDecisionAction, reportCaseAction, staffCaseAction } from "@/app/(app)/discipline/actions";
import { Field, FileInput, Text } from "@/components/grievances/fields";
import g from "@/components/grievances/grievances.module.css";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";
import { needsExplanation, type Punishment, type StaffStep } from "@/lib/discipline-rules";

const primary = `${s.button} ${s.primary}`;
const ghost = `${s.button} ${s.ghost}`;

export type KindChoice = { valueId: number; label: string };

const KindField = ({ kinds, kind = "" }: { kinds: KindChoice[]; kind?: string }) => (
  <Field label="What is it about?">
    {(id) => (
      <select id={id} name="kind" required defaultValue={kind} className={s.select}>
        <option value="" disabled>
          Choose
        </option>
        {kinds.map((x) => (
          <option key={x.valueId} value={x.valueId}>
            {x.label}
          </option>
        ))}
      </select>
    )}
  </Field>
);

const DateField = ({ label, name, optional, min, max, value }: { label: string; name: string; optional?: boolean; min?: string; max?: string; value?: string }) => (
  <Field label={label} optional={optional}>
    {(id) => <input id={id} type="date" name={name} required={!optional} min={min} max={max} defaultValue={value} className={s.input} />}
  </Field>
);

const TitleField = ({ value }: { value?: string }) => (
  <Field label="What happened, in a few words">{(id) => <input id={id} name="title" required minLength={5} maxLength={200} defaultValue={value} autoComplete="off" className={s.input} />}</Field>
);

/** A teacher or the office reports a student. `student`: already known, e.g. on the student page. */
export function ReportButton({
  kinds,
  today,
  students = [],
  student,
  start,
  className = primary,
  label = "Report a student",
}: {
  kinds: KindChoice[];
  today: string;
  students?: string[];
  student?: { name: string; admissionNo: string };
  start?: { kind: string; title: string; description: string; happenedOn: string };
  className?: string;
  label?: string;
}) {
  const listId = useId();
  return (
    <SkyDialogButton label={label} icon={<Flag size={16} aria-hidden />} title={student ? `Report ${student.name}` : "Report a student"} className={className} dialogClassName={g.wide}>
      <KeepForm action={reportCaseAction} submitLabel="Send" pendingLabel="Sending…">
        <div className={g.fields}>
          {student ? (
            <input type="hidden" name="student" value={student.admissionNo} />
          ) : (
            <Field label="Student">
              {(id) => (
                <>
                  <input id={id} name="student" list={listId} required autoComplete="off" placeholder="Type a name or admission no." className={s.input} />
                  <datalist id={listId}>
                    {students.map((x) => (
                      <option key={x} value={x} />
                    ))}
                  </datalist>
                </>
              )}
            </Field>
          )}
          <div className={g.two}>
            <KindField kinds={kinds} kind={start?.kind} />
            <DateField label="The day it happened" name="happenedOn" max={today} value={start?.happenedOn} />
          </div>
          <TitleField value={start?.title} />
          <Field label="Tell the whole story">
            {(id) => <textarea id={id} name="description" required rows={5} minLength={10} maxLength={5000} defaultValue={start?.description} className={s.textarea} />}
          </Field>
          <FileInput label="Photos" pdf />
          <p className={g.hint}>Goes to the Principal. The student is not told who reported it.</p>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

function Step({ label, title, submit, step, id, className = ghost, danger, wide, children }: { label: string; title: string; submit: string; step: StaffStep; id: number; className?: string; danger?: boolean; wide?: boolean; children?: ReactNode }) {
  return (
    <SkyDialogButton label={label} title={title} className={className} dialogClassName={wide ? g.wide : undefined}>
      <KeepForm action={staffCaseAction} submitLabel={submit} pendingLabel="Saving…" danger={danger} cancelLabel={step === "cancel" ? "Go back" : undefined}>
        <input type="hidden" name="caseId" value={id} />
        <input type="hidden" name="op" value={step} />
        <div className={g.fields}>{children}</div>
      </KeepForm>
    </SkyDialogButton>
  );
}

/** An email to the parent is never sent by itself. */
function ParentTick({ email }: { email: string | null }) {
  return (
    <div>
      <label className={s.check}>
        <input type="checkbox" name="tellParent" value="1" disabled={!email} />
        Email the parent too
      </label>
      {email ? null : <p className={g.hint}>No email address of a parent is saved.</p>}
    </div>
  );
}

const StudentReads = ({ value, hint }: { value?: string; hint?: string }) => (
  <Field label="What the student reads">
    {(id) => (
      <>
        <textarea id={id} name="text" required rows={6} minLength={10} maxLength={5000} defaultValue={value} className={s.textarea} />
        {hint ? <p className={g.hint}>{hint}</p> : null}
      </>
    )}
  </Field>
);

export const AskButton = ({ id, again, value, answerBy, showFiles, today, hasFiles, parentEmail, hasLogin }: { id: number; again: boolean; value: string; answerBy: string; showFiles: boolean; today: string; hasFiles: boolean; parentEmail: string | null; hasLogin: boolean }) => (
  <Step id={id} step="ask" label={again ? "Change the request" : "Ask the student"} title="Ask the student to explain" submit="Ask" className={again ? ghost : primary} wide>
    <StudentReads value={value} hint={again ? undefined : "Taken from the report. Leave out who reported it. The student also sees the title of the case."} />
    <DateField label="Last day to explain" name="answerBy" min={today} value={answerBy} />
    {hasFiles ? (
      <label className={s.check}>
        <input type="checkbox" name="showFiles" value="1" defaultChecked={showFiles} />
        Show the photos to the student
      </label>
    ) : null}
    <ParentTick email={parentEmail} />
    {hasLogin ? null : <p className={g.hint}>This student has no login. Print the letter and type the answer in.</p>}
  </Step>
);

export const TypeAnswerButton = ({ id }: { id: number }) => (
  <Step id={id} step="type_answer" label="Type in the answer" title="The student's answer" submit="Save" wide>
    <Text label="What the student said or wrote" />
    <FileInput label="Photo of the paper" pdf />
  </Step>
);

export function DecideButton({ id, punishments, heard, today, parentEmail, main }: { id: number; punishments: Punishment[]; heard: boolean; today: string; parentEmail: string | null; main: boolean }) {
  const [chosen, setChosen] = useState("");
  const t = punishments.find((x) => String(x.valueId) === chosen);
  const blocked = !heard && punishments.some(needsExplanation);
  return (
    <Step id={id} step="decide" label="Decide" title="Decide the punishment" submit="Decide" className={main ? primary : ghost} wide>
      <Field label="Punishment">
        {(fieldId) => (
          <>
            <select id={fieldId} name="punishment" required value={chosen} onChange={(e) => setChosen(e.target.value)} className={s.select}>
              <option value="" disabled>
                Choose
              </option>
              {punishments.map((x) => (
                <option key={x.valueId} value={x.valueId} disabled={!heard && needsExplanation(x)}>
                  {x.label}
                </option>
              ))}
            </select>
            {blocked ? <p className={g.hint}>The student has to explain first for the grey ones.</p> : null}
          </>
        )}
      </Field>
      {t?.fine ? (
        <div className={g.two}>
          <Field label="Fine (₹)">{(fieldId) => <input id={fieldId} name="fine" required inputMode="decimal" autoComplete="off" className={s.input} />}</Field>
          <DateField label="Last day to pay" name="fineBy" min={today} />
        </div>
      ) : null}
      {t?.suspension ? (
        <div className={g.two}>
          <DateField label="Suspended from" name="suspensionFrom" />
          <DateField label="Until" name="suspensionTo" min={today} />
        </div>
      ) : null}
      {t?.examBan ? (
        <div>
          <div className={g.two}>
            <DateField label="Not allowed in exams from" name="banFrom" />
            <DateField label="Until" name="banTo" optional min={today} />
          </div>
          <p className={g.hint}>Hall tickets of exams in this time are held back. Without an end it lasts until you cancel it.</p>
        </div>
      ) : null}
      {t?.removal ? (
        <div>
          <DateField label="Has to leave on" name="removalOn" />
          <p className={g.hint}>The office is reminded to change the student&rsquo;s status. Nothing happens by itself.</p>
        </div>
      ) : null}
      <StudentReads />
      <ParentTick email={parentEmail} />
    </Step>
  );
}

export const DismissButton = ({ id, asked }: { id: number; asked: boolean }) => (
  <Step id={id} step="dismiss" label="No punishment" title="Close without a punishment" submit="Close it">
    <Text label="Reason" />
    <p className={g.hint}>{asked ? "The student is told that there is no punishment, but not the reason." : "The student was never asked, so they are not told."}</p>
  </Step>
);

export const ChangeButton = ({ id, kinds, kind, title, happenedOn, today }: { id: number; kinds: KindChoice[]; kind: string; title: string; happenedOn: string; today: string }) => (
  <Step id={id} step="change" label="Change" title="Change the case" submit="Save">
    <KindField key={`k${kind}`} kinds={kinds} kind={kind} />
    <TitleField key={`t${title}`} value={title} />
    <DateField key={`d${happenedOn}`} label="The day it happened" name="happenedOn" max={today} value={happenedOn} />
  </Step>
);

export const NoteButton = ({ id }: { id: number }) => (
  <Step id={id} step="note" label="Add a note" title="Private note" submit="Save" className={`${ghost} ${s.small}`}>
    <Text label="Note" placeholder="e.g. spoke to the father on the phone" />
    <FileInput label="Photos" pdf />
    <p className={g.hint}>The student and whoever reported it can&rsquo;t read notes.</p>
  </Step>
);

export const LetterGivenButton = ({ id }: { id: number }) => (
  <Step id={id} step="letter_given" label="Letter given" title="Was the letter given?" submit="Yes, close it" className={primary}>
    <p>For a student who doesn&rsquo;t open the ERP. Otherwise the case closes when the student has read the decision.</p>
  </Step>
);

export const CancelButton = ({ id, effects }: { id: number; effects: string[] }) => (
  <Step id={id} step="cancel" label="Cancel the decision" title="Cancel this decision?" submit="Cancel the decision" danger>
    {effects.map((x) => (
      <p key={x}>{x}</p>
    ))}
    <Text label="Reason" />
    <p className={g.hint}>The student reads this.</p>
  </Step>
);

export const TakeBackButton = ({ id }: { id: number }) => (
  <Step id={id} step="take_back" label="Take back" title="Take this report back?" submit="Take back">
    <p>Nobody has looked at it yet, so it just goes away.</p>
  </Step>
);

// ---- The student ------------------------------------------------------------------

export const ExplainButton = ({ id }: { id: number }) => (
  <SkyDialogButton label="Write your explanation" title="Your explanation" className={primary} dialogClassName={g.wide}>
    <KeepForm action={answerCaseAction} submitLabel="Send" pendingLabel="Sending…">
      <input type="hidden" name="caseId" value={id} />
      <div className={g.fields}>
        <Text label="What happened?" />
        <FileInput label="Photos" pdf />
        <p className={g.hint}>You can send this once.</p>
      </div>
    </KeepForm>
  </SkyDialogButton>
);

export const ReadButton = ({ id }: { id: number }) => (
  <SkyDialogButton label="I have read this" title="Have you read the decision?" className={primary}>
    <KeepForm action={readDecisionAction} submitLabel="Yes" pendingLabel="Saving…">
      <input type="hidden" name="caseId" value={id} />
      <p>The college sees that you have read it.</p>
    </KeepForm>
  </SkyDialogButton>
);
