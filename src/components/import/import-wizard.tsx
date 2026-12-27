"use client";

import {
  CheckCircle2,
  Download,
  FileSpreadsheet,
  UploadCloud,
} from "lucide-react";
import Link from "next/link";
import { useActionState, useState } from "react";

import {
  importAction,
  type ImportState,
  type PreviewRow,
} from "@/app/(app)/core/import/actions";
import { closeDialog, SkyDialogButton } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { columnsFor, type ImportKind } from "@/lib/import/import-rules";

import u from "./import.module.css";

export type ImportReference = {
  programmes: string[];
  batches: string[];
  categories: string[];
  relations: string[];
  departments: string[];
  designations: string[];
  staffTypes: string[];
  roles: string[];
};

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;
const WHO: Record<ImportKind, [string, string]> = {
  students: ["student", "students"],
  staff: ["staff member", "staff members"],
};

export function ImportWizard({
  reference,
  currentYearLabel,
}: {
  reference: ImportReference;
  currentYearLabel: string | null;
}) {
  const [state, formAction, pending] = useActionState<ImportState, FormData>(
    importAction,
    { stage: "idle" },
  );
  const [kind, setKind] = useState<ImportKind>("students");
  const step = state.stage === "preview" ? 2 : state.stage === "done" ? 3 : 1;

  return (
    <>
      <ol className={u.steps} aria-label="Steps">
        {["Upload", "Check", "Import"].map((label, i) => (
          <li
            key={label}
            className={
              i + 1 === step ? u.stepOn : i + 1 < step ? u.stepDone : ""
            }
            aria-current={i + 1 === step ? "step" : undefined}
          >
            <b>{i + 1}</b>
            {label}
          </li>
        ))}
      </ol>

      {state.stage === "preview" ? (
        <CheckStep state={state} formAction={formAction} pending={pending} />
      ) : state.stage === "done" ? (
        <DoneStep state={state} formAction={formAction} />
      ) : (
        <UploadStep
          kind={kind}
          setKind={setKind}
          formAction={formAction}
          pending={pending}
          error={state.stage === "error" ? state.message : null}
          currentYearLabel={currentYearLabel}
          reference={reference}
        />
      )}
    </>
  );
}

function UploadStep({
  kind,
  setKind,
  formAction,
  pending,
  error,
  currentYearLabel,
  reference,
}: {
  kind: ImportKind;
  setKind: (k: ImportKind) => void;
  formAction: (fd: FormData) => void;
  pending: boolean;
  error: string | null;
  currentYearLabel: string | null;
  reference: ImportReference;
}) {
  const [fileName, setFileName] = useState<string | null>(null);
  return (
    <form action={formAction} className={`${s.card} ${u.card}`}>
      <input type="hidden" name="step" value="check" />

      {error ? (
        <div
          className={`${s.banner} ${s.bannerError}`}
          role="alert"
          style={{ marginBottom: 18 }}
        >
          {error}
        </div>
      ) : null}

      <div className={u.top}>
        <div
          className={u.segment}
          role="radiogroup"
          aria-label="What are you importing?"
        >
          {(["students", "staff"] as const).map((k) => (
            <label key={k}>
              <input
                type="radio"
                name="kind"
                value={k}
                checked={kind === k}
                onChange={() => setKind(k)}
              />
              {k === "students" ? "Students" : "Staff"}
            </label>
          ))}
        </div>
        <div className={u.topLinks}>
          <ColumnGuide kind={kind} reference={reference} />
          <a
            href={`/core/import/template?kind=${kind}`}
            className={`${s.button} ${s.ghost} ${s.small}`}
          >
            <Download size={15} aria-hidden />
            Download template
          </a>
        </div>
      </div>

      <label className={`${u.drop} ${fileName ? u.dropPicked : ""}`}>
        {fileName ? (
          <FileSpreadsheet size={28} aria-hidden />
        ) : (
          <UploadCloud size={28} aria-hidden />
        )}
        <strong>
          {fileName ?? "Drop the spreadsheet here or choose a file"}
        </strong>
        <span>
          {fileName
            ? "Choose again to use a different file."
            : "Excel (.xlsx) or CSV · up to 1,000 rows · first sheet only"}
        </span>
        <input
          type="file"
          name="file"
          required
          accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
          aria-label="Spreadsheet"
          onChange={(e) =>
            setFileName(e.currentTarget.files?.[0]?.name ?? null)
          }
        />
      </label>

      <div className={u.options}>
        <label className={u.option}>
          <input type="checkbox" name="createLogins" value="1" />
          <span>
            Create logins and email their details
            <small>
              {kind === "students"
                ? "Only for rows with an email. Students get the Student role."
                : "Only for rows with an email and a login_role."}
            </small>
          </span>
        </label>
        {kind === "students" ? (
          <label className={u.option}>
            <input type="checkbox" name="createFeeInvoices" value="1" />
            <span>
              Create this year&apos;s fee invoices
              <small>
                Leave off if {currentYearLabel ?? "this year"}&apos;s fees were
                already collected outside the ERP.
              </small>
            </span>
          </label>
        ) : null}
      </div>

      <div className={u.actions}>
        <button
          type="submit"
          disabled={pending}
          className={`${s.button} ${s.primary}`}
        >
          {pending ? <span className={s.spinner} aria-hidden /> : null}
          {pending ? "Checking…" : "Check file"}
        </button>
        <p>
          Nothing is saved until you import.{" "}
          {kind === "students"
            ? `Students join ${currentYearLabel ?? "the current year"} in the year of study given.`
            : "Staff get this year's leave balances."}
        </p>
      </div>
    </form>
  );
}

/** Which allowed values go with which column. */
function allowedValues(
  kind: ImportKind,
  ref: ImportReference,
): Record<string, string[]> {
  return kind === "students"
    ? {
        programme: ref.programmes,
        batch: ref.batches,
        category: ref.categories,
        guardian_relation: ref.relations,
      }
    : {
        department: ref.departments,
        designation: ref.designations,
        staff_type: ref.staffTypes,
        login_role: ref.roles,
      };
}

function ColumnGuide({
  kind,
  reference,
}: {
  kind: ImportKind;
  reference: ImportReference;
}) {
  const cols = columnsFor(kind);
  const required = cols.filter((c) => c.required);
  const ordered = [...required, ...cols.filter((c) => !c.required)];
  const allowed = allowedValues(kind, reference);
  return (
    <SkyDialogButton
      label={`What goes in each column? · ${cols.length} columns, ${required.length} required`}
      className={u.guideLink}
      title={
        kind === "students"
          ? "Student spreadsheet columns"
          : "Staff spreadsheet columns"
      }
      dialogClassName={u.wide}
    >
      <ul className={u.cols}>
        {ordered.map((c) => {
          const values = allowed[c.key];
          return (
            <li key={c.key} className={u.col}>
              <span className={u.colName}>
                {c.header}
                {c.required ? (
                  <span className={`${s.pill} ${s.pillRed}`}>Required</span>
                ) : null}
              </span>
              <div className={u.colText}>
                {c.help || null}
                {c.example ? (
                  <>
                    {c.help ? " " : ""}
                    <em>e.g. {c.example}</em>
                  </>
                ) : null}
                {values ? (
                  values.length > 0 ? (
                    <div className={u.chips}>
                      {values.map((v) => (
                        <span key={v}>{v}</span>
                      ))}
                    </div>
                  ) : (
                    <div className={u.none}>None set up yet.</div>
                  )
                ) : null}
              </div>
            </li>
          );
        })}
      </ul>
      <p className={u.guideNote}>
        Names are matched without caring about capitals, spaces or dots, so
        “B.Sc. Nursing” matches “BSC Nursing”.
      </p>
      <div className={s.dialogActions}>
        <button
          type="button"
          className={`${s.button} ${s.ghost}`}
          onClick={closeDialog}
        >
          Close
        </button>
      </div>
    </SkyDialogButton>
  );
}

function StatusPill({ status }: { status: PreviewRow["status"] }) {
  if (status === "ready")
    return <span className={`${s.pill} ${s.pillGreen}`}>Ready</span>;
  if (status === "skip")
    return <span className={`${s.pill} ${s.pillGrey}`}>Skip</span>;
  return <span className={`${s.pill} ${s.pillRed}`}>Fix</span>;
}

function CheckStep({
  state,
  formAction,
  pending,
}: {
  state: Extract<ImportState, { stage: "preview" }>;
  formAction: (fd: FormData) => void;
  pending: boolean;
}) {
  const [onlyProblems, setOnlyProblems] = useState(state.counts.error > 0);
  const order = { error: 0, ready: 1, skip: 2 } as const;
  const rows = [...state.rows]
    .filter((r) => !onlyProblems || r.status === "error" || r.notes.length > 0)
    .sort((a, b) => order[a.status] - order[b.status] || a.line - b.line);
  const shown = rows.slice(0, 500);
  const [one, many] = WHO[state.kind];

  return (
    <section className={`${s.card} ${u.card}`}>
      <div className={u.top}>
        <div>
          <h2 style={{ margin: 0, fontSize: 19, fontWeight: 800 }}>
            {state.fileName}
          </h2>
          <p
            style={{ margin: "4px 0 0", fontSize: 13.5, color: "var(--muted)" }}
          >
            {state.kind === "students" ? "Students" : "Staff"} · nothing saved
            yet
          </p>
        </div>
      </div>

      <div className={u.figures}>
        <div className={u.figure}>
          <strong>{state.counts.ready}</strong>
          <span>Ready</span>
        </div>
        <div className={`${u.figure} ${u.figureGrey}`}>
          <strong>{state.counts.skip}</strong>
          <span>Already in the ERP</span>
        </div>
        <div
          className={`${u.figure} ${state.counts.error > 0 ? u.figureRed : u.figureGrey}`}
        >
          <strong>{state.counts.error}</strong>
          <span>To fix</span>
        </div>
      </div>

      {state.missingColumns.length > 0 ? (
        <div className={u.problem}>
          The file is missing these columns:{" "}
          <strong>{state.missingColumns.join(", ")}</strong>. Use the
          template&apos;s header row.
        </div>
      ) : null}
      {state.unknownColumns.length > 0 ? (
        <div className={u.warn}>
          Not recognised, so ignored: {state.unknownColumns.join(", ")}.
        </div>
      ) : null}

      {state.rows.length > 0 ? (
        <>
          <div className={u.listHead}>
            <label className={u.option} style={{ fontSize: 13.5 }}>
              <input
                type="checkbox"
                checked={onlyProblems}
                onChange={(e) => setOnlyProblems(e.target.checked)}
              />
              Show only rows with problems or notes
            </label>
            {rows.length > shown.length ? (
              <span>
                Showing the first {shown.length} of {rows.length}
              </span>
            ) : null}
          </div>
          {shown.length > 0 ? (
            <ul className={u.rows}>
              {shown.map((r) => (
                <li key={r.line} className={u.row}>
                  <span className={u.line}>Row {r.line}</span>
                  <span className={u.who}>
                    <b>{r.name || "No name"}</b>
                    {r.key ? <code>{r.key}</code> : null}
                  </span>
                  <StatusPill status={r.status} />
                  {r.errors.length + r.notes.length > 0 ? (
                    <div className={u.details}>
                      {r.errors.map((e) => (
                        <div key={e} className={u.err}>
                          {e}
                        </div>
                      ))}
                      {r.notes.map((n) => (
                        <div key={n} className={u.note}>
                          {n}
                        </div>
                      ))}
                    </div>
                  ) : null}
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ marginTop: 10, fontSize: 13.5, color: "var(--muted)" }}>
              No row has a problem.
            </p>
          )}
        </>
      ) : null}

      <div className={u.actions}>
        <form action={formAction}>
          <input type="hidden" name="step" value="run" />
          <input type="hidden" name="kind" value={state.kind} />
          <input type="hidden" name="records" value={state.recordsJson} />
          {state.createLogins ? (
            <input type="hidden" name="createLogins" value="1" />
          ) : null}
          {state.createFeeInvoices ? (
            <input type="hidden" name="createFeeInvoices" value="1" />
          ) : null}
          <button
            type="submit"
            disabled={pending || state.counts.ready === 0}
            className={`${s.button} ${s.primary}`}
          >
            {pending ? <span className={s.spinner} aria-hidden /> : null}
            {pending
              ? "Importing…"
              : `Import ${plural(state.counts.ready, one, many)}`}
          </button>
        </form>
        <form action={formAction}>
          <input type="hidden" name="step" value="reset" />
          <button
            type="submit"
            disabled={pending}
            className={`${s.button} ${s.ghost}`}
          >
            Upload a different file
          </button>
        </form>
        <p>
          {state.counts.error > 0
            ? "Rows to fix are left out; correct them and upload the file again later."
            : "Every row is checked again just before saving."}
          {state.createLogins ? " Logins will be created and emailed." : ""}
          {state.createFeeInvoices
            ? " This year's fee invoices will be created."
            : ""}
        </p>
      </div>
    </section>
  );
}

function DoneStep({
  state,
  formAction,
}: {
  state: Extract<ImportState, { stage: "done" }>;
  formAction: (fd: FormData) => void;
}) {
  const { outcome } = state;
  const isStudents = state.kind === "students";
  const [one, many] = WHO[state.kind];
  return (
    <section className={`${s.card} ${u.card}`}>
      <div className={u.done}>
        <CheckCircle2 size={30} aria-hidden />
        <div>
          <h2>{plural(outcome.imported, one, many)} imported</h2>
          <ul>
            {outcome.loginsCreated > 0 ? (
              <li>
                {plural(outcome.loginsCreated, "login", "logins")} created; the
                details are being emailed (see Outbox).
              </li>
            ) : null}
            {outcome.feeInvoices > 0 ? (
              <li>
                {plural(outcome.feeInvoices, "fee invoice", "fee invoices")}{" "}
                created.
              </li>
            ) : null}
            {state.skipped > 0 ? (
              <li>
                {plural(state.skipped, "row was", "rows were")} already in the
                ERP and skipped.
              </li>
            ) : null}
            {state.leftOut > 0 ? (
              <li>
                {plural(state.leftOut, "row", "rows")} with problems left out.
              </li>
            ) : null}
          </ul>
        </div>
      </div>

      {outcome.failed.length > 0 ? (
        <div className={u.problem}>
          <strong>
            {plural(outcome.failed.length, "row", "rows")} could not be saved
          </strong>
          {outcome.failed.map((f) => (
            <div key={f.line}>
              Row {f.line} ({f.key} {f.name}): {f.message}
            </div>
          ))}
        </div>
      ) : null}

      <div className={u.actions}>
        <Link
          href={isStudents ? "/students" : "/staff/directory"}
          className={`${s.button} ${s.primary}`}
        >
          Open {isStudents ? "Students" : "Staff"}
        </Link>
        <form action={formAction}>
          <input type="hidden" name="step" value="reset" />
          <button type="submit" className={`${s.button} ${s.ghost}`}>
            Import another file
          </button>
        </form>
      </div>
    </section>
  );
}
