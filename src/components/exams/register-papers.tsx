"use client";

import { useState } from "react";

import { registerMySupplementaryAction } from "@/app/(app)/exams/actions";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { formatRupees } from "@/lib/library-rules";

import x from "./exams.module.css";

/** A student picks the papers to write again and sees what it costs before saying yes. */
export function RegisterPapers({ exam, papers, fee }: { exam: string; papers: Array<{ value: string; title: string; about: string }>; fee: number }) {
  const all = papers.map((p) => p.value);
  const [chosen, setChosen] = useState<string[]>(all);
  const total = fee * chosen.length;
  return (
    <SkyDialogButton label="Register" className={`${s.button} ${s.primary}`} title={`Register for ${exam}`} onClose={() => setChosen(all)}>
      <form action={registerMySupplementaryAction}>
        <ul className={x.pickPapers}>
          {papers.map((p) => (
            <li key={p.value}>
              <label>
                <input
                  type="checkbox"
                  name="paper"
                  value={p.value}
                  checked={chosen.includes(p.value)}
                  onChange={(e) => setChosen((was) => (e.target.checked ? [...was, p.value] : was.filter((v) => v !== p.value)))}
                />
                <span>
                  <strong>{p.title}</strong>
                  <small>{p.about}</small>
                </span>
              </label>
            </li>
          ))}
        </ul>
        <p>{fee > 0 ? `The fee is ${formatRupees(fee)} for a paper. ${chosen.length ? `${formatRupees(total)} will be added to your fees.` : ""}` : "There is no fee."}</p>
        <div className={s.dialogActions}>
          <SkyCancel />
          {chosen.length ? (
            <SkySubmit className={`${s.button} ${s.primary}`} pendingLabel="Registering…">
              Register for {chosen.length} {chosen.length === 1 ? "paper" : "papers"}
            </SkySubmit>
          ) : null}
        </div>
      </form>
    </SkyDialogButton>
  );
}
