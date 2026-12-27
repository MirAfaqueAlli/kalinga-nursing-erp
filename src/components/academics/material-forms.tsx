"use client";

import { FileUp, Link2, Pencil, X } from "lucide-react";
import Link from "next/link";
import { useActionState, useId, useRef, useState, useTransition, type DragEvent, type FormEvent } from "react";

import { addMaterials, changeMaterial, copyMaterials, switchMaterial } from "@/app/(app)/academics/material-actions";
import { closeDialog, SkyDialogButton } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import { FILE_ACCEPT, fileProblem, FILES_TEXT, MOST_AT_ONCE, NOTE_LENGTH, readLink, sizeText, TITLE_LENGTH, titleFromFile } from "@/lib/material-rules";

import c from "./academics.module.css";
import m from "./materials.module.css";

export type UnitOption = { unitId: number; part: string | null; label: string };
type Stored = { url: string; name: string; size: number };

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

function Alert({ message }: { message?: string | null }) {
  return message ? (
    <div className={`${s.banner} ${s.bannerError}`} role="alert">
      {message}
    </div>
  ) : null;
}

/** Sends one file; an error comes back in words for the person. */
async function upload(offeringId: number, file: File): Promise<Stored | { error: string }> {
  const body = new FormData();
  body.set("offeringId", String(offeringId));
  body.set("file", file);
  try {
    const res = await fetch("/api/materials/upload", { method: "POST", body });
    const data = (await res.json().catch(() => null)) as Stored | { error: string } | null;
    return data ?? { error: res.status === 413 ? "The server doesn't take files this large." : "The file could not be sent. Try again." };
  } catch {
    return { error: "The file could not be sent. Check the internet and try again." };
  }
}

function UnitSelect({ id, units, value, onChange }: { id: string; units: UnitOption[]; value: string; onChange: (v: string) => void }) {
  const parts = [...new Set(units.map((u) => u.part))];
  const options = (part: string | null) =>
    units
      .filter((u) => u.part === part)
      .map((u) => (
        <option key={u.unitId} value={u.unitId}>
          {u.label}
        </option>
      ));
  return (
    <select id={id} className={s.select} value={value} onChange={(e) => onChange(e.target.value)}>
      <option value="">Whole subject</option>
      {parts.map((part) =>
        part === null ? (
          options(null)
        ) : (
          <optgroup key={part} label={part}>
            {options(part)}
          </optgroup>
        ),
      )}
    </select>
  );
}

// ---- Adding --------------------------------------------------------------------------

type Draft = { key: number; title: string; error?: string } & ({ file: File; stored?: Stored } | { link: string });

/** Several files and links for one unit at once. */
export function AddMaterials({
  offeringId,
  units,
  unitId,
  backHref,
}: {
  offeringId: number;
  units: UnitOption[];
  unitId: number | null;
  backHref: string;
}) {
  const [unit, setUnit] = useState(unitId ? String(unitId) : "");
  const [list, setList] = useState<Draft[]>([]);
  const [error, setError] = useState("");
  const [sending, setSending] = useState("");
  const [over, setOver] = useState(false);
  const [pending, start] = useTransition();
  const made = useRef(0);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useLeaveWarning(list.length > 0 && !pending, "Leave without adding these materials?");

  const change = (key: number, value: { title?: string; link?: string; error?: string; stored?: Stored }) =>
    setList((l) => l.map((x) => (x.key === key ? ({ ...x, ...value } as Draft) : x)));
  const addFiles = (files: FileList | null) => {
    setError("");
    const next = [...(files ?? [])].map((file): Draft => ({ key: ++made.current, title: titleFromFile(file.name), file, error: fileProblem(file) ?? undefined }));
    setList((l) => [...l, ...next]);
    if (input.current) input.current.value = "";
  };
  const drop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    if (!pending) addFiles(e.dataTransfer.files);
  };

  const save = () => {
    setError("");
    if (list.length > MOST_AT_ONCE) return setError(`Add at most ${MOST_AT_ONCE} at once.`);
    let wrong = false;
    for (const x of list) {
      const problem = "file" in x ? fileProblem(x.file) : readLink(x.link) ? null : "Enter the web address, such as https://youtu.be/…";
      const why = problem ?? (x.title.trim() ? null : "Give it a title.");
      if (why) wrong = true;
      change(x.key, { error: why ?? undefined });
    }
    if (wrong) return setError("Correct or take out what is marked in red.");
    start(async () => {
      const files = list.filter((x) => "file" in x);
      const stored = new Map<number, Stored>();
      let failed = 0;
      for (const [i, x] of files.entries()) {
        if (!("file" in x)) continue;
        setSending(`Sending ${i + 1} of ${files.length}`);
        const done = x.stored ?? (await upload(offeringId, x.file));
        if ("error" in done) {
          failed++;
          change(x.key, { error: done.error });
        } else {
          stored.set(x.key, done);
          change(x.key, { stored: done });
        }
      }
      setSending("");
      if (failed > 0) return setError(`${plural(failed, "file")} could not be sent. Nothing is saved yet.`);
      const done = await addMaterials({
        offeringId,
        unitId: unit ? Number(unit) : null,
        items: list.map((x) => ("file" in x ? { title: x.title, file: stored.get(x.key)! } : { title: x.title, link: x.link })),
      });
      if (done?.error) setError(done.error);
    });
  };

  return (
    <>
      <section className={`${s.card} ${m.add}`}>
        <div className={m.unitChoice}>
          <label className={s.label} htmlFor={`${id}-unit`}>
            Unit
          </label>
          <UnitSelect id={`${id}-unit`} units={units} value={unit} onChange={setUnit} />
        </div>
        <div
          className={`${m.drop} ${over ? m.over : ""}`}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={drop}
        >
          <div>
            <label className={`${s.button} ${s.ghost} ${m.pick}`}>
              <FileUp size={16} aria-hidden /> Choose files
              <input ref={input} type="file" multiple accept={FILE_ACCEPT} disabled={pending} onChange={(e) => addFiles(e.target.files)} />
            </label>
            <button
              type="button"
              className={`${s.button} ${s.ghost}`}
              disabled={pending}
              onClick={() => setList((l) => [...l, { key: ++made.current, title: "", link: "" }])}
            >
              <Link2 size={16} aria-hidden /> Add a link
            </button>
          </div>
          <p>{FILES_TEXT}</p>
        </div>
        {list.length > 0 ? (
          <ol className={m.drafts}>
            {list.map((x, i) => (
              <li key={x.key} className={x.error ? m.wrong : undefined}>
                <div className={m.draft}>
                  {"link" in x ? (
                    <input
                      type="url"
                      inputMode="url"
                      className={s.input}
                      value={x.link}
                      placeholder="https://youtu.be/…"
                      aria-label={`Web address ${i + 1}`}
                      disabled={pending}
                      autoFocus
                      onChange={(e) => change(x.key, { link: e.target.value, error: undefined })}
                    />
                  ) : null}
                  <input
                    className={s.input}
                    value={x.title}
                    maxLength={TITLE_LENGTH}
                    placeholder="Title"
                    aria-label={`Title ${i + 1}`}
                    disabled={pending}
                    onChange={(e) => change(x.key, { title: e.target.value })}
                  />
                  {"file" in x ? (
                    <small>
                      {x.file.name} · {sizeText(x.file.size) ?? "empty"}
                      {x.stored ? " · sent" : ""}
                    </small>
                  ) : null}
                  {x.error ? <p role="alert">{x.error}</p> : null}
                </div>
                <button
                  type="button"
                  className={m.remove}
                  disabled={pending}
                  aria-label={`Take out ${x.title || `link ${i + 1}`}`}
                  onClick={() => setList((l) => l.filter((y) => y.key !== x.key))}
                >
                  <X size={17} aria-hidden />
                </button>
              </li>
            ))}
          </ol>
        ) : null}
      </section>
      <div className={c.saveBar}>
        <Alert message={pending ? null : error} />
        <div>
          <span aria-live="polite">{sending || (list.length > 0 ? `${plural(list.length, "material")} to add` : "Nothing chosen yet")}</span>
          <Link href={backHref} className={`${s.button} ${s.ghost}`}>
            Cancel
          </Link>
          <button type="button" className={`${s.button} ${s.primary}`} disabled={pending || list.length === 0} aria-busy={pending} onClick={save}>
            {pending ? "Adding…" : "Add"}
          </button>
        </div>
      </div>
    </>
  );
}

// ---- Changing one --------------------------------------------------------------------

type Editable = {
  materialId: number;
  offeringId: number;
  unitId: number | null;
  title: string;
  note: string | null;
  linkUrl: string | null;
  fileName: string | null;
  isActive: boolean;
};

export function EditMaterial({ material, units }: { material: Editable; units: UnitOption[] }) {
  // A new form each time the window closes, so nothing left unsaved comes back.
  const [opened, setOpened] = useState(0);
  return (
    <SkyDialogButton
      label="Edit"
      icon={<Pencil size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={material.title}
      dialogClassName={m.window}
      onClose={() => setOpened((n) => n + 1)}
    >
      <EditForm key={opened} material={material} units={units} />
    </SkyDialogButton>
  );
}

function EditForm({ material: x, units }: { material: Editable; units: UnitOption[] }) {
  const [unit, setUnit] = useState(x.unitId ? String(x.unitId) : "");
  const [error, setError] = useState("");
  const [pending, start] = useTransition();
  const id = useId();

  const submit = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const data = new FormData(e.currentTarget);
    const chosen = data.get("file");
    const file = chosen instanceof File && chosen.name ? chosen : null;
    const problem = file ? fileProblem(file) : null;
    if (problem) return setError(problem);
    setError("");
    start(async () => {
      const stored = file ? await upload(x.offeringId, file) : null;
      if (stored && "error" in stored) return setError(stored.error);
      const done = await changeMaterial({
        materialId: x.materialId,
        offeringId: x.offeringId,
        unitId: unit ? Number(unit) : null,
        title: String(data.get("title") ?? ""),
        note: String(data.get("note") ?? ""),
        file: stored,
        link: x.linkUrl === null ? null : String(data.get("link") ?? ""),
      });
      if (done?.error) setError(done.error);
    });
  };
  const turn = (on: boolean) =>
    start(async () => {
      const done = await switchMaterial({ materialId: x.materialId, offeringId: x.offeringId, on });
      if (done?.error) setError(done.error);
    });

  if (!x.isActive) {
    return (
      <div className={m.form}>
        <p>Students don&apos;t see this material.</p>
        <Alert message={error} />
        <div className={s.dialogActions}>
          <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
            Cancel
          </button>
          <button type="button" className={`${s.button} ${s.primary}`} disabled={pending} onClick={() => turn(true)}>
            Switch on
          </button>
        </div>
      </div>
    );
  }
  return (
    <form onSubmit={submit} className={m.form}>
      <div>
        <label className={s.label} htmlFor={`${id}-title`}>
          Title
        </label>
        <input id={`${id}-title`} name="title" className={s.input} required maxLength={TITLE_LENGTH} defaultValue={x.title} />
      </div>
      <div>
        <label className={s.label} htmlFor={`${id}-unit`}>
          Unit
        </label>
        <UnitSelect id={`${id}-unit`} units={units} value={unit} onChange={setUnit} />
      </div>
      {x.linkUrl !== null ? (
        <div>
          <label className={s.label} htmlFor={`${id}-link`}>
            Web address
          </label>
          <input id={`${id}-link`} name="link" inputMode="url" className={s.input} required defaultValue={x.linkUrl} />
        </div>
      ) : (
        <div>
          <label className={s.label} htmlFor={`${id}-file`}>
            Another file <span className={s.optional}>Optional</span>
          </label>
          <div className={s.file}>
            <input id={`${id}-file`} name="file" type="file" accept={FILE_ACCEPT} />
          </div>
          {x.fileName ? <small className={m.present}>Now: {x.fileName}</small> : null}
        </div>
      )}
      <div>
        <label className={s.label} htmlFor={`${id}-note`}>
          Note for students <span className={s.optional}>Optional</span>
        </label>
        <textarea id={`${id}-note`} name="note" className={s.textarea} rows={2} maxLength={NOTE_LENGTH} defaultValue={x.note ?? ""} />
      </div>
      <Alert message={error} />
      <div className={`${s.dialogActions} ${m.actions}`}>
        <button type="button" className={`${s.button} ${s.danger}`} disabled={pending} onClick={() => turn(false)}>
          Switch off
        </button>
        <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
          Cancel
        </button>
        <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending} aria-busy={pending}>
          {pending ? "Saving…" : "Save"}
        </button>
      </div>
    </form>
  );
}

// ---- From another batch --------------------------------------------------------------

export function CopyMaterials({ offeringId, from }: { offeringId: number; from: Array<{ offeringId: number; label: string; count: number }> }) {
  const [state, run] = useActionState(copyMaterials, null);
  const [pending, start] = useTransition();
  return (
    <SkyDialogButton label="Copy from another batch" className={`${s.button} ${s.ghost} ${s.small}`} title="Copy from another batch">
      <form
        className={m.form}
        onSubmit={(e) => {
          e.preventDefault();
          const data = new FormData(e.currentTarget);
          start(() => run(data));
        }}
      >
        <input type="hidden" name="offeringId" value={offeringId} />
        <p>What this batch has already is not copied twice.</p>
        <select name="fromId" className={s.select} aria-label="Batch to copy from">
          {from.map((x) => (
            <option key={x.offeringId} value={x.offeringId}>
              {x.label} ({plural(x.count, "material")})
            </option>
          ))}
        </select>
        <Alert message={pending ? null : state?.error} />
        <div className={s.dialogActions}>
          <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
            Cancel
          </button>
          <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending} aria-busy={pending}>
            {pending ? "Copying…" : "Copy"}
          </button>
        </div>
      </form>
    </SkyDialogButton>
  );
}
