"use client";

import { X } from "lucide-react";
import { useState } from "react";

import s from "@/components/sky/sky.module.css";
import type { SubjectOption } from "@/lib/library-books";

import b from "./books.module.css";

/** Ticks subjects from a searchable list; sends each as `subject`. */
export function SubjectPicker({ subjects, chosen = [] }: { subjects: SubjectOption[]; chosen?: SubjectOption[] }) {
  // A subject switched off since stays until it is taken away here.
  const all = [...subjects, ...chosen.filter((c) => !subjects.some((x) => x.courseId === c.courseId))];
  const [ids, setIds] = useState<number[]>(() => chosen.map((c) => c.courseId));
  const [q, setQ] = useState("");
  const words = q.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = all.filter((x) => words.every((w) => `${x.code} ${x.title}`.toLowerCase().includes(w)));
  const toggle = (id: number) => setIds((now) => (now.includes(id) ? now.filter((x) => x !== id) : [...now, id]));
  return (
    <div>
      {ids.length > 0 ? (
        <div className={b.picked}>
          {all
            .filter((x) => ids.includes(x.courseId))
            .map((x) => (
              <button key={x.courseId} type="button" onClick={() => toggle(x.courseId)} aria-label={`Take away ${x.title}`}>
                {x.code} {x.title} <X size={14} aria-hidden />
              </button>
            ))}
        </div>
      ) : null}
      {ids.map((id) => (
        <input key={id} type="hidden" name="subject" value={id} />
      ))}
      <input
        type="search"
        className={s.input}
        placeholder="Search a subject"
        aria-label="Search a subject"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        // Enter would save the whole form.
        onKeyDown={(e) => (e.key === "Enter" ? e.preventDefault() : undefined)}
      />
      <div className={b.choices}>
        {shown.map((x) => (
          <label key={x.courseId}>
            <input type="checkbox" checked={ids.includes(x.courseId)} onChange={() => toggle(x.courseId)} />
            <b>{x.code}</b>
            {x.title}
          </label>
        ))}
        {shown.length === 0 ? <p>No subject found.</p> : null}
      </div>
    </div>
  );
}
