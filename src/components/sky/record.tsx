import type { ReactNode } from "react";

import { Plus } from "lucide-react";

import a from "@/components/admissions/admissions.module.css";
import st from "@/components/students/students.module.css";

import { SkyCancel, SkyDialogButton } from "./dialog-button";
import { sky } from "./kit";
import r from "./rows.module.css";
import { SkySubmit } from "./submit";

/** Pieces of a person's record page (student, staff): facts, tab lists and window fields. */

export type RowItem = {
  key: number;
  isActive: boolean;
  icon: ReactNode;
  name: ReactNode;
  sub: ReactNode;
  mid?: ReactNode;
  actions?: ReactNode;
};

/** A card of one-line rows with an Add button; switched-off rows in a greyed group below. */
export function Rows({
  title,
  add,
  note,
  items,
  emptyText,
  offLabel = "Switched off",
}: {
  title: string;
  add?: ReactNode;
  note?: ReactNode;
  items: RowItem[];
  emptyText: string;
  offLabel?: string;
}) {
  const liveItems = items.filter((x) => x.isActive);
  const offItems = items.filter((x) => !x.isActive);
  const row = (x: RowItem) => (
    <li key={x.key} className={`${r.row} ${x.isActive ? "" : r.off}`}>
      <div className={r.who}>
        <span className={r.code}>{x.icon}</span>
        <div className={st.cellText}>
          <span className={r.name}>{x.name}</span>
          <span className={r.sub}>{x.sub}</span>
        </div>
      </div>
      <div className={r.mid}>{x.mid}</div>
      <div className={`${r.actions} ${st.rowActions}`}>{x.actions}</div>
    </li>
  );
  return (
    <>
      <section className={`${sky.card} ${sky.rise}`}>
        <div className={`${a.cardHead} ${st.pad}`}>
          <h2>{title}</h2>
          {add}
        </div>
        {note ? <div className={st.pad}>{note}</div> : null}
        {liveItems.length > 0 ? (
          <ul className={r.list}>{liveItems.map(row)}</ul>
        ) : (
          <p className={`${a.none} ${st.pad}`}>{emptyText}</p>
        )}
      </section>
      {offItems.length > 0 ? (
        <>
          <h3 className={r.groupLabel}>
            {offLabel} ({offItems.length})
          </h3>
          <div className={sky.card}>
            <ul className={r.list}>{offItems.map(row)}</ul>
          </div>
        </>
      ) : null}
    </>
  );
}

export function AddButton({ title, children }: { title: string; children: ReactNode }) {
  return (
    <SkyDialogButton
      label="Add"
      icon={<Plus size={15} aria-hidden />}
      className={`${sky.button} ${sky.ghost} ${sky.small}`}
      title={title}
    >
      {children}
    </SkyDialogButton>
  );
}

export function Toggle({
  action,
  id,
  isActive,
  hidden,
}: {
  action: (formData: FormData) => Promise<void>;
  id: number;
  isActive: boolean;
  hidden: ReactNode;
}) {
  return (
    <form action={action}>
      {hidden}
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="nextActive" value={isActive ? "0" : "1"} />
      <SkySubmit className={`${sky.button} ${sky.ghost} ${sky.small}`} pendingLabel="Saving…">
        {isActive ? "Switch off" : "Switch on"}
      </SkySubmit>
    </form>
  );
}


export function Fact({ label, value, wide }: { label: string; value: string | null | undefined; wide?: boolean }) {
  return (
    <div className={wide ? a.factWide : undefined}>
      <dt>{label}</dt>
      <dd>{value || "—"}</dd>
    </div>
  );
}

export function Text({
  label,
  name,
  value,
  type = "text",
  required,
  maxLength,
  pattern,
  inputMode,
  placeholder,
}: {
  label: string;
  name: string;
  value: string | null | undefined;
  type?: string;
  required?: boolean;
  maxLength?: number;
  pattern?: string;
  inputMode?: "numeric" | "decimal";
  placeholder?: string;
}) {
  return (
    <label>
      <span className={sky.label}>{label}</span>
      <input
        name={name}
        type={type}
        required={required}
        maxLength={maxLength}
        pattern={pattern}
        inputMode={inputMode}
        placeholder={placeholder}
        defaultValue={value ?? ""}
        className={sky.input}
      />
    </label>
  );
}

export function Choose({
  label,
  name,
  value,
  options,
  required,
}: {
  label: string;
  name: string;
  value: string | number | null | undefined;
  options: Array<{ value: string; label: string }>;
  required?: boolean;
}) {
  return (
    <label>
      <span className={sky.label}>{label}</span>
      <select
        name={name}
        required={required}
        defaultValue={value == null ? "" : String(value)}
        className={sky.select}
      >
        <option value="">Choose…</option>
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function Actions({ label, pending }: { label: string; pending: string }) {
  return (
    <div className={sky.dialogActions}>
      <SkyCancel />
      <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel={pending}>
        {label}
      </SkySubmit>
    </div>
  );
}
