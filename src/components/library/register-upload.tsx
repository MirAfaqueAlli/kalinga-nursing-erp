"use client";

import { Download, FileSpreadsheet, UploadCloud } from "lucide-react";
import Link from "next/link";
import { useState, useTransition } from "react";

import { type CheckedRegister, checkRegisterAction, saveRegisterAction } from "@/app/(app)/library/books/actions";
import u from "@/components/import/import.module.css";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";

import b from "./books.module.css";

const count = (n: number, one: string, many: string) => `${n.toLocaleString("en-IN")} ${n === 1 ? one : many}`;

/** Books from Excel: the sheet to fill in, the file, what it would add, and only then saving. */
export function RegisterUpload() {
  const [file, setFile] = useState<File | null>(null);
  const [checked, setChecked] = useState<CheckedRegister | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saved, setSaved] = useState<{ books: number; copies: number } | null>(null);
  const [pending, start] = useTransition();
  const ok = checked?.ok ? checked : null;
  useLeaveWarning(Boolean(ok && ok.copies > 0) && !saved && !pending, "The books in the file are not saved. Leave without saving?");

  const send = (chosen: File, more: Record<string, string> = {}) => {
    const form = new FormData();
    form.set("file", chosen);
    for (const [k, v] of Object.entries(more)) form.set(k, v);
    return form;
  };
  const choose = (chosen: File | undefined) => {
    if (!chosen) return;
    setFile(chosen);
    setChecked(null);
    setSaved(null);
    setError(null);
    start(async () => {
      try {
        setChecked(await checkRegisterAction(send(chosen)));
      } catch {
        // Too large to be sent, changed on the disk, or no connection.
        setChecked({ ok: false, error: "The file could not be sent. Choose it again. It may be larger than 2 MB, or there is no internet." });
      }
    });
  };
  const save = () =>
    start(async () => {
      setError(null);
      try {
        const res = await saveRegisterAction(send(file!, { copies: String(ok!.copies) }));
        if (res.ok) setSaved(res);
        else setError(res.error);
      } catch {
        setError("The books could not be saved. Choose the file again.");
      }
    });

  return (
    <>
      <section className={`${s.card} ${u.card}`}>
        <div className={u.top}>
          <p className={s.hint} style={{ margin: 0 }}>
            The columns are those of the accession register. Several copies in one row: 59/I/59 to 105/I/105.
          </p>
          <a href="/library/books/sheet" className={`${s.button} ${s.ghost} ${s.small}`} download>
            <Download size={15} aria-hidden /> Download the empty sheet
          </a>
        </div>
        <label className={`${u.drop} ${file ? u.dropPicked : ""}`}>
          {file ? <FileSpreadsheet size={28} aria-hidden /> : <UploadCloud size={28} aria-hidden />}
          <strong>{file?.name ?? "Drop the filled sheet here or choose it"}</strong>
          <span>{pending && !checked ? "Reading…" : file ? "Choose again to use another file." : "Excel (.xlsx)"}</span>
          <input
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            aria-label="Filled sheet"
            disabled={pending}
            onChange={(e) => {
              choose(e.currentTarget.files?.[0]);
              // The same file can be chosen again after it was corrected.
              e.currentTarget.value = "";
            }}
          />
        </label>
      </section>

      {checked && !checked.ok ? (
        <div className={`${s.banner} ${s.bannerError}`} style={{ marginTop: 16 }} role="alert">
          {checked.error}
        </div>
      ) : null}

      {saved ? (
        <div className={`${s.banner} ${s.bannerOk}`} style={{ marginTop: 16 }} role="status">
          Saved: {count(saved.books, "new book", "new books")} and {count(saved.copies, "copy", "copies")}. <Link href="/library/books">See the books</Link>
        </div>
      ) : null}

      {ok && ok.totalProblems > 0 ? (
        <section className={`${s.card} ${b.card}`} role="alert">
          <div className={b.head}>
            <h2>
              {count(ok.totalProblems, "row", "rows")} to correct
            </h2>
          </div>
          <p className={b.note}>
            {ok.copies > 0 || saved ? "These rows are left out. Correct them in the file and upload the whole file again: what is saved already is not added twice." : "Correct the file and choose it again."}
            {ok.totalProblems > ok.problems.length ? ` The first ${ok.problems.length} are shown.` : ""}
          </p>
          <ul className={b.problems}>
            {ok.problems.map((x) => (
              <li key={x.row}>
                <b>Row {x.row}</b>
                {x.text}
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {ok && !saved && ok.copies === 0 && ok.totalProblems === 0 ? (
        <div className={`${s.banner} ${s.bannerOk}`} style={{ marginTop: 16 }} role="status">
          All books in this file are already saved. There is nothing new.
        </div>
      ) : null}

      {ok && !saved && ok.copies > 0 ? (
        <section className={`${s.card} ${b.card}`}>
          <div className={b.head}>
            <h2>
              Check: {count(ok.newBooks, "new book", "new books")}, {count(ok.copies, "copy", "copies")}
            </h2>
          </div>
          <p className={b.note}>
            {[
              ok.oldBooks > 0 ? `${count(ok.oldBooks, "book is", "books are")} in the library already and only ${ok.oldBooks === 1 ? "gets" : "get"} more copies.` : "",
              ok.skipped > 0 ? `${count(ok.skipped, "copy was", "copies were")} saved before and ${ok.skipped === 1 ? "is" : "are"} left out.` : "",
              ok.withdrawn > 0 ? `${count(ok.withdrawn, "copy has", "copies have")} a withdrawal number or date and ${ok.withdrawn === 1 ? "is" : "are"} saved as withdrawn.` : "",
              ok.totalRows > ok.rows.length ? `The first ${ok.rows.length} of ${ok.totalRows.toLocaleString("en-IN")} rows are shown.` : "",
            ]
              .filter(Boolean)
              .join(" ")}
          </p>
          <div className={s.tableWrap}>
            <table className={s.table}>
              <thead>
                <tr>
                  <th scope="col">Row</th>
                  <th scope="col">Accession number</th>
                  <th scope="col">Book</th>
                  <th scope="col">Class</th>
                  <th scope="col" className={s.num}>
                    Copies
                  </th>
                </tr>
              </thead>
              <tbody>
                {ok.rows.map((r) => (
                  <tr key={r.row}>
                    <td data-label="Row">{r.row}</td>
                    <td data-label="Accession number">
                      <span className={b.no}>{r.numbers}</span>
                    </td>
                    <td>
                      <b>{r.title}</b> {r.isNew ? null : <span className={`${s.pill} ${s.pillSky}`}>More copies</span>}
                      {r.withdrawn ? <span className={`${s.pill} ${s.pillGrey}`}>Withdrawn</span> : null}
                      <span className={b.sub}>{r.author}</span>
                    </td>
                    <td data-label="Class">{r.className}</td>
                    <td data-label="Copies" className={s.num}>
                      {r.copies}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className={b.save}>
            {error ? (
              <div className={`${s.banner} ${s.bannerError}`} style={{ margin: 0, flex: "1 1 320px" }} role="alert">
                {error}
              </div>
            ) : null}
            <button type="button" className={`${s.button} ${s.primary}`} disabled={pending} aria-busy={pending} onClick={save}>
              {pending ? "Saving…" : `Save ${count(ok.copies, "copy", "copies")}`}
            </button>
          </div>
        </section>
      ) : null}
    </>
  );
}
