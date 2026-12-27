"use client";

import { Check, Search, Sparkles, Undo2, UsersRound, X } from "lucide-react";
import { useActionState, useEffect, useMemo, useRef, useState, useTransition } from "react";

import a from "@/components/admissions/admissions.module.css";
import { Avatar } from "@/components/departments/head-picker";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { SkyMore } from "@/components/sky/more-menu";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import st from "@/components/students/students.module.css";
import { alike, canTake, isToArrange, suggestAll, type FreeTeacher } from "@/lib/class-cover-rules";
import { addDaysIso, formatTimeShort, getIsoDayOfWeek, weekdayLabel } from "@/lib/timetable-rules";

import c from "./academics.module.css";
import type { FormAction } from "./timetable-forms";

type PlainAction = (f: FormData) => Promise<void>;
const plural = (n: number, one: string, many = `${one}es`) => `${n} ${n === 1 ? one : many}`;
const matches = (text: string, q: string) => {
  const low = text.toLowerCase();
  return q.trim().toLowerCase().split(/\s+/).every((w) => low.includes(w));
};

// ---- The classes of one absent teacher ---------------------------------------------

/** One class of an absent teacher on one day. */
export type AbsenceClass = {
  subId: number;
  slotId: number;
  date: string;
  /** "Today, Saturday 26/12/2026" */
  dateText: string;
  /** "Every Saturday 09:50" */
  weekly: string;
  startTime: string;
  endTime: string;
  title: string;
  where: string;
  status: string;
  over: boolean;
  substituteId: number | null;
  substituteName: string | null;
  free: Array<Omit<FreeTeacher, "name">>;
  /** Why the others can't, by staff id. */
  busy: Record<number, string>;
};
export type SubstitutePerson = {
  staffId: number;
  name: string;
  post: string | null;
  /** Classes taken for others this year. */
  covers: number;
};

/** Where the panel was opened: for one class, or for everything still to arrange. */
type Opened = { row: AbsenceClass | null };

/** Every class of an absent teacher: choose who takes them, one by one, by weekly class or all together, and ask with one button. */
export function ArrangeAbsence({
  rows,
  people,
  teacher,
  canEdit,
  returnTo,
  askAction,
  acceptAction,
  settleAction,
}: {
  rows: AbsenceClass[];
  people: SubstitutePerson[];
  teacher: string | null;
  canEdit: boolean;
  returnTo: string;
  askAction: FormAction;
  acceptAction: PlainAction;
  settleAction: FormAction;
}) {
  const [chosen, setChosen] = useState<ReadonlyMap<number, number>>(new Map());
  const [agreed, setAgreed] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [state, run] = useActionState(askAction, null);
  const [pending, start] = useTransition();
  const nameOf = useMemo(() => new Map(people.map((p) => [p.staffId, p.name])), [people]);
  const open = rows.filter((x) => !x.over && isToArrange(x.status));
  const covers = useMemo(() => new Map(people.map((p) => [p.staffId, p.covers])), [people]);
  const suggested = useMemo(
    () => suggestAll(rows.filter((x) => !x.over && isToArrange(x.status)), chosen, covers),
    [rows, chosen, covers],
  );
  const missing = open.filter((x) => !chosen.has(x.subId)).length;
  useLeaveWarning(chosen.size > 0 && !pending, "Leave without saving the teachers you chose?");

  const pick = (staffId: number, wanted: AbsenceClass[]) => {
    const next = new Map(chosen);
    for (const x of canTake(staffId, wanted, rows, chosen)) {
      // Choosing who takes it already only takes back another choice.
      if (x.substituteId === staffId && (x.status === "assigned" || x.status === "accepted")) next.delete(x.subId);
      else next.set(x.subId, staffId);
    }
    setChosen(next);
    setOpened(null);
  };
  const undo = (subId: number) => {
    const next = new Map(chosen);
    next.delete(subId);
    setChosen(next);
  };
  const send = () => {
    const data = new FormData();
    data.set("returnTo", returnTo);
    if (agreed) data.set("agreed", "1");
    for (const [subId, staffId] of chosen) data.set(`sub_${subId}`, String(staffId));
    start(() => run(data));
  };
  const accept = (list: AbsenceClass[]) => {
    const data = new FormData();
    data.set("returnTo", returnTo);
    for (const x of list) data.append("subId", String(x.subId));
    start(() => acceptAction(data));
  };

  return (
    <>
      <section className={`${s.card} ${s.rise}`}>
        <div className={`${a.cardHead} ${st.pad}`}>
          <h2>{plural(rows.length, "class")}</h2>
          {canEdit && open.length > 0 ? (
            <div>
              {suggested.size > chosen.size ? (
                <button
                  type="button"
                  className={`${s.button} ${s.ghost} ${s.small}`}
                  disabled={pending}
                  onClick={() => setChosen(suggested)}
                >
                  <Sparkles size={15} aria-hidden /> Suggest {open.length > 1 ? "for all" : "someone"}
                </button>
              ) : null}
              {open.length > 1 ? (
                <button
                  type="button"
                  className={`${s.button} ${s.primary} ${s.small}`}
                  disabled={pending}
                  onClick={() => setOpened({ row: null })}
                >
                  <UsersRound size={15} aria-hidden /> One teacher for all
                </button>
              ) : null}
            </div>
          ) : null}
        </div>
        <ul className={r.list}>
          {rows.map((x) => {
            const draft = chosen.get(x.subId);
            const same = alike(rows, x);
            const waitingToo = x.status === "assigned" ? same.all : [];
            return (
              <li key={x.subId} className={`${r.row} ${c.absentClass} ${x.over ? r.off : ""} ${draft ? c.absentNew : ""}`}>
                <div className={c.coverWho}>
                  <strong>{x.dateText}</strong>
                  <small>
                    {formatTimeShort(x.startTime)}–{formatTimeShort(x.endTime)}
                  </small>
                </div>
                <div className={c.coverWho}>
                  <strong>{x.title}</strong>
                  <small>{x.where}</small>
                </div>
                <div className={c.coverWho}>
                  <Outcome row={x} draft={draft ? (nameOf.get(draft) ?? null) : null} teacher={teacher} />
                </div>
                <div className={c.coverPick}>
                  {!canEdit || x.over ? null : (
                    <>
                      {draft ? (
                        <button
                          type="button"
                          className={c.remove}
                          onClick={() => undo(x.subId)}
                          aria-label={`${x.title}, ${x.dateText}: undo the choice`}
                          title="Undo"
                        >
                          <X size={17} aria-hidden />
                        </button>
                      ) : x.status === "assigned" ? (
                        <button
                          type="button"
                          className={`${s.button} ${s.ghost} ${s.small}`}
                          disabled={pending}
                          onClick={() => accept([x])}
                        >
                          <Check size={15} aria-hidden /> They agreed
                        </button>
                      ) : null}
                      <button
                        type="button"
                        className={`${s.button} ${s.ghost} ${s.small}`}
                        disabled={pending}
                        onClick={() => setOpened({ row: x })}
                      >
                        {draft || x.substituteId ? (isToArrange(x.status) && !draft ? "Choose teacher" : "Change") : "Choose teacher"}
                      </button>
                      <SkyMore
                        label={`More for ${x.title}, ${x.dateText}`}
                        items={[
                          ...(waitingToo.length > 1
                            ? [
                                {
                                  key: "all",
                                  label: `${x.substituteName} agreed to all ${waitingToo.length}`,
                                  onPress: () => accept(waitingToo),
                                },
                              ]
                            : []),
                          {
                            key: "none",
                            label: "No substitute",
                            title: "No substitute",
                            content: <SettleForm row={x} same={same} teacher={teacher} returnTo={returnTo} action={settleAction} />,
                          },
                        ]}
                      />
                    </>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      </section>

      {canEdit && (open.length > 0 || chosen.size > 0) ? (
        <div className={c.coverBar}>
          <div>
            <span>
              <strong>{chosen.size}</strong> chosen
              {missing > 0 ? `, ${missing} still without anybody` : ""}
            </span>
            {chosen.size > 0 ? (
              <label className={s.check}>
                <input type="checkbox" checked={agreed} onChange={(e) => setAgreed(e.target.checked)} />
                They already agreed
              </label>
            ) : null}
          </div>
          <div>
            {chosen.size > 0 ? (
              <button type="button" className={`${s.button} ${s.ghost}`} disabled={pending} onClick={() => setChosen(new Map())}>
                <Undo2 size={15} aria-hidden /> Undo all
              </button>
            ) : null}
            <button
              type="button"
              className={`${s.button} ${s.primary}`}
              disabled={chosen.size === 0 || pending}
              aria-busy={pending}
              onClick={send}
            >
              {pending ? <span className={s.spinner} aria-hidden /> : null}
              {pending ? "Saving…" : agreed ? "Save" : new Set(chosen.values()).size > 1 ? "Ask them" : "Ask"}
            </button>
          </div>
          {state?.error && !pending ? (
            <div className={`${s.banner} ${s.bannerError}`} role="alert">
              {state.error}
            </div>
          ) : null}
        </div>
      ) : null}

      {opened ? (
        <SubstitutePanel
          rows={rows}
          row={opened.row}
          people={people}
          chosen={chosen}
          onPick={pick}
          onClose={() => setOpened(null)}
        />
      ) : null}
    </>
  );
}

/** Who takes a class, or what became of it. */
function Outcome({ row: x, draft, teacher }: { row: AbsenceClass; draft: string | null; teacher: string | null }) {
  const pill = (tone: string, label: string) => <span className={`${s.pill} ${tone}`}>{label}</span>;
  if (draft) {
    return (
      <>
        <strong>{draft}</strong>
        <small>Not saved yet</small>
      </>
    );
  }
  if (x.status === "not_held") return pill(s.pillGrey, "Not held");
  if (x.status === "not_needed") return <strong>{teacher ? `${teacher} takes it` : "Not needed"}</strong>;
  if (x.status === "accepted") {
    return (
      <>
        <strong>{x.substituteName}</strong>
        <small className={c.agreed}>Agreed</small>
      </>
    );
  }
  if (x.status === "assigned") {
    return (
      <>
        <strong>{x.substituteName}</strong>
        <small className={c.missing}>{x.over ? "Never answered" : "Asked, no answer yet"}</small>
      </>
    );
  }
  if (x.over) return pill(s.pillAmber, "No substitute");
  return (
    <>
      {x.free.length === 0 ? pill(s.pillRed, "Nobody is free") : pill(s.pillAmber, "To arrange")}
      {x.status === "declined" ? <small className={c.saidNo}>{x.substituteName} said no</small> : null}
    </>
  );
}

const GROUP_TEXT: Partial<Record<FreeTeacher["group"], string>> = {
  subject: "Teaches this subject",
  hospital: "On hospital duty that day",
  away: "Away for part of the day",
};
const GROUP_RANK = { subject: 0, free: 1, hospital: 2, away: 3 } as const;

/** Every teacher at the side: for which classes, then who. Those who can't come last, with the reason. */
function SubstitutePanel({
  rows,
  row,
  people,
  chosen,
  onPick,
  onClose,
}: {
  rows: AbsenceClass[];
  row: AbsenceClass | null;
  people: SubstitutePerson[];
  chosen: ReadonlyMap<number, number>;
  onPick: (staffId: number, wanted: AbsenceClass[]) => void;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const [q, setQ] = useState("");
  const [scope, setScope] = useState<"one" | "weekly" | "all">(row ? "one" : "all");
  useEffect(() => {
    if (ref.current && !ref.current.open) ref.current.showModal();
  }, []);
  const same = row ? alike(rows, row) : null;
  const all = same?.all ?? rows.filter((x) => !x.over && isToArrange(x.status));
  const scopes = row
    ? [
        { key: "one" as const, label: "Only this class", rows: [row] },
        ...(same && same.weekly.length > 1
          ? [{ key: "weekly" as const, label: `${row.weekly} (${same.weekly.length})`, rows: same.weekly }]
          : []),
        ...(all.length > Math.max(1, same?.weekly.length ?? 0)
          ? [{ key: "all" as const, label: `All ${all.length}`, rows: all }]
          : []),
      ]
    : [{ key: "all" as const, label: `All ${all.length}`, rows: all }];
  const wanted = scopes.find((x) => x.key === scope)?.rows ?? scopes[0].rows;

  const list = people
    .filter((p) => matches(`${p.name} ${p.post ?? ""}`, q))
    .map((p) => {
      const can = canTake(p.staffId, wanted, rows, chosen);
      const own = wanted.flatMap((x) => x.free.find((t) => t.staffId === p.staffId) ?? []);
      return {
        ...p,
        can: can.length,
        // For several classes: what holds for the least suitable one.
        group: own.map((t) => t.group).sort((x, y) => GROUP_RANK[y] - GROUP_RANK[x])[0] ?? ("free" as const),
        saidNo: own.some((t) => t.saidNo),
        load: own[0]?.load ?? 0,
        why: wanted.map((x) => x.busy[p.staffId]).find(Boolean),
      };
    })
    .sort(
      (x, y) =>
        Number(y.can > 0) - Number(x.can > 0) ||
        Number(x.saidNo) - Number(y.saidNo) ||
        GROUP_RANK[x.group] - GROUP_RANK[y.group] ||
        y.can - x.can ||
        x.covers - y.covers ||
        x.load - y.load ||
        x.name.localeCompare(y.name),
    );
  const free = list.filter((p) => p.can > 0);
  const others = list.filter((p) => p.can === 0);
  const capital = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);
  const current = wanted.length === 1 && !isToArrange(wanted[0].status) ? wanted[0].substituteId : null;

  return (
    <dialog
      ref={ref}
      className={c.panel}
      aria-labelledby="panel-title"
      onClose={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) ref.current?.close();
      }}
    >
      <div className={c.panelBody}>
        <header>
          <div>
            <h3 id="panel-title">{row ? row.title : "One teacher for all"}</h3>
            <p>
              {row
                ? `${row.dateText}, ${formatTimeShort(row.startTime)}–${formatTimeShort(row.endTime)}`
                : `${plural(all.length, "class")} to arrange`}
            </p>
          </div>
          <button type="button" className={c.remove} onClick={() => ref.current?.close()} aria-label="Close">
            <X size={18} aria-hidden />
          </button>
        </header>
        {scopes.length > 1 ? (
          <div className={`${s.chips} ${c.panelScope}`} role="group" aria-label="For which classes">
            {scopes.map((x) => (
              <button
                key={x.key}
                type="button"
                className={`${s.chip} ${x.key === scope ? s.chipActive : ""}`}
                aria-pressed={x.key === scope}
                onClick={() => setScope(x.key)}
              >
                {x.label}
              </button>
            ))}
          </div>
        ) : null}
        <div className={c.panelSearch}>
          <Search size={16} aria-hidden />
          <input
            type="search"
            className={s.input}
            placeholder={`Search ${people.length} teachers`}
            aria-label="Search teachers"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <ul>
          {free.map((p) => (
            <li key={p.staffId} className={`${c.panelPick} ${p.staffId === current ? c.panelOn : ""}`}>
              <div>
                <Avatar name={p.name} seed={p.staffId} />
                <span>
                  <strong>{p.name}</strong>
                  <small>
                    {[
                      GROUP_TEXT[p.group],
                      wanted.length > 1
                        ? p.can < wanted.length
                          ? `Free for ${p.can} of ${wanted.length}`
                          : `Free for all ${wanted.length}`
                        : p.load === 0
                          ? "No classes that day"
                          : `${plural(p.load, "class")} that day`,
                      p.covers === 0 ? "None taken this year" : `${p.covers} taken this year`,
                    ]
                      .filter(Boolean)
                      .join(" · ")}
                  </small>
                  {p.saidNo ? <small className={c.saidNo}>Said no</small> : null}
                </span>
              </div>
              <button
                type="button"
                className={`${s.button} ${s.ghost} ${s.small}`}
                onClick={() => onPick(p.staffId, wanted)}
                aria-label={`Choose ${p.name}`}
              >
                {p.staffId === current ? "Takes it now" : "Choose"}
              </button>
            </li>
          ))}
          {free.length === 0 ? (
            <li className={c.panelNone}>{others.length === 0 ? "No teacher found" : "Nobody is free"}</li>
          ) : null}
          {others.length > 0 ? <li className={c.panelLabel}>Not free ({others.length})</li> : null}
          {others.map((p) => (
            <li key={p.staffId} className={`${c.panelPick} ${c.panelOff}`}>
              <div>
                <Avatar name={p.name} seed={p.staffId} />
                <span>
                  <strong>{p.name}</strong>
                  <small>{p.why ? capital(p.why.replace(/^(is|has) /, "")) : "Chosen for another class then, or away"}</small>
                </span>
              </div>
            </li>
          ))}
        </ul>
      </div>
    </dialog>
  );
}

/** Closes classes without a substitute: one, the same weekly class, or all alike. */
function SettleForm({
  row,
  same,
  teacher,
  returnTo,
  action,
}: {
  row: AbsenceClass;
  same: { weekly: AbsenceClass[]; all: AbsenceClass[] };
  teacher: string | null;
  returnTo: string;
  action: FormAction;
}) {
  const [scope, setScope] = useState("one");
  const list = scope === "all" ? same.all : scope === "weekly" ? same.weekly : [row];
  const many = list.length > 1;
  return (
    <KeepForm action={action} submitLabel="Save" pendingLabel="Saving…" className={r.dialogForm}>
      <input type="hidden" name="returnTo" value={returnTo} />
      {list.map((x) => (
        <input key={x.subId} type="hidden" name="subId" value={x.subId} />
      ))}
      {same.all.length > 1 ? (
        <label className={c.settleScope}>
          <span className={s.label}>For</span>
          <select className={s.select} value={scope} onChange={(e) => setScope(e.target.value)}>
            <option value="one">
              Only {row.dateText}, {formatTimeShort(row.startTime)}
            </option>
            {same.weekly.length > 1 ? (
              <option value="weekly">
                {row.weekly} ({same.weekly.length})
              </option>
            ) : null}
            {same.all.length > same.weekly.length ? (
              <option value="all">
                All {same.all.length} {isToArrange(row.status) ? "still to arrange" : "like this one"}
              </option>
            ) : null}
          </select>
        </label>
      ) : null}
      <div className={c.coverHow}>
        <label className={s.check}>
          <input type="radio" name="how" value="not_needed" required />
          {teacher ? `${teacher} takes ${many ? "them" : "the class"} after all` : `${many ? "They don't" : "It doesn't"} need one`}
        </label>
        <label className={s.check}>
          <input type="radio" name="how" value="not_held" />
          {many ? "The classes are" : "The class is"} not held (students are told)
        </label>
      </div>
    </KeepForm>
  );
}

// ---- A teacher away without leave --------------------------------------------------

type WeeklyClass = {
  slotId: number;
  staffId: number | null;
  staffName: string | null;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
  title: string;
  where: string;
  from: string | null;
  to: string | null;
};

/** A teacher who is away without leave in the system: who, from when to when, and which classes. */
export function AwayForm({ classes, today, action }: { classes: WeeklyClass[]; today: string; action: FormAction }) {
  const [who, setWho] = useState<string | null>(null);
  const [q, setQ] = useState("");
  const [from, setFrom] = useState(today);
  const [to, setTo] = useState(today);
  const teachers = useMemo(
    () =>
      [...new Map(classes.map((x) => [String(x.staffId ?? 0), x.staffName ?? "Classes without a teacher"]))].sort(
        (x, y) => Number(x[0] === "0") - Number(y[0] === "0") || x[1].localeCompare(y[1]),
      ),
    [classes],
  );
  /** Weekdays between the two dates, with how often each comes. */
  const days = useMemo(() => {
    const out: string[] = [];
    if (from && to) for (let d = from; d <= to && out.length < 190; d = addDaysIso(d, 1)) out.push(d);
    return out;
  }, [from, to]);
  const mine = classes
    .filter((x) => String(x.staffId ?? 0) === who)
    .map((x) => ({
      ...x,
      times: days.filter((d) => getIsoDayOfWeek(d) === x.dayOfWeek && (!x.from || x.from <= d) && (!x.to || x.to >= d)).length,
    }))
    .filter((x) => x.times > 0)
    .sort((x, y) => x.dayOfWeek - y.dayOfWeek || x.startTime.localeCompare(y.startTime));
  const name = teachers.find(([id]) => id === who)?.[1];
  const shown = teachers.filter(([, n]) => matches(n, q));

  if (who === null) {
    return (
      <div className={r.dialogForm}>
        <div className={c.findTeacher}>
          <Search size={16} aria-hidden />
          <input
            type="search"
            className={s.input}
            placeholder={`Search ${teachers.length} teachers with classes`}
            aria-label="Who is away?"
            value={q}
            onChange={(e) => setQ(e.target.value)}
          />
        </div>
        <ul className={`${c.teacherList} ${c.teacherPick}`}>
          {shown.map(([id, n]) => (
            <li key={id}>
              <button type="button" onClick={() => setWho(id)}>
                <Avatar name={n} seed={Number(id)} />
                <strong>{n}</strong>
              </button>
            </li>
          ))}
          {shown.length === 0 ? <li className={c.quiet}>No teacher found</li> : null}
        </ul>
      </div>
    );
  }
  return (
    <KeepForm action={action} submitLabel="Find substitutes" pendingLabel="Saving…" className={r.dialogForm}>
      <input type="hidden" name="who" value={who} />
      <div className={c.whoAway}>
        <Avatar name={name ?? ""} seed={Number(who)} />
        <strong>{name}</strong>
        <button type="button" className={`${s.button} ${s.ghost} ${s.small}`} onClick={() => setWho(null)}>
          Change
        </button>
      </div>
      <div className={a.grid2}>
        <label>
          <span className={s.label}>From *</span>
          <input
            type="date"
            name="from"
            required
            min={today}
            value={from}
            onChange={(e) => {
              setFrom(e.target.value);
              if (!to || to < e.target.value) setTo(e.target.value);
            }}
            className={s.input}
          />
        </label>
        <label>
          <span className={s.label}>To *</span>
          <input
            type="date"
            name="to"
            required
            min={from || today}
            value={to}
            onChange={(e) => setTo(e.target.value)}
            className={s.input}
          />
        </label>
        {mine.length > 0 ? (
          <div key={`${from}${to}`} className={`${a.span2} ${c.coverHow}`}>
            <span className={s.label}>Classes</span>
            {mine.map((x) => (
              <label key={x.slotId} className={s.check}>
                <input type="checkbox" name="slotId" value={x.slotId} defaultChecked />
                <span>
                  {weekdayLabel(x.dayOfWeek)} {formatTimeShort(x.startTime)}–{formatTimeShort(x.endTime)}, {x.title}, {x.where}
                  {x.times > 1 ? ` (${x.times} times)` : ""}
                </span>
              </label>
            ))}
          </div>
        ) : (
          <p className={a.span2}>No classes on these dates.</p>
        )}
        <label className={a.span2}>
          <span className={s.label}>Why</span>
          <input name="reason" maxLength={100} placeholder="Training, meeting…" className={s.input} />
        </label>
      </div>
    </KeepForm>
  );
}

// ---- Answers -----------------------------------------------------------------------

/** "I can't", with an optional word for the office. */
export function DeclineButton({
  subIds,
  returnTo,
  action,
  label,
}: {
  subIds: number[];
  returnTo: string;
  action: FormAction;
  label: string;
}) {
  return (
    <SkyDialogButton
      label={label}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={subIds.length === 1 ? "You can't take this class?" : `You can't take these ${subIds.length} classes?`}
    >
      <KeepForm action={action} submitLabel="Send" pendingLabel="Sending…" danger className={r.dialogForm}>
        <input type="hidden" name="returnTo" value={returnTo} />
        {subIds.map((id) => (
          <input key={id} type="hidden" name="subId" value={id} />
        ))}
        <label>
          <span className={s.label}>Why</span>
          <input name="note" maxLength={200} className={s.input} />
        </label>
      </KeepForm>
    </SkyDialogButton>
  );
}

export function AcceptButton({
  subIds,
  returnTo,
  action,
  label,
}: {
  subIds: number[];
  returnTo: string;
  action: PlainAction;
  label: string;
}) {
  return (
    <form action={action}>
      <input type="hidden" name="returnTo" value={returnTo} />
      {subIds.map((id) => (
        <input key={id} type="hidden" name="subId" value={id} />
      ))}
      <button className={`${s.button} ${s.primary} ${s.small}`}>
        <Check size={15} aria-hidden /> {label}
      </button>
    </form>
  );
}

/** The day of the printed list; the page follows as soon as it changes. */
export function DayField({
  action,
  value,
  max,
  keep = {},
}: {
  action: string;
  value: string;
  max?: string;
  /** Other parts of the address that stay as they are. */
  keep?: Record<string, string>;
}) {
  return (
    <form action={action} className={c.dayField}>
      {Object.entries(keep).map(([name, x]) => (
        <input key={name} type="hidden" name={name} value={x} />
      ))}
      <input
        type="date"
        name="date"
        defaultValue={value}
        max={max}
        required
        aria-label="Day"
        className={s.input}
        onChange={(e) => {
          if (e.currentTarget.value) e.currentTarget.form?.requestSubmit();
        }}
      />
    </form>
  );
}
