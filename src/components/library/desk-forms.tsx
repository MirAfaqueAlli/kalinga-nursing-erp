"use client";

import { ScrollText, UserRoundCog } from "lucide-react";
import { useActionState, useId, useState, useTransition } from "react";

import { type CopyChoice, giveAction, lookUpCopiesAction, lostAction, renewAction, returnAction, saveMemberAction, saveRulesAction, undoAction } from "@/app/(app)/library/circulation/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";
import { chargeableDaysLate, formatRupees, type LoanRule, overdueFinePaise, paiseToRupees } from "@/lib/library-rules";

import d from "./desk.module.css";

const primary = `${s.button} ${s.primary}`;
const ghost = `${s.button} ${s.ghost}`;
const small = `${ghost} ${s.small}`;

/** The person whose page it is done on; without one the desk's start page comes next. */
const Person = ({ userId }: { userId?: number }) => (userId ? <input type="hidden" name="person" value={userId} /> : null);

// ---- Giving ----------------------------------------------------------------------------

/** Type or scan the number, see the title, give it. Mounted anew after each book. */
export function GiveBook({ userId, name, today }: { userId: number; name: string; today: string }) {
  const numberId = useId();
  const dateId = useId();
  const [found, setFound] = useState<{ text: string; copies: CopyChoice[] } | null>(null);
  const [day, setDay] = useState(today);
  const [looking, look] = useTransition();
  return (
    <>
      <form
        className={d.give}
        onSubmit={(e) => {
          e.preventDefault();
          const text = String(new FormData(e.currentTarget).get("number") ?? "").trim();
          setFound(null);
          if (text) look(async () => setFound({ text, copies: await lookUpCopiesAction(userId, text) }));
        }}
      >
        <div>
          <label className={s.label} htmlFor={numberId}>
            Accession number
          </label>
          <input id={numberId} name="number" autoComplete="off" autoFocus maxLength={100} placeholder="Type or scan" className={s.input} onChange={() => setFound(null)} />
        </div>
        <div>
          <label className={s.label} htmlFor={dateId}>
            Date
          </label>
          <input id={dateId} type="date" required max={today} value={day} onChange={(e) => setDay(e.target.value)} className={s.input} />
        </div>
        <button type="submit" className={found?.copies.length ? ghost : primary} disabled={looking}>
          {looking ? "Looking…" : "Find"}
        </button>
      </form>
      {found ? <FoundCopies {...found} userId={userId} name={name} day={day} /> : null}
    </>
  );
}

/** What the number found, each with a button or why it can't be given. */
function FoundCopies({ text, copies, userId, name, day }: { text: string; copies: CopyChoice[]; userId: number; name: string; day: string }) {
  const [state, give, giving] = useActionState(giveAction, null);
  return (
    <>
      <ul className={d.found} role="status">
        {copies.length === 0 ? (
          <li>
            <span className={d.problem}>No copy has the number {text}.</span>
          </li>
        ) : null}
        {copies.map((c) => (
          <li key={c.copyId}>
            <div>
              <b>{c.title}</b>
              <span>{[c.accessionNo, c.detail].filter(Boolean).join(" · ")}</span>
            </div>
            {c.problem ? (
              <span className={d.problem}>{c.problem}</span>
            ) : (
              <form action={give}>
                <Person userId={userId} />
                <input type="hidden" name="copyId" value={c.copyId} />
                <input type="hidden" name="issuedOn" value={day} />
                {/* So a scan and one more Enter give the book. */}
                <button type="submit" className={primary} disabled={giving} autoFocus={copies.length === 1}>
                  {giving ? "Saving…" : `Give to ${name}`}
                </button>
              </form>
            )}
          </li>
        ))}
      </ul>
      {state?.error && !giving ? (
        <div className={`${s.banner} ${s.bannerError}`} style={{ margin: "14px 0 0" }} role="alert">
          {state.error}
        </div>
      ) : null}
    </>
  );
}

// ---- Coming back -----------------------------------------------------------------------

export type DeskLoan = { issueId: number; title: string; accessionNo: string; issuedOn: string; dueOn: string | null };
/** The late fine, and whether this person pays amounts at all (staff may not). */
export type FineRule = { pays: boolean; perDay: number; graceDays: number; most: number };

function lateFine(loan: DeskLoan, fine: FineRule, day: string) {
  const days = day ? chargeableDaysLate(loan.dueOn, day, fine.graceDays) : 0;
  return { days, rupees: fine.pays ? paiseToRupees(overdueFinePaise(days, fine.perDay, fine.most)) : 0 };
}

function Amount({ label, value }: { label: string; value?: string }) {
  const id = useId();
  return (
    <div>
      <label className={s.label} htmlFor={id}>
        {label} <span className={s.optional}>(empty: nothing)</span>
      </label>
      <input id={id} name="charge" inputMode="decimal" autoComplete="off" maxLength={12} defaultValue={value} className={s.input} />
      <p className={s.hint}>It goes on the student&apos;s fees.</p>
    </div>
  );
}

export function ReturnBook({ loan, fine, today, userId, main }: { loan: DeskLoan; fine: FineRule; today: string; userId?: number; main?: boolean }) {
  const id = useId();
  const [day, setDay] = useState(today);
  const [damaged, setDamaged] = useState(false);
  const late = lateFine(loan, fine, day);
  return (
    <SkyDialogButton label="Return" title={`Return ${loan.title}`} className={main ? primary : small}>
      <KeepForm action={returnAction} submitLabel="Return" pendingLabel="Saving…">
        <Person userId={userId} />
        <input type="hidden" name="issueId" value={loan.issueId} />
        <div className={d.form}>
          <div>
            <label className={s.label} htmlFor={id}>
              Came back on
            </label>
            <input id={id} name="returnedOn" type="date" required min={loan.issuedOn} max={today} value={day} onChange={(e) => setDay(e.target.value)} className={s.input} />
            {late.days > 0 ? (
              <span className={d.late}>
                {late.days} {late.days === 1 ? "day" : "days"} late{late.rupees > 0 ? `, ${formatRupees(late.rupees)} goes on the fees` : ""}
              </span>
            ) : null}
          </div>
          <label className={s.check}>
            <input type="checkbox" name="damaged" checked={damaged} onChange={(e) => setDamaged(e.target.checked)} />
            The book is damaged
          </label>
          {damaged && fine.pays ? <Amount label="To pay for the damage (₹)" /> : null}
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function RenewBook({ loan, userId }: { loan: DeskLoan; userId: number }) {
  return (
    <SkyDialogButton label="Renew" title={`Renew ${loan.title}?`} className={small}>
      <KeepForm action={renewAction} submitLabel="Renew" pendingLabel="Saving…">
        <Person userId={userId} />
        <input type="hidden" name="issueId" value={loan.issueId} />
        <p>The book stays with the person and gets a new due date.</p>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function LostBook({ loan, fine, suggested, today, userId }: { loan: DeskLoan; fine: FineRule; suggested: string; today: string; userId: number }) {
  const late = lateFine(loan, fine, today);
  return (
    <SkyDialogButton label="Lost" title={`${loan.title} is lost?`} className={small}>
      <KeepForm action={lostAction} submitLabel="Mark as lost" pendingLabel="Saving…" danger>
        <Person userId={userId} />
        <input type="hidden" name="issueId" value={loan.issueId} />
        <div className={d.form}>
          <p>Copy {loan.accessionNo} is marked lost in the accession register.</p>
          {fine.pays ? <Amount label="To pay for the book (₹)" value={suggested} /> : null}
          {late.rupees > 0 ? <span className={d.late}>The late fine of {formatRupees(late.rupees)} is added.</span> : null}
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

const UNDO = {
  given: { title: "Given by mistake?", text: "The book goes back on the shelf, as if it was never given." },
  returned: { title: "Returned by mistake?", text: "The book is with the person again, as before." },
  lost: { title: "Marked lost by mistake?", text: "The book is with the person again, as before." },
};

/** Takes back what was typed in today. */
export function Undo({ issueId, what, book, userId }: { issueId: number; what: keyof typeof UNDO; book: string; userId?: number }) {
  return (
    <SkyDialogButton label="Undo" title={UNDO[what].title} className={small}>
      <KeepForm action={undoAction} submitLabel="Undo" pendingLabel="Saving…">
        <Person userId={userId} />
        <input type="hidden" name="issueId" value={issueId} />
        <input type="hidden" name="what" value={what} />
        <p>
          <b>{book}</b>
        </p>
        <p>{UNDO[what].text}</p>
      </KeepForm>
    </SkyDialogButton>
  );
}

// ---- Who may borrow, and how much ------------------------------------------------------

export function MemberWindow({ userId, blocked, maxBooks, usual }: { userId: number; blocked: boolean; maxBooks: number; usual: number }) {
  const id = useId();
  return (
    <SkyDialogButton label="Block or limit" icon={<UserRoundCog size={15} aria-hidden />} title="Borrowing" className={ghost}>
      <KeepForm action={saveMemberAction} submitLabel="Save" pendingLabel="Saving…">
        <Person userId={userId} />
        <div className={d.form}>
          <div>
            <label className={s.label} htmlFor={id}>
              Own limit of books <span className={s.optional}>(empty: {usual}, like the others)</span>
            </label>
            <input id={id} name="maxBooks" type="number" min={1} max={50} defaultValue={maxBooks > 0 ? maxBooks : ""} className={s.input} />
          </div>
          <label className={s.check}>
            <input type="checkbox" name="blocked" defaultChecked={blocked} />
            Blocked, can&apos;t take books
          </label>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

const COLUMNS = [
  { key: "maxBooks", label: "Books", min: 1, max: 50 },
  { key: "loanDays", label: "Days", min: 1, max: 365 },
  { key: "maxRenewals", label: "Renewals", min: 0, max: 20 },
] as const;

export function RulesWindow({ rules }: { rules: Record<"student" | "staff", LoanRule> }) {
  return (
    <SkyDialogButton label="Rules" icon={<ScrollText size={15} aria-hidden />} title="Lending rules" className={ghost}>
      <KeepForm action={saveRulesAction} submitLabel="Save" pendingLabel="Saving…">
        <table className={d.rules}>
          <thead>
            <tr>
              <th aria-label="Who" />
              {COLUMNS.map((c) => (
                <th key={c.key} scope="col" style={{ paddingLeft: 8 }}>
                  {c.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {(["student", "staff"] as const).map((t) => {
              const who = t === "student" ? "Students" : "Staff";
              return (
                <tr key={t}>
                  <th scope="row">{who}</th>
                  {COLUMNS.map((c) => (
                    <td key={c.key}>
                      <input name={`${t}.${c.key}`} type="number" min={c.min} max={c.max} required={c.key !== "loanDays"} defaultValue={rules[t][c.key] ?? ""} aria-label={`${who}: ${c.label}`} className={s.input} />
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
        <p className={s.hint}>Days empty: a book has no due date. Books already given keep their date.</p>
      </KeepForm>
    </SkyDialogButton>
  );
}
