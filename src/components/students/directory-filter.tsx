"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { BatchOptions } from "@/components/batch-options";
import s from "@/components/sky/sky.module.css";

type Option = { id: number; name: string };

/**
 * Search (Enter) and dropdowns that apply as soon as they change. Batches are
 * those of the chosen programme; the section dropdown shows only when the
 * chosen batch has sections. Keeps the status tab.
 */
export function DirectoryFilter({
  q,
  programmeId,
  batchId,
  sectionId,
  hostel,
  status,
  programmes,
  batches,
  sections,
  clearHref,
}: {
  q: string;
  programmeId: number;
  batchId: number;
  sectionId: number;
  hostel: string;
  /** The status tab's address value ("" for current students). */
  status: string;
  programmes: Option[];
  batches: Array<Option & { programmeId: number; passedOut: boolean }>;
  sections: Array<Option & { batchId: number }>;
  clearHref: string | null;
}) {
  const shownBatches = programmeId ? batches.filter((b) => b.programmeId === programmeId) : batches;
  const shownSections = batchId ? sections.filter((x) => x.batchId === batchId) : [];

  const submit = (e: React.ChangeEvent<HTMLSelectElement>, reset: string[] = []) => {
    const form = e.currentTarget.form;
    if (!form) return;
    for (const name of reset) {
      const el = form.elements.namedItem(name);
      if (el instanceof HTMLSelectElement) el.value = "";
    }
    form.requestSubmit();
  };

  return (
    <Form action="/students/directory" replace className={a.filters}>
      {status ? <input type="hidden" name="status" value={status} /> : null}
      <div className={a.search}>
        <Search size={15} aria-hidden />
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Name, admission no., roll no. or phone"
          aria-label="Search students"
          className={s.input}
        />
      </div>
      {programmes.length > 1 ? (
        <select
          name="programmeId"
          defaultValue={programmeId || ""}
          onChange={(e) => submit(e, ["batchId", "sectionId"])}
          aria-label="Programme"
          className={s.select}
        >
          <option value="">All programmes</option>
          {programmes.map((p) => (
            <option key={p.id} value={p.id}>
              {p.name}
            </option>
          ))}
        </select>
      ) : null}
      {shownBatches.length > 0 ? (
        <select
          name="batchId"
          defaultValue={batchId || ""}
          onChange={(e) => submit(e, ["sectionId"])}
          aria-label="Batch"
          className={s.select}
        >
          <option value="">All batches</option>
          <BatchOptions batches={shownBatches.map((b) => ({ batchId: b.id, name: b.name, passedOut: b.passedOut }))} />
        </select>
      ) : null}
      {shownSections.length > 0 ? (
        <select
          name="sectionId"
          defaultValue={sectionId || ""}
          onChange={(e) => submit(e)}
          aria-label="Section"
          className={s.select}
        >
          <option value="">All sections</option>
          {shownSections.map((x) => (
            <option key={x.id} value={x.id}>
              Section {x.name}
            </option>
          ))}
        </select>
      ) : null}
      <select name="hostel" defaultValue={hostel} onChange={(e) => submit(e)} aria-label="Hostel" className={s.select}>
        <option value="">Hostellers and day scholars</option>
        <option value="1">Hostellers</option>
        <option value="0">Day scholars</option>
      </select>
      {clearHref ? (
        <Link href={clearHref} className={a.clear}>
          Clear
        </Link>
      ) : null}
    </Form>
  );
}
