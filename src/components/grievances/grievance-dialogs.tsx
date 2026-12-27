"use client";

import { FileText, PenLine } from "lucide-react";
import { useActionState, useId, useState, useTransition, type ReactNode } from "react";

import { enterLetterAction, staffGrievanceAction, writeGrievanceAction, writerGrievanceAction } from "@/app/(app)/grievances/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";

import { Field, FileInput, Text } from "./fields";
import g from "./grievances.module.css";

const primary = `${s.button} ${s.primary}`;
const ghost = `${s.button} ${s.ghost}`;

export type Kind = { valueId: number; label: string; restricted: boolean };
export type About = { value: string; label: string };
export type Handler = { staffId: number; name: string; code: string };

function KindAndAbout({ kinds, abouts, kind = "", about = "", mine }: { kinds: Kind[]; abouts: About[]; kind?: string; about?: string; mine?: boolean }) {
  const [k, setKind] = useState(kind);
  const [a, setAbout] = useState(about);
  const person = abouts.find((x) => x.value === a);
  const hidden = kinds.find((x) => String(x.valueId) === k)?.restricted;
  return (
    <div>
      <div className={g.two}>
        <Field label="What is it about?">
          {(id) => (
            <select id={id} name="kind" required className={s.select} value={k} onChange={(e) => setKind(e.target.value)}>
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
        <Field label={mine ? "Is it about a staff member?" : "About a staff member?"}>
          {(id) => (
            <select id={id} name="about" className={s.select} value={a} onChange={(e) => setAbout(e.target.value)}>
              <option value="">No</option>
              {abouts.map((x) => (
                <option key={x.value} value={x.value}>
                  {x.label}
                </option>
              ))}
            </select>
          )}
        </Field>
      </div>
      <p className={g.hint} role="status">
        {a === "head"
          ? "The Principal can't see it. Only the admin and whoever handles it can."
          : [hidden ? "Private: only the Principal, the admin and whoever handles it can see it." : null, person ? `${person.label} can't see it.` : null].filter(Boolean).join(" ")}
      </p>
    </div>
  );
}

const Subject = () => <Field label="Subject">{(id) => <input id={id} name="subject" required minLength={5} maxLength={200} autoComplete="off" className={s.input} />}</Field>;

/** A student or a staff member writes a grievance. */
export function WriteButton({ kinds, abouts }: { kinds: Kind[]; abouts: About[] }) {
  const [hide, setHide] = useState(false);
  return (
    <SkyDialogButton label="Write a grievance" icon={<PenLine size={16} aria-hidden />} title="Write a grievance" className={primary} dialogClassName={g.wide}>
      <KeepForm action={writeGrievanceAction} submitLabel="Send" pendingLabel="Sending…">
        <div className={g.fields}>
          <KindAndAbout kinds={kinds} abouts={abouts} mine />
          <Subject />
          <Field label="What happened?">{(id) => <textarea id={id} name="description" required rows={5} maxLength={5000} className={s.textarea} />}</Field>
          <FileInput label="Photos" />
          <div>
            <label className={s.check}>
              <input type="checkbox" name="hideName" value="1" checked={hide} onChange={(e) => setHide(e.target.checked)} />
              Hide my name
            </label>
            {hide ? <p className={g.hint}>The college sees &ldquo;Name hidden&rdquo;. You still get the answers here. Leave your name out of the text and the photos too.</p> : null}
          </div>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

/** The office types in a letter that came on paper. */
export function LetterButton({ kinds, abouts, writers, today, main }: { kinds: Kind[]; abouts: About[]; writers: { students: string[]; staff: Handler[] }; today: string; main?: boolean }) {
  const [from, setFrom] = useState("student");
  const listId = useId();
  return (
    <SkyDialogButton label="Add a paper letter" icon={<FileText size={16} aria-hidden />} title="Add a paper letter" className={main ? primary : ghost} dialogClassName={g.wide}>
      <KeepForm action={enterLetterAction} submitLabel="Save" pendingLabel="Saving…">
        <div className={g.fields}>
          <div className={g.two}>
            <Field label="Who is it from?">
              {(id) => (
                <select id={id} name="from" className={s.select} value={from} onChange={(e) => setFrom(e.target.value)}>
                  <option value="student">A student</option>
                  <option value="staff">A staff member</option>
                  <option value="other">Somebody else, e.g. a parent</option>
                  <option value="none">No name on it</option>
                </select>
              )}
            </Field>
            {from === "student" ? (
              <Field label="Student">
                {(id) => (
                  <>
                    <input id={id} name="student" list={listId} required autoComplete="off" placeholder="Type a name or admission no." className={s.input} />
                    <datalist id={listId}>
                      {writers.students.map((x) => (
                        <option key={x} value={x} />
                      ))}
                    </datalist>
                  </>
                )}
              </Field>
            ) : from === "staff" ? (
              <Field label="Staff member">
                {(id) => (
                  <select id={id} name="staff" required defaultValue="" className={s.select}>
                    <option value="" disabled>
                      Choose
                    </option>
                    {writers.staff.map((x) => (
                      <option key={x.staffId} value={x.staffId}>
                        {x.name} ({x.code})
                      </option>
                    ))}
                  </select>
                )}
              </Field>
            ) : from === "other" ? (
              <Field label="Name">{(id) => <input id={id} name="name" required maxLength={150} autoComplete="off" placeholder="e.g. Ramesh Das, father of Asha Das" className={s.input} />}</Field>
            ) : null}
          </div>
          <Field label="The letter came on">{(id) => <input id={id} type="date" name="receivedOn" required max={today} defaultValue={today} className={s.input} />}</Field>
          <KindAndAbout kinds={kinds} abouts={abouts} />
          <Subject />
          <FileInput label="Photo of the letter" letter />
          <Field label="What it says" optional>
            {(id) => <textarea id={id} name="description" rows={4} maxLength={5000} className={s.textarea} />}
          </Field>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

function Ask({ label, title, submit, op, id, className = ghost, danger, children }: { label: string; title: string; submit: string; op: string; id: number; className?: string; danger?: boolean; children?: ReactNode }) {
  return (
    <SkyDialogButton label={label} title={title} className={className}>
      <KeepForm action={["accept", "reopen"].includes(op) ? writerGrievanceAction : staffGrievanceAction} submitLabel={submit} pendingLabel="Saving…" danger={danger}>
        <input type="hidden" name="grievanceId" value={id} />
        <input type="hidden" name="op" value={op} />
        <div className={g.fields}>{children}</div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export const StartButton = ({ id }: { id: number }) => (
  <Ask id={id} op="start" label="Start" title="Start working on this?" submit="Start">
    <p>It becomes &ldquo;In progress&rdquo;, and the writer sees that the college has started.</p>
  </Ask>
);

export const GiveButton = ({ id, people, current, hiddenName }: { id: number; people: Handler[]; current: number | null; hiddenName: boolean }) => (
  <Ask id={id} op="assign" label={current ? "Give to somebody else" : "Give to a handler"} title="Who handles this?" submit="Give">
    <Field label="Staff member">
      {(fieldId) => (
        <select id={fieldId} name="staff" required defaultValue="" className={s.select}>
          <option value="" disabled>
            Choose
          </option>
          {people
            .filter((p) => p.staffId !== current)
            .map((p) => (
              <option key={p.staffId} value={p.staffId}>
                {p.name} ({p.code})
              </option>
            ))}
        </select>
      )}
    </Field>
    {/* Said for every hidden name, so it gives nobody away. */}
    <p className={g.hint}>They can see everything in this grievance{hiddenName ? ". The writer hid their name, and could be a staff member" : ""}.</p>
    <Text label="Note for them" optional />
  </Ask>
);

export const ChangeButton = ({ id, kinds, abouts, kind, about }: { id: number; kinds: Kind[]; abouts: About[]; kind: string; about: string }) => (
  <Ask id={id} op="change" label="Change" title="Change what it is about" submit="Save">
    <KindAndAbout key={`${kind}:${about}`} kinds={kinds} abouts={abouts} kind={kind} about={about} />
  </Ask>
);

export const ResolveButton = ({ id, reachable }: { id: number; reachable: boolean }) => (
  <Ask id={id} op="resolve" label="Resolve" title="Resolve this grievance" submit="Resolve" className={primary}>
    <Text label="What was done" />
    {reachable ? <p className={g.hint}>The writer reads this, and can accept it or reopen the grievance.</p> : null}
  </Ask>
);

export const RejectButton = ({ id, reachable }: { id: number; reachable: boolean }) => (
  <Ask id={id} op="reject" label="Reject" title="Reject this grievance" submit="Reject" danger>
    <Text label="Reason" />
    {reachable ? <p className={g.hint}>The writer reads this.</p> : null}
  </Ask>
);

export const OpenAgainButton = ({ id, reachable }: { id: number; reachable: boolean }) => (
  <Ask id={id} op="open_again" label="Open again" title="Open this grievance again" submit="Open again">
    <Text label="Why" />
    {reachable ? <p className={g.hint}>The writer reads this.</p> : null}
  </Ask>
);

export const GiveBackButton = ({ id, main }: { id: number; main?: boolean }) => (
  <Ask id={id} op="give_back" label="Give back" title="Give this grievance back?" submit="Give back" className={main ? primary : ghost}>
    <p>The Principal or the admin gives it to somebody else. You can&rsquo;t open it any more.</p>
  </Ask>
);

export const AcceptButton = ({ id }: { id: number }) => (
  <Ask id={id} op="accept" label="Accept" title="Did this solve it?" submit="Yes, close it" className={primary}>
    <Text label="Anything to add" optional />
  </Ask>
);

export const ReopenButton = ({ id, until }: { id: number; until: string | null }) => (
  <Ask id={id} op="reopen" label="Reopen" title="Did it not help?" submit="Reopen">
    <Text label="Why not" />
    {until ? <p className={g.hint}>You can do this until {until}.</p> : null}
  </Ask>
);

/** Under the conversation. Staff choose between a reply and a private note; the writer can add photos. */
export function ReplyBox({ id, mode }: { id: number; mode: "writer" | "staff" | "note" }) {
  const [state, run] = useActionState(mode === "writer" ? writerGrievanceAction : staffGrievanceAction, null);
  const [pending, start] = useTransition();
  const [op, setOp] = useState("");
  const inputId = useId();
  const button = (value: string, label: string, busy: string, look: string) => (
    <button type="submit" name="op" value={value} className={look} disabled={pending} aria-busy={pending && op === value}>
      {pending && op === value ? busy : label}
    </button>
  );
  return (
    <form
      className={g.reply}
      onSubmit={(e) => {
        e.preventDefault();
        const by = (e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null;
        const data = new FormData(e.currentTarget);
        const value = by?.value || (mode === "writer" ? "raiser_reply" : mode === "note" ? "note" : "staff_reply");
        data.set("op", value);
        setOp(value);
        start(() => run(data));
      }}
    >
      <input type="hidden" name="grievanceId" value={id} />
      <label className={s.label} htmlFor={inputId}>
        {mode === "note" ? "Private note" : mode === "writer" ? "Your reply" : "Reply or private note"}
      </label>
      <textarea id={inputId} name="text" rows={3} required maxLength={5000} className={s.textarea} placeholder={mode === "note" ? "e.g. what you told them, and when" : undefined} />
      {mode === "writer" ? <FileInput label="Photos" /> : null}
      {state?.error && !pending ? (
        <div className={`${s.banner} ${s.bannerError}`} role="alert">
          {state.error}
        </div>
      ) : null}
      <div className={g.send}>
        {mode === "writer" ? button("raiser_reply", "Send", "Sending…", primary) : null}
        {mode === "staff" ? button("staff_reply", "Send reply", "Sending…", primary) : null}
        {mode !== "writer" ? button("note", "Save private note", "Saving…", mode === "note" ? primary : ghost) : null}
        {mode === "writer" ? null : <span className={g.muted}>Only staff who can open this grievance read private notes.</span>}
      </div>
    </form>
  );
}
