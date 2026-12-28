"use client";

import { Plus } from "lucide-react";
import Link from "next/link";
import { useActionState, useId, useState, useTransition, type ReactNode } from "react";

import { addClassesAction, addCopiesAction, addSubjectsAction, saveBookAction, saveClassAction, saveCopyAction, switchBookAction } from "@/app/(app)/library/books/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";
import { classText, expandAccessionRange, MOST_COPIES, type NextNumber, nextNumberText, rangeText } from "@/lib/library-book-rules";
import type { BookDetail, ClassRow, CopyRow, SubjectOption } from "@/lib/library-books";
import { COPY_STATUS_LABELS, type CopyStatus, MANUAL_COPY_STATUSES } from "@/lib/library-rules";

import b from "./books.module.css";
import { SubjectPicker } from "./subject-picker";

const primary = `${s.button} ${s.primary}`;
const ghost = `${s.button} ${s.ghost}`;
const small = `${ghost} ${s.small}`;

function Field({ label, name, wide, ...input }: { label: string; name: string; wide?: "two" | "all" } & Omit<React.ComponentProps<"input">, "className">) {
  const id = useId();
  return (
    <div className={wide ? b[wide] : undefined}>
      <label className={s.label} htmlFor={id}>
        {label}
      </label>
      <input id={id} name={name} autoComplete="off" maxLength={255} className={s.input} {...input} />
    </div>
  );
}

// ---- Copies ----------------------------------------------------------------------------

/** First number and count, with the numbers this makes. */
function NumberFields({ suggested, optional }: { suggested: string; optional?: boolean }) {
  const id = useId();
  // Follows the class until somebody types.
  const [typed, setTyped] = useState<string | null>(null);
  const [count, setCount] = useState("1");
  const start = typed ?? suggested;
  const n = Number(count);
  const numbers = start.trim() && n > 1 ? expandAccessionRange(start, n) : null;
  return (
    <>
      <div className={b.two}>
        <label className={s.label} htmlFor={id}>
          {n > 1 ? "First accession number" : "Accession number"} {optional ? <span className={s.optional}>(empty: no copy yet)</span> : null}
        </label>
        <input id={id} name="accessionNo" autoComplete="off" maxLength={100} className={s.input} value={start} onChange={(e) => setTyped(e.target.value)} />
        {numbers ? <p className={b.range}>{rangeText(numbers)}</p> : null}
      </div>
      <Field label="How many copies" name="copies" type="number" min={1} max={MOST_COPIES} value={count} onChange={(e) => setCount(e.target.value)} />
    </>
  );
}

function CopyFields({ copy, today }: { copy?: CopyRow; today: string }) {
  return (
    <>
      <Field label="Date" name="acquiredOn" type="date" max={today} defaultValue={copy?.acquiredOn ?? ""} />
      <Field label="Source" name="source" maxLength={100} wide="two" defaultValue={copy?.source ?? ""} />
      <Field label="Cost (₹)" name="price" inputMode="decimal" maxLength={20} defaultValue={copy?.price ? String(Number(copy.price)) : ""} />
      <Field label="Rack" name="rackLocation" maxLength={100} defaultValue={copy?.rackLocation ?? ""} />
      <Field label="Bill no." name="billNo" maxLength={100} defaultValue={copy?.billNo ?? ""} />
      <Field label="Bill date" name="billDate" type="date" max={today} defaultValue={copy?.billDate ?? ""} />
      <Field label="Remarks" name="remarks" wide="two" defaultValue={copy?.remarks ?? ""} />
      <label className={`${s.check} ${b.two} ${b.check}`}>
        <input type="checkbox" name="isReference" defaultChecked={copy?.isReference === 1} />
        Reference only, stays in the library
      </label>
    </>
  );
}

export function AddCopies({ bookId, title, suggested, today, main }: { bookId: number; title: string; suggested: string; today: string; main?: boolean }) {
  return (
    <SkyDialogButton label="Add copies" icon={<Plus size={16} aria-hidden />} title={`Add copies of ${title}`} className={main ? primary : small} dialogClassName={b.wide}>
      <KeepForm action={addCopiesAction} submitLabel="Add" pendingLabel="Adding…">
        <input type="hidden" name="bookId" value={bookId} />
        <div className={b.fields}>
          <NumberFields suggested={suggested} />
          <CopyFields today={today} />
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function EditCopy({ copy, today }: { copy: CopyRow; today: string }) {
  const id = useId();
  const [status, setStatus] = useState(copy.status);
  // With somebody or kept for somebody: that changes at the desk.
  const fixed = copy.status === "issued" || copy.status === "on_hold";
  return (
    <SkyDialogButton label="Change" title={`Copy ${copy.accessionNo}`} className={small} dialogClassName={b.wide}>
      <KeepForm action={saveCopyAction} submitLabel="Save" pendingLabel="Saving…">
        <input type="hidden" name="copyId" value={copy.copyId} />
        <div className={b.fields}>
          <Field label="Accession number" name="accessionNo" maxLength={100} wide="two" defaultValue={copy.accessionNo} />
          <div className={b.two}>
            <label className={s.label} htmlFor={id}>
              Where it is
            </label>
            {fixed ? <input type="hidden" name="status" value={copy.status} /> : null}
            <select id={id} name={fixed ? undefined : "status"} disabled={fixed} className={s.select} value={status} onChange={(e) => setStatus(e.target.value)}>
              {(fixed ? [copy.status as CopyStatus] : MANUAL_COPY_STATUSES).map((x) => (
                <option key={x} value={x}>
                  {COPY_STATUS_LABELS[x]}
                </option>
              ))}
            </select>
          </div>
          {status === "withdrawn" ? (
            <>
              <Field label="Withdrawal number" name="withdrawalNo" maxLength={50} wide="two" defaultValue={copy.withdrawalNo ?? ""} />
              <Field label="Withdrawal date" name="withdrawnOn" type="date" max={today} wide="two" defaultValue={copy.withdrawnOn ?? ""} />
            </>
          ) : null}
          <CopyFields copy={copy} today={today} />
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

// ---- Books -----------------------------------------------------------------------------

function Card({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={`${s.card} ${s.cardPad}`}>
      <div className={s.cardHead}>
        <h2>{title}</h2>
      </div>
      {children}
    </section>
  );
}

/** A new book with its first copies, or the details of one. */
export function BookForm({ book, classes, subjects, next, today, cancelHref }: { book?: BookDetail; classes: ClassRow[]; subjects: SubjectOption[]; next: Record<number, NextNumber>; today: string; cancelHref: string }) {
  const classId = useId();
  const [state, run] = useActionState(saveBookAction, null);
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useState(book ? String(book.categoryId) : "");
  const suggestion = next[Number(chosen)];
  return (
    <form
      noValidate
      className={b.stack}
      // Not `action=`: React would empty the form after a refusal.
      onSubmit={(e) => {
        e.preventDefault();
        const data = new FormData(e.currentTarget);
        start(() => run(data));
      }}
    >
      {book ? <input type="hidden" name="bookId" value={book.bookId} /> : null}
      <Card title="The book">
        <div className={b.fields} style={{ marginTop: 0 }}>
          <Field label="Title" name="title" wide="two" defaultValue={book?.title} />
          <Field label="Author" name="author" wide="two" defaultValue={book?.author ?? ""} />
          <div className={b.two}>
            <label className={s.label} htmlFor={classId}>
              Class
            </label>
            <select id={classId} name="categoryId" className={s.select} value={chosen} onChange={(e) => setChosen(e.target.value)}>
              <option value="">Choose a class</option>
              {classes
                .filter((c) => c.isActive || c.categoryId === book?.categoryId)
                .map((c) => (
                  <option key={c.categoryId} value={c.categoryId}>
                    {classText(c)}
                  </option>
                ))}
            </select>
          </div>
          <Field label="Place and publisher" name="publisher" wide="two" defaultValue={book?.publisher ?? ""} />
          <Field label="Edition" name="edition" maxLength={50} defaultValue={book?.edition ?? ""} />
          <Field label="Year" name="publicationYear" inputMode="numeric" maxLength={4} defaultValue={book?.publicationYear ?? ""} />
          <Field label="Volume" name="volume" maxLength={30} defaultValue={book?.volume ?? ""} />
          <Field label="Pages" name="pages" maxLength={30} defaultValue={book?.pages ?? ""} />
          <Field label="Book no." name="callNo" maxLength={50} wide="two" defaultValue={book?.callNo ?? ""} />
          <Field label="ISBN" name="isbn" maxLength={30} wide="two" defaultValue={book?.isbn ?? ""} />
        </div>
      </Card>
      {book ? null : (
        <Card title="Copies">
          <div className={b.fields} style={{ marginTop: 0 }}>
            <NumberFields suggested={suggestion ? nextNumberText(suggestion) : ""} optional />
            <CopyFields today={today} />
          </div>
        </Card>
      )}
      <Card title="Subjects it is for">
        <SubjectPicker subjects={subjects} chosen={book?.subjects} />
      </Card>
      <div className={b.footer}>
        {state?.error && !pending ? (
          <div className={`${s.banner} ${s.bannerError}`} role="alert">
            {state.error}
          </div>
        ) : null}
        <Link href={cancelHref} className={ghost}>
          Cancel
        </Link>
        <button type="submit" className={primary} disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : book ? "Save" : "Add book"}
        </button>
      </div>
    </form>
  );
}

export function SwitchBook({ bookId, on }: { bookId: number; on: boolean }) {
  return (
    <SkyDialogButton label={on ? "Switch off" : "Switch on"} title={`Switch this book ${on ? "off" : "on"}?`} className={ghost}>
      <KeepForm action={switchBookAction} submitLabel={on ? "Switch off" : "Switch on"} pendingLabel="Saving…" danger={on}>
        <input type="hidden" name="bookId" value={bookId} />
        <input type="hidden" name="on" value={on ? "" : "1"} />
        <p>{on ? "Nobody can find or borrow it any more, and waiting reservations are cancelled. It stays in the accession register." : "It can be found and borrowed again."}</p>
      </KeepForm>
    </SkyDialogButton>
  );
}

/** Subjects for every book of the list as it is filtered now. */
export function SubjectsForAll({ count, filter, subjects }: { count: number; filter: Record<string, string>; subjects: SubjectOption[] }) {
  const books = count === 1 ? "this book" : `these ${count.toLocaleString("en-IN")} books`;
  return (
    <SkyDialogButton label={`Add subjects to ${books}`} title={`Add subjects to ${books}`} className={small} dialogClassName={b.wide}>
      <KeepForm action={addSubjectsAction} submitLabel="Add" pendingLabel="Adding…">
        {Object.entries({ ...filter, expected: String(count) }).map(([name, value]) => (
          <input key={name} type="hidden" name={name} value={value} />
        ))}
        <div style={{ marginTop: 16 }}>
          <SubjectPicker subjects={subjects} />
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}

// ---- Classes ---------------------------------------------------------------------------

export function AddClasses() {
  const id = useId();
  return (
    <SkyDialogButton label="Add classes" icon={<Plus size={16} aria-hidden />} title="Add classes" className={primary}>
      <KeepForm action={addClassesAction} submitLabel="Add" pendingLabel="Adding…">
        <label className={s.label} htmlFor={id} style={{ marginTop: 16 }}>
          One in a line: number, then name
        </label>
        <textarea id={id} name="classes" rows={8} maxLength={20000} className={s.textarea} placeholder={"XV Sociology\n46 Pathology"} />
      </KeepForm>
    </SkyDialogButton>
  );
}

export function EditClass({ row }: { row: ClassRow }) {
  return (
    <SkyDialogButton label="Change" title={classText(row)} className={small}>
      <KeepForm action={saveClassAction} submitLabel="Save" pendingLabel="Saving…">
        <input type="hidden" name="categoryId" value={row.categoryId} />
        <div className={b.fields}>
          <Field label="Class no." name="classNo" maxLength={20} defaultValue={row.classNo ?? ""} wide="all" />
          <Field label="Name" name="name" maxLength={150} defaultValue={row.name} wide="all" />
          <label className={`${s.check} ${b.all}`}>
            <input type="checkbox" name="off" defaultChecked={!row.isActive} />
            Switched off, not for new books
          </label>
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}
