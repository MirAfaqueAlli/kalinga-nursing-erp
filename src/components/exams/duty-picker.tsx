"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";

import { saveDutiesAction } from "@/app/(app)/exams/invigilation-actions";
import a from "@/components/admissions/admissions.module.css";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { findsStudent } from "@/lib/attendance-records-rules";
import { INVIGILATION_ROLES } from "@/lib/invigilation-rules";

import x from "./exams.module.css";

export type PickerStaff = {
  staffId: number;
  name: string;
  teaches: boolean;
  /** Their duty on this paper now, or null. */
  role: string | null;
  blocked: string | null;
  notes: string[];
  /** Papers of this exam they are on duty for. */
  duties: number;
};
type Other = { scheduleId: number; title: string; when: string; people: number };

const upper = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/** Tick the invigilators of a paper; the same people can be put on other papers. */
export function DutyPicker({ examId, scheduleId, people, others }: { examId: number; scheduleId: number; people: PickerStaff[]; others: Other[] }) {
  const [roles, setRoles] = useState<ReadonlyMap<number, string>>(() => new Map(people.flatMap((p) => (p.role ? [[p.staffId, p.role]] : []))));
  const [also, setAlso] = useState<ReadonlySet<number>>(new Set());
  const [search, setSearch] = useState("");
  const [only, setOnly] = useState(false);

  const set = (staffId: number, role: string | null) =>
    setRoles((was) => {
      const next = new Map(was);
      if (role) next.set(staffId, role);
      else next.delete(staffId);
      return next;
    });
  const found = people.filter((p) => findsStudent(search.trim(), { name: p.name, numbers: [] }) && (!only || roles.has(p.staffId)));
  const groups = [
    ["Teaching staff", found.filter((p) => p.teaches)],
    ["Other staff", found.filter((p) => !p.teaches)],
  ] as const;
  const chosen = JSON.stringify({ scheduleId, duties: [...roles].map(([staffId, role]) => ({ staffId, role })), also: roles.size ? [...also] : [] });
  const count = (n: number, one: string) => `${n} ${one}${n === 1 ? "" : "s"}`;

  return (
    <form action={saveDutiesAction} className={s.stack}>
      <input type="hidden" name="examId" value={examId} />
      <input type="hidden" name="chosen" value={chosen} />
      <section className={`${s.card} ${s.rise}`}>
        <div className={x.sheetBar}>
          <div className={a.search}>
            <Search size={15} aria-hidden />
            <input
              type="search"
              className={s.input}
              value={search}
              placeholder="Find a person"
              aria-label="Find a person"
              onChange={(e) => setSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") e.preventDefault();
              }}
            />
          </div>
          <div className={x.pair} role="group" aria-label="Show">
            <button type="button" aria-pressed={!only} onClick={() => setOnly(false)}>
              Everyone {people.length}
            </button>
            <button type="button" aria-pressed={only} onClick={() => setOnly(true)}>
              Chosen {roles.size}
            </button>
          </div>
        </div>
        {groups.map(([title, list]) =>
          list.length === 0 ? null : (
            <div key={title}>
              <h2 className={x.typeName}>{title}</h2>
              <ul className={x.staff}>
                {list.map((p) => {
                  const on = roles.has(p.staffId);
                  const off = p.blocked !== null && !on;
                  return (
                    <li key={p.staffId} data-off={off || undefined}>
                      <label>
                        <input type="checkbox" checked={on} disabled={off} onChange={(e) => set(p.staffId, e.target.checked ? (p.role ?? "invigilator") : null)} />
                        <span>
                          <strong>{p.name}</strong>
                          {p.blocked ? <small className={on ? x.bad : undefined}>{p.blocked}</small> : null}
                          {p.notes.length ? <small className={x.look}>{upper(p.notes.join(", "))}</small> : null}
                        </span>
                      </label>
                      <span className={x.dutyCount}>{p.duties > 0 ? `${count(p.duties, "paper")} in this exam` : ""}</span>
                      {on ? (
                        <select className={s.select} aria-label={`Duty of ${p.name}`} value={roles.get(p.staffId)} onChange={(e) => set(p.staffId, e.target.value)}>
                          {Object.entries(INVIGILATION_ROLES).map(([code, label]) => (
                            <option key={code} value={code}>
                              {label}
                            </option>
                          ))}
                        </select>
                      ) : null}
                    </li>
                  );
                })}
              </ul>
            </div>
          ),
        )}
        {found.length === 0 ? <p className={x.note}>{only && !search ? "Nobody is chosen." : "Nobody found."}</p> : null}
      </section>

      <div className={x.saveBar}>
        <div>
          <span>
            {roles.size === 0 ? "Nobody chosen" : `${roles.size} chosen`}
            {also.size > 0 && roles.size > 0 ? `, also for ${count(also.size, "other paper")}` : ""}
          </span>
          {others.length > 0 && roles.size > 0 ? (
            <SkyDialogButton label={also.size ? "Change other papers" : "Add other papers"} className={`${s.button} ${s.ghost}`} title="Same people for other papers too">
              <ul className={x.pickPapers}>
                {others.length > 1 ? (
                  <li>
                    <label>
                      <input type="checkbox" checked={also.size === others.length} onChange={(e) => setAlso(new Set(e.target.checked ? others.map((o) => o.scheduleId) : []))} />
                      <strong>All papers</strong>
                    </label>
                  </li>
                ) : null}
                {others.map((o) => (
                  <li key={o.scheduleId}>
                    <label>
                      <input
                        type="checkbox"
                        checked={also.has(o.scheduleId)}
                        onChange={(e) =>
                          setAlso((was) => {
                            const next = new Set(was);
                            if (e.target.checked) next.add(o.scheduleId);
                            else next.delete(o.scheduleId);
                            return next;
                          })
                        }
                      />
                      <span>
                        <strong>{o.title}</strong>
                        <small>
                          {o.when} · {o.people ? `${o.people} on duty` : "nobody yet"}
                        </small>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
              <div className={s.dialogActions}>
                <SkyCancel label="Done" />
              </div>
            </SkyDialogButton>
          ) : null}
          <Link href={`/exams/${examId}/invigilation`} className={`${s.button} ${s.ghost}`}>
            Cancel
          </Link>
          <SkySubmit className={`${s.button} ${s.primary}`} pendingLabel="Saving…">
            Save
          </SkySubmit>
        </div>
      </div>
    </form>
  );
}
