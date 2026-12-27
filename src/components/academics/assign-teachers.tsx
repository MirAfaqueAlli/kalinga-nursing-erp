"use client";

import { Check, Plus, Search, TriangleAlert, Undo2, UsersRound, X } from "lucide-react";
import { useActionState, useEffect, useMemo, useRef, useState, useTransition, type ReactNode } from "react";

import { Avatar } from "@/components/departments/head-picker";
import { SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import { type AssignPerson, type AssignSubject, type RolePart } from "@/lib/subject-rules";

import c from "./academics.module.css";

type Result = { error: string } | null;

type Draft = {
  roles: Record<number, string[]>;
  /** Who takes the classes of a teacher taken off: a staff id, "none", or "" = not chosen. */
  to: Record<number, string>;
  /** Who gets the classes without a teacher. */
  give: string;
};

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

const start = (x: AssignSubject): Draft => ({
  roles: Object.fromEntries(x.teachers.map((t) => [t.staffId, t.roles])),
  to: {},
  give: "",
});
/** "9 teachers · 1 has left": someone who left isn't counted as teaching. */
function countText(x: AssignSubject, staffIds: readonly number[]): string {
  const left = staffIds.filter((id) => x.teachers.some((t) => t.staffId === id && t.left)).length;
  return `${plural(staffIds.length - left, "teacher")}${left > 0 ? ` · ${left} ${left === 1 ? "has" : "have"} left` : ""}`;
}
const teachesIn = (d: Draft) => Object.entries(d.roles).flatMap(([id, roles]) => (roles.length > 0 ? [Number(id)] : []));
const sameRoles = (a: string[] = [], b: string[] = []) => a.length === b.length && a.every((x) => b.includes(x));

function isChanged(x: AssignSubject, d: Draft): boolean {
  const before = start(x);
  const ids = new Set([...Object.keys(before.roles), ...Object.keys(d.roles)].map(Number));
  return d.give !== "" || [...ids].some((id) => !sameRoles(before.roles[id], d.roles[id]));
}

type Action = (prev: Result, formData: FormData) => Promise<Result>;

/** What is chosen on the page but not saved yet, for one subject or many. */
function usePlan({
  action,
  returnTo,
  subjects,
  people,
}: {
  action: Action;
  returnTo: string;
  subjects: AssignSubject[];
  people: AssignPerson[];
}) {
  const [drafts, setDrafts] = useState<Record<number, Draft>>(() =>
    Object.fromEntries(subjects.map((x) => [x.offeringId, start(x)])),
  );
  const [state, run] = useActionState(action, null);
  const [pending, startTransition] = useTransition();

  const names = useMemo(() => {
    const map = new Map(people.map((p) => [p.staffId, p.name]));
    for (const x of subjects) for (const t of x.teachers) map.set(t.staffId, t.name);
    return map;
  }, [people, subjects]);
  const nameOf = (id: number) => names.get(id) ?? "";
  const byName = (a: number, b: number) => nameOf(a).localeCompare(nameOf(b));

  const change = (id: number, to: Partial<Draft>) =>
    setDrafts((all) => ({ ...all, [id]: { ...all[id], ...to } }));

  const toggle = (id: number, staffId: number, part: string) =>
    setDrafts((all) => {
      const d = all[id];
      const had = d.roles[staffId] ?? [];
      const roles = had.includes(part) ? had.filter((x) => x !== part) : [...had, part];
      const next: Draft = { ...d, roles: { ...d.roles, [staffId]: roles } };
      if (roles.length === 0) {
        // Someone who no longer teaches it can't be handed its classes.
        if (next.give === String(staffId)) next.give = "";
        next.to = Object.fromEntries(Object.entries(next.to).filter(([, v]) => v !== String(staffId)));
      }
      return { ...all, [id]: next };
    });

  const changed = subjects.filter((x) => isChanged(x, drafts[x.offeringId]));
  const leavingOf = (x: AssignSubject) => x.teachers.filter((t) => (drafts[x.offeringId].roles[t.staffId] ?? []).length === 0);
  const unanswered = changed.filter((x) =>
    leavingOf(x).some((t) => t.classes > 0 && !drafts[x.offeringId].to[t.staffId]),
  ).length;

  const dirty = changed.length > 0 && !pending;
  useLeaveWarning(dirty, "Leave without saving the teachers you chose?");

  const save = () => {
    const data = new FormData();
    data.set("returnTo", returnTo);
    data.set(
      "plan",
      JSON.stringify(
        changed.map((x) => {
          const d = drafts[x.offeringId];
          return {
            offeringId: x.offeringId,
            was: x.was,
            teachers: teachesIn(d).map((staffId) => ({ staffId, roles: d.roles[staffId] })),
            leaving: leavingOf(x).map((t) => {
              const to = d.to[t.staffId];
              return { staffId: t.staffId, to: to === "none" ? "none" : Number(to) || null };
            }),
            give: Number(d.give) || null,
          };
        }),
      ),
    );
    startTransition(() => run(data));
  };

  /** Subjects someone teaches with what is chosen here, saved or not. */
  const subjectsOf = (p: AssignPerson) =>
    p.otherSubjects + subjects.filter((x) => (drafts[x.offeringId].roles[p.staffId] ?? []).length > 0).length;
  const undo = () => setDrafts(Object.fromEntries(subjects.map((x) => [x.offeringId, start(x)])));

  return { drafts, change, toggle, changed, leavingOf, unanswered, save, undo, subjectsOf, nameOf, byName, pending, error: pending ? null : (state?.error ?? null) };
}

type Plan = ReturnType<typeof usePlan>;

/** Who takes the classes of a teacher taken off, and the classes that have no teacher. */
function Questions({ subject: x, plan, wrap }: { subject: AssignSubject; plan: Plan; wrap: (key: string, node: ReactNode) => ReactNode }) {
  const d = plan.drafts[x.offeringId];
  const chosen = teachesIn(d).sort(plan.byName);
  const options = chosen.map((id) => (
    <option key={id} value={id}>
      {plan.nameOf(id)}
    </option>
  ));
  return (
    <>
      {plan
        .leavingOf(x)
        .filter((t) => t.classes > 0)
        .map((t) =>
          wrap(
            String(t.staffId),
            <label>
              <TriangleAlert size={16} aria-hidden />
              <span>
                {t.name} has {plural(t.classes, "class", "classes")} of this subject. Who takes {t.classes === 1 ? "it" : "them"}?
              </span>
              <select
                className={s.select}
                value={d.to[t.staffId] ?? ""}
                onChange={(e) => plan.change(x.offeringId, { to: { ...d.to, [t.staffId]: e.target.value } })}
              >
                <option value="" disabled>
                  Choose…
                </option>
                {options}
                <option value="none">Nobody yet</option>
              </select>
            </label>,
          ),
        )}
      {x.alone > 0 && chosen.length > 0
        ? wrap(
            "alone",
            <label>
              <TriangleAlert size={16} aria-hidden />
              <span>
                {plural(x.alone, "class", "classes")} on the timetable {x.alone === 1 ? "has" : "have"} no teacher. Give{" "}
                {x.alone === 1 ? "it" : "them"} to:
              </span>
              <select className={s.select} value={d.give} onChange={(e) => plan.change(x.offeringId, { give: e.target.value })}>
                <option value="">Nobody yet</option>
                {options}
              </select>
            </label>,
          )
        : null}
    </>
  );
}

function SaveButton({ plan }: { plan: Plan }) {
  return (
    <button
      type="button"
      className={`${s.button} ${s.primary}`}
      disabled={plan.pending || plan.changed.length === 0 || plan.unanswered > 0}
      aria-busy={plan.pending}
      onClick={plan.save}
    >
      {plan.pending ? (
        <>
          <span className={s.spinner} aria-hidden /> Saving…
        </>
      ) : (
        "Save"
      )}
    </button>
  );
}

/** "Change teachers" on a subject's page: the panel with every teacher, saved from the panel itself. */
export function ChangeTeachers({
  action,
  returnTo,
  subject,
  people,
  parts,
}: {
  action: Action;
  returnTo: string;
  subject: AssignSubject;
  people: AssignPerson[];
  parts: RolePart[];
}) {
  const [subjects] = useState([subject]);
  const plan = usePlan({ action, returnTo, subjects, people });
  const [open, setOpen] = useState(false);
  const roles = plan.drafts[subject.offeringId].roles;
  return (
    <>
      <button type="button" className={`${s.button} ${s.primary}`} onClick={() => setOpen(true)}>
        <UsersRound size={16} aria-hidden /> {subject.teachers.length > 0 ? "Change teachers" : "Assign teachers"}
      </button>
      {open ? (
        <TeacherPanel
          subject={subject}
          parts={partsOf(subject, parts, roles)}
          people={people}
          roles={roles}
          subjectsOf={plan.subjectsOf}
          onToggle={(staffId, part) => plan.toggle(subject.offeringId, staffId, part)}
          mayClose={() => !plan.pending && (plan.changed.length === 0 || window.confirm("Leave without saving the teachers you chose?"))}
          onClose={() => {
            plan.undo();
            setOpen(false);
          }}
          above={
            <>
              <Questions
                subject={subject}
                plan={plan}
                wrap={(key, node) => (
                  <div key={key} className={c.askBox}>
                    {node}
                  </div>
                )}
              />
              {plan.error ? (
                <div className={`${s.banner} ${s.bannerError}`} role="alert">
                  {plan.error}
                </div>
              ) : null}
            </>
          }
          button={<SaveButton plan={plan} />}
        />
      ) : null}
    </>
  );
}

/** Parts to tick for a subject: those it has and those someone already does. */
const partsOf = (x: AssignSubject, parts: RolePart[], roles: Record<number, string[]>) =>
  parts.filter((p) => x.parts.some((k) => k.code === p.code) || Object.values(roles).some((list) => list.includes(p.code)));

/** Every subject of a batch in one table: who teaches each part, and one Save. */
export function AssignTeachers({
  action,
  returnTo,
  subjects,
  people,
  parts,
}: {
  action: Action;
  returnTo: string;
  subjects: AssignSubject[];
  people: AssignPerson[];
  parts: RolePart[];
}) {
  const plan = usePlan({ action, returnTo, subjects, people });
  const { drafts, changed, nameOf, unanswered, pending } = plan;
  const [openFor, setOpenFor] = useState<number | null>(null);
  const open = subjects.find((x) => x.offeringId === openFor) ?? null;
  /** The part whose teachers are looked at. */
  const [listFor, setListFor] = useState<{ offeringId: number; part: string } | null>(null);
  const listed = subjects.find((x) => x.offeringId === listFor?.offeringId) ?? null;

  return (
    <>
      <section className={`${s.card} ${s.rise}`}>
        <table className={`${s.table} ${c.assign}`}>
          <thead>
            <tr>
              <th>Subject</th>
              {parts.map((p) => (
                <th key={p.code}>{p.label}</th>
              ))}
            </tr>
          </thead>
          {subjects.map((x) => {
            const d = drafts[x.offeringId];
            const chosen = teachesIn(d).sort(plan.byName);
            return (
              <tbody key={x.offeringId} className={isChanged(x, d) ? c.changed : undefined}>
                <tr>
                  <td>
                    <strong>{x.title}</strong>
                    <small>{x.code}</small>
                  </td>
                  {parts.map((p) => {
                    const need = x.parts.find((k) => k.code === p.code);
                    const who = chosen.filter((id) => d.roles[id].includes(p.code));
                    if (!need && who.length === 0) {
                      return (
                        <td key={p.code} className={c.noPart} data-label={p.label} title={`No ${p.label.toLowerCase()} hours in the Curriculum`}>
                          –
                        </td>
                      );
                    }
                    return (
                      <td key={p.code} data-label={p.label}>
                        {who.length > 0 ? (
                          <div className={c.picked}>
                            <button
                              type="button"
                              className={c.pick}
                              onClick={() => setListFor({ offeringId: x.offeringId, part: p.code })}
                              aria-label={`${x.title}, ${p.label}: see ${countText(x, who)}`}
                            >
                              <UsersRound size={16} aria-hidden /> {countText(x, who)}
                            </button>
                            <button
                              type="button"
                              className={c.pickAdd}
                              onClick={() => setOpenFor(x.offeringId)}
                              aria-label={`${x.title}, ${p.label}: add teachers`}
                              title="Add teachers"
                            >
                              <Plus size={18} aria-hidden />
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            className={`${c.pick} ${c.pickEmpty}`}
                            onClick={() => setOpenFor(x.offeringId)}
                            aria-label={`${x.title}, ${p.label}: choose teachers`}
                          >
                            <Plus size={16} aria-hidden /> Choose
                          </button>
                        )}
                        {need && need.hours > 0 ? <small>{need.hours} hours</small> : null}
                      </td>
                    );
                  })}
                </tr>
                <Questions
                  subject={x}
                  plan={plan}
                  wrap={(key, node) => (
                    <tr key={key} className={c.ask}>
                      <td colSpan={parts.length + 1}>{node}</td>
                    </tr>
                  )}
                />
              </tbody>
            );
          })}
        </table>
      </section>

      <div className={c.coverBar}>
        {plan.error ? (
          <div className={`${s.banner} ${s.bannerError}`} role="alert">
            {plan.error}
          </div>
        ) : null}
        <div>
          <span>
            {changed.length === 0 ? (
              "Nothing changed yet"
            ) : (
              <>
                <strong>{plural(changed.length, "subject")}</strong> changed
                {unanswered > 0 ? ", say who takes the classes first" : ""}
              </>
            )}
          </span>
        </div>
        <div>
          {changed.length > 0 ? (
            <button
              type="button"
              className={`${s.button} ${s.ghost}`}
              disabled={pending}
              onClick={plan.undo}
            >
              <Undo2 size={15} aria-hidden /> Undo all
            </button>
          ) : null}
          <SaveButton plan={plan} />
        </div>
      </div>

      {listed && listFor ? (
        <TeacherList
          subject={listed}
          part={parts.find((p) => p.code === listFor.part)?.label ?? listFor.part}
          staffIds={teachesIn(drafts[listed.offeringId])
            .filter((id) => drafts[listed.offeringId].roles[id].includes(listFor.part))
            .sort(plan.byName)}
          people={people}
          nameOf={nameOf}
          onClose={() => setListFor(null)}
          onChange={() => {
            setListFor(null);
            setOpenFor(listed.offeringId);
          }}
        />
      ) : null}
      {open ? (
        <TeacherPanel
          key={open.offeringId}
          subject={open}
          parts={partsOf(open, parts, drafts[open.offeringId].roles)}
          people={people}
          roles={drafts[open.offeringId].roles}
          subjectsOf={plan.subjectsOf}
          onToggle={(staffId, part) => plan.toggle(open.offeringId, staffId, part)}
          onClose={() => setOpenFor(null)}
        />
      ) : null}
    </>
  );
}

/** Everyone who teaches one part of a subject, in a window that scrolls. */
function TeacherList({
  subject,
  part,
  staffIds,
  people,
  nameOf,
  onClose,
  onChange,
}: {
  subject: AssignSubject;
  part: string;
  staffIds: number[];
  people: AssignPerson[];
  nameOf: (id: number) => string;
  onClose: () => void;
  onChange: () => void;
}) {
  return (
    <SkyDialog title={subject.title} onClose={onClose}>
      <p className={c.listNote}>
        {part} · {countText(subject, staffIds)}
      </p>
      <ul className={c.teacherList}>
        {staffIds.map((id) => {
          const left = subject.teachers.some((t) => t.staffId === id && t.left);
          return (
            <li key={id}>
              <Avatar name={nameOf(id)} seed={id} />
              <span>
                <strong>{nameOf(id)}</strong>
                <small className={left ? c.missing : undefined}>
                  {left ? "No longer works here" : people.find((p) => p.staffId === id)?.designation}
                </small>
              </span>
            </li>
          );
        })}
      </ul>
      <div className={s.dialogActions}>
        <button type="button" className={`${s.button} ${s.ghost}`} onClick={onClose}>
          Close
        </button>
        <button type="button" className={`${s.button} ${s.primary}`} onClick={onChange}>
          Add or remove
        </button>
      </div>
    </SkyDialog>
  );
}

/** The panel at the side with every teacher: search, then tick what each one teaches. */
function TeacherPanel({
  subject,
  parts,
  people,
  roles,
  subjectsOf,
  onToggle,
  onClose,
  mayClose = () => true,
  above,
  button,
}: {
  subject: AssignSubject;
  parts: RolePart[];
  people: AssignPerson[];
  roles: Record<number, string[]>;
  subjectsOf: (p: AssignPerson) => number;
  onToggle: (staffId: number, part: string) => void;
  onClose: () => void;
  /** Asked before the panel closes by itself: the cross, Escape or a press outside. */
  mayClose?: () => boolean;
  /** Shown above the button at the bottom. */
  above?: ReactNode;
  /** Instead of "Done". */
  button?: ReactNode;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  // Those already teaching it come first; the order stays put while ticking.
  const [list] = useState(() => {
    const gone = subject.teachers
      .filter((t) => !people.some((p) => p.staffId === t.staffId))
      .map((t) => ({ staffId: t.staffId, name: t.name, code: null, designation: null, otherSubjects: 0, classes: 0, left: true }));
    const has = (id: number) => (roles[id] ?? []).length > 0;
    return [...gone, ...people.map((p) => ({ ...p, left: false }))].sort((a, b) => Number(has(b.staffId)) - Number(has(a.staffId)) || a.name.localeCompare(b.name));
  });
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const shown = list.filter((p) => {
    const text = `${p.name} ${p.code ?? ""} ${p.designation ?? ""}`.toLowerCase();
    return words.every((w) => text.includes(w));
  });
  const chosen = Object.values(roles).filter((x) => x.length > 0).length;
  const columns = { gridTemplateColumns: `minmax(0, 1fr) repeat(${parts.length}, var(--tick, 84px))` };
  const close = () => {
    if (mayClose()) ref.current?.close();
  };
  return (
    <dialog
      ref={ref}
      className={c.panel}
      aria-labelledby="panel-title"
      onClose={onClose}
      onCancel={(e) => {
        if (!mayClose()) e.preventDefault();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className={c.panelBody}>
        <header>
          <div>
            <h3 id="panel-title">{subject.title}</h3>
            <p>Tick what each teacher teaches</p>
          </div>
          <button type="button" className={c.remove} onClick={close} aria-label="Close">
            <X size={18} aria-hidden />
          </button>
        </header>
        <div className={c.panelSearch}>
          <Search size={16} aria-hidden />
          <input
            type="search"
            className={s.input}
            placeholder={`Search ${plural(list.length, "teacher")} by name, code or designation`}
            aria-label="Search teachers"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <div className={c.panelHead} style={columns} aria-hidden>
          <span>Teacher</span>
          {parts.map((p) => (
            <span key={p.code}>{p.label}</span>
          ))}
        </div>
        <ul>
          {shown.map((p) => {
            const mine = roles[p.staffId] ?? [];
            const n = subjectsOf(p);
            return (
              <li key={p.staffId} style={columns} className={mine.length > 0 ? c.panelOn : undefined}>
                <div>
                  <Avatar name={p.name} seed={p.staffId} />
                  <span>
                    <strong>{p.name}</strong>
                    <small>
                      {p.left
                        ? "No longer works here"
                        : [
                            p.designation,
                            n > 0 ? plural(n, "subject") : "No subjects yet",
                            p.classes > 0 ? `${plural(p.classes, "class", "classes")} a week` : null,
                          ]
                            .filter(Boolean)
                            .join(" · ")}
                    </small>
                  </span>
                </div>
                {parts.map((k) => (
                  <label key={k.code} className={c.tick}>
                    <input
                      type="checkbox"
                      checked={mine.includes(k.code)}
                      disabled={p.left && !mine.includes(k.code)}
                      onChange={() => onToggle(p.staffId, k.code)}
                      aria-label={`${p.name} teaches ${k.label}`}
                    />
                    <span aria-hidden>
                      <Check size={14} strokeWidth={3.2} />
                    </span>
                  </label>
                ))}
              </li>
            );
          })}
          {shown.length === 0 ? <li className={c.panelNone}>{list.length === 0 ? "No teaching staff added yet" : "No teacher found"}</li> : null}
        </ul>
        {above ? <div className={c.panelAbove}>{above}</div> : null}
        <footer>
          <span>{chosen === 0 ? "Nobody chosen" : `${chosen} chosen`}</span>
          {button ?? (
            <button type="button" className={`${s.button} ${s.primary}`} onClick={close}>
              Done
            </button>
          )}
        </footer>
      </div>
    </dialog>
  );
}
