"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { useActionState, useMemo, useState } from "react";
import { useFormStatus } from "react-dom";

import {
  saveRequiredDocuments,
  saveSetting,
  saveSettings,
} from "@/app/(app)/core/actions";
import m from "@/components/core/masters.module.css";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { patternSample } from "@/lib/pattern-sample";
import {
  SETTING_GROUPS,
  LISTED_SETTINGS,
  requiredDocChoices,
  type DocChoice,
  type SettingDef,
  type SettingGroup,
} from "@/lib/settings-registry";

import st from "./settings.module.css";

type Who = "student" | "staff";
const WHO: readonly Who[] = ["student", "staff"];
const LOAN_FIELDS = [
  { id: "maxBooks", label: "Books" },
  { id: "loanDays", label: "Days" },
  { id: "maxRenewals", label: "Renewals" },
] as const;
const LOAN_DEFAULTS: Record<
  Who,
  Record<(typeof LOAN_FIELDS)[number]["id"], number | "">
> = {
  student: { maxBooks: 3, loanDays: "", maxRenewals: 1 },
  staff: { maxBooks: 5, loanDays: "", maxRenewals: 2 },
};

/** The form fields of one edited setting, as strings, keyed by the field name parseSettingInput reads. */
type Draft = Record<string, string>;

/** Settings edited in the page's draft (the save bar); switches save on their own. */
function isDrafted(def: SettingDef): boolean {
  return (
    def.kind !== "boolean" &&
    def.kind !== "external" &&
    def.kind !== "required_docs"
  );
}

function draftOf(def: SettingDef, value: unknown): Draft {
  switch (def.kind) {
    case "loan_rules": {
      const v =
        value && typeof value === "object"
          ? (value as Record<string, Record<string, unknown>>)
          : {};
      const out: Draft = {};
      for (const w of WHO) {
        for (const f of LOAN_FIELDS)
          out[`${w}.${f.id}`] = String(v[w]?.[f.id] ?? LOAN_DEFAULTS[w][f.id]);
      }
      return out;
    }
    case "member_types": {
      const picked = Array.isArray(value) ? value : [];
      return Object.fromEntries(
        WHO.map((w) => [`type.${w}`, picked.includes(w) ? "on" : ""]),
      );
    }
    default:
      return {
        value: value === undefined || value === null ? "" : String(value),
      };
  }
}

function readOnlyText(def: SettingDef, value: unknown): string {
  if (value === undefined || value === null || value === "") return "Not set";
  switch (def.kind) {
    case "boolean":
      return value === true ? "On" : "Off";
    case "number":
      return `${value}${def.unit ? ` ${def.unit}` : ""}`;
    case "select":
      return def.options.find((o) => o.value === value)?.label ?? String(value);
    case "member_types":
      return Array.isArray(value) && value.length
        ? value.map((w) => (w === "student" ? "Students" : "Staff")).join(", ")
        : "Nobody";
    case "loan_rules": {
      const d = draftOf(def, value);
      return WHO.map(
        (w) =>
          `${w === "student" ? "Students" : "Staff"}: ${d[`${w}.maxBooks`]} books, ${d[`${w}.loanDays`] ? `${d[`${w}.loanDays`]} days` : "no due date"}`,
      ).join(" · ");
    }
    default:
      return String(value);
  }
}

export function SettingsWorkspace({
  initialGroup,
  values,
  feeHeads,
  ayLabel,
  year,
  canEdit,
  docTypes,
  programmes,
  requiredDocs,
  others,
}: {
  initialGroup: SettingGroup;
  values: Record<string, unknown>;
  feeHeads: string[];
  ayLabel: string;
  year: number;
  canEdit: boolean;
  docTypes: Array<{ code: string; label: string }>;
  programmes: Array<{ programmeId: number; name: string }>;
  requiredDocs: unknown;
  others: Array<{ key: string; value: unknown }>;
}) {
  const [group, setGroup] = useState<SettingGroup>(initialGroup);
  // A rejected save comes back here instead of redirecting, so the edits stay on screen.
  const [saveState, saveAction] = useActionState(saveSettings, null);
  const [query, setQuery] = useState("");

  const initial = useMemo(() => {
    const out: Record<string, Draft> = {};
    for (const def of LISTED_SETTINGS)
      if (isDrafted(def)) out[def.key] = draftOf(def, values[def.key]);
    return out;
  }, [values]);
  const initialJson = JSON.stringify(initial);

  // Keep unsaved edits across a switch flip; start again when a save changes the stored values.
  const [draft, setDraft] = useState(initial);
  const [seen, setSeen] = useState(initialJson);
  if (seen !== initialJson) {
    setSeen(initialJson);
    setDraft(initial);
  }

  const dirtyKeys = Object.keys(draft).filter(
    (k) => JSON.stringify(draft[k]) !== JSON.stringify(initial[k]),
  );
  const dirtyGroups = new Set(
    dirtyKeys.map((k) => LISTED_SETTINGS.find((d) => d.key === k)?.group),
  );

  const set = (key: string, field: string, v: string) =>
    setDraft((d) => ({ ...d, [key]: { ...d[key], [field]: v } }));

  const groups = SETTING_GROUPS.map((g) => ({
    ...g,
    count: LISTED_SETTINGS.filter((d) => d.group === g.id).length,
  })).filter((g) => g.count > 0);
  const q = query.trim().toLowerCase();
  const shownGroups = q
    ? groups.filter(
        (g) =>
          g.title.toLowerCase().includes(q) ||
          LISTED_SETTINGS.some(
            (d) =>
              d.group === g.id &&
              `${d.label} ${d.help}`.toLowerCase().includes(q),
          ),
      )
    : groups;
  const current = groups.find((g) => g.id === group) ?? groups[0];
  const defs = LISTED_SETTINGS.filter((d) => d.group === current.id);

  function pick(id: SettingGroup) {
    setGroup(id);
    window.history.replaceState(null, "", `/core/settings?group=${id}`);
  }

  function control(def: SettingDef) {
    const value = values[def.key];
    if (def.kind === "external") {
      return (
        <Link href={def.href} className={st.link}>
          {def.linkLabel} →
        </Link>
      );
    }
    if (def.kind === "boolean") {
      return canEdit ? (
        <SwitchForm
          settingKey={def.key}
          on={value === true}
          label={def.label}
        />
      ) : (
        <span className={st.value}>{readOnlyText(def, value)}</span>
      );
    }
    if (!canEdit)
      return <span className={st.value}>{readOnlyText(def, value)}</span>;

    const d = draft[def.key] ?? {};
    const v = d.value ?? "";
    const onValue = (
      e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>,
    ) => set(def.key, "value", e.target.value);

    switch (def.kind) {
      case "number":
        return (
          <>
            <input
              type="number"
              value={v}
              min={def.min}
              max={def.max}
              step={def.integer ? 1 : "any"}
              onChange={onValue}
              aria-label={def.label}
              className={`${s.input} ${st.num}`}
            />
            {def.unit ? <span className={st.unit}>{def.unit}</span> : null}
          </>
        );
      case "select":
        return (
          <select
            value={v}
            onChange={onValue}
            aria-label={def.label}
            className={s.select}
          >
            {def.options.map((o) => (
              <option key={o.value} value={o.value}>
                {o.label}
              </option>
            ))}
          </select>
        );
      case "fee_head": {
        const missing = v !== "" && !feeHeads.includes(v);
        return (
          <>
            <select
              value={missing ? "" : v}
              onChange={onValue}
              aria-label={def.label}
              className={s.select}
            >
              <option value="">Choose a fee head</option>
              {feeHeads.map((h) => (
                <option key={h} value={h}>
                  {h}
                </option>
              ))}
            </select>
            {missing ? (
              <span className={st.warn}>
                “{v}” isn&apos;t an active fee head.
              </span>
            ) : null}
          </>
        );
      }
      case "time":
        return (
          <input
            type="time"
            value={v}
            onChange={onValue}
            aria-label={def.label}
            className={s.input}
          />
        );
      case "url":
        return (
          <>
            <input
              type="url"
              value={v}
              onChange={onValue}
              aria-label={def.label}
              className={`${s.input} ${st.wide}`}
            />
            {/localhost|127\.0\.0\.1/.test(v) ? (
              <span className={st.warn}>
                Still a test address: email links won&apos;t open for anyone
                else.
              </span>
            ) : null}
          </>
        );
      case "pattern":
        return (
          <>
            <input
              value={v}
              onChange={onValue}
              aria-label={def.label}
              spellCheck={false}
              className={`${s.input} ${st.wide}`}
            />
            <span className={st.sample}>
              Looks like <b>{patternSample(def.sample, v, ayLabel, year)}</b>
            </span>
          </>
        );
      case "loan_rules":
        return (
          <div className={st.loanGrid}>
            <span />
            {LOAN_FIELDS.map((f) => (
              <small key={f.id}>{f.label}</small>
            ))}
            {WHO.map((w) => (
              <LoanRow
                key={w}
                who={w}
                d={d}
                onChange={(field, val) => set(def.key, field, val)}
              />
            ))}
          </div>
        );
      case "member_types":
        return (
          <div className={st.checks}>
            {WHO.map((w) => (
              <label key={w}>
                <input
                  type="checkbox"
                  checked={d[`type.${w}`] === "on"}
                  onChange={(e) =>
                    set(def.key, `type.${w}`, e.target.checked ? "on" : "")
                  }
                />
                {w === "student" ? "Students" : "Staff"}
              </label>
            ))}
          </div>
        );
      default:
        return null;
    }
  }

  return (
    <>
      <div className={m.phonePick}>
        <label className={s.label} htmlFor="settings-group">
          Group
        </label>
        <select
          id="settings-group"
          value={current.id}
          onChange={(e) => pick(e.target.value as SettingGroup)}
          className={s.select}
        >
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.title}
              {dirtyGroups.has(g.id) ? " •" : ""}
            </option>
          ))}
        </select>
      </div>

      {saveState?.error && dirtyKeys.length > 0 ? (
        <div
          className={`${s.banner} ${s.bannerError}`}
          role="alert"
          style={{ marginBottom: 16 }}
        >
          Not saved: {saveState.error}
        </div>
      ) : null}

      <div className={m.layout}>
        <nav className={`${s.card} ${m.picker}`} aria-label="Setting groups">
          <div className={m.search}>
            <Search size={15} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a setting"
              aria-label="Find a setting"
              className={s.input}
            />
          </div>
          <div style={{ padding: "6px 0" }}>
            {shownGroups.length === 0 ? (
              <p className={m.noMatch}>No setting matches “{query}”.</p>
            ) : (
              shownGroups.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => pick(g.id)}
                  className={`${m.item} ${g.id === current.id ? m.itemOn : ""}`}
                  aria-current={g.id === current.id ? "true" : undefined}
                >
                  <span>{g.title}</span>
                  {dirtyGroups.has(g.id) ? (
                    <i className={st.changed} aria-label="Unsaved changes" />
                  ) : null}
                  <small>{g.count}</small>
                </button>
              ))
            )}
          </div>
        </nav>

        <section className={s.card}>
          <div className={st.head}>
            <h2>{current.title}</h2>
            {current.id === "numbering" ? (
              <p className={st.glossary}>
                <code>{"{YEAR}"}</code> 2026 · <code>{"{YY}"}</code> 26 ·{" "}
                <code>{"{AY}"}</code> {ayLabel} · <code>{"{PROG}"}</code> BSC ·{" "}
                <code>{"{SEC}"}</code> section · <code>{"{BATCH}"}</code> batch
                year · <code>{"{SEQ4}"}</code> the running number with 4 digits
                (<code>{"{SEQ3}"}</code> for 3, and so on). Not every format
                accepts every code; saving tells you if one doesn&apos;t fit.
              </p>
            ) : null}
          </div>

          <ul className={`${st.list} ${s.rise}`} key={current.id}>
            {defs.map((def) =>
              def.kind === "required_docs" ? null : (
                <li key={def.key} className={st.row}>
                  <div className={st.text}>
                    <strong>
                      {def.label}
                      {dirtyKeys.includes(def.key) ? (
                        <i className={st.changed} aria-label="Changed" />
                      ) : null}
                    </strong>
                    <p>{def.help}</p>
                  </div>
                  <div className={st.control}>{control(def)}</div>
                </li>
              ),
            )}
          </ul>

          {defs.some((d) => d.kind === "required_docs") ? (
            <RequiredDocs
              docTypes={docTypes}
              programmes={programmes}
              config={requiredDocs}
              canEdit={canEdit}
              help={defs.find((d) => d.kind === "required_docs")!.help}
            />
          ) : null}

          {current.id === "system" && others.length > 0 ? (
            <details className={st.others}>
              <summary>
                Other stored settings ({others.length}, read-only)
              </summary>
              <ul>
                {others.map((o) => (
                  <li key={o.key}>
                    {o.key} = {JSON.stringify(o.value)}
                  </li>
                ))}
              </ul>
            </details>
          ) : null}
        </section>
      </div>

      {/* room under the last row so the save bar never covers it */}
      {canEdit && dirtyKeys.length > 0 ? <div aria-hidden style={{ height: 76 }} /> : null}
      {canEdit && dirtyKeys.length > 0 ? (
        <form
          action={saveAction}
          className={st.saveBar}
          role="region"
          aria-label="Unsaved changes"
        >
          <input type="hidden" name="group" value={current.id} />
          {dirtyKeys.map((k) => (
            <span key={k} hidden>
              <input type="hidden" name="key" value={k} />
              {Object.entries(draft[k]).map(([field, val]) => (
                <input
                  key={field}
                  type="hidden"
                  name={`${k}::${field}`}
                  value={val}
                />
              ))}
            </span>
          ))}
          <span className={st.saveText}>
            {dirtyKeys.length === 1
              ? "1 change"
              : `${dirtyKeys.length} changes`}
          </span>
          <button
            type="button"
            className={`${s.button} ${s.ghost}`}
            onClick={() => setDraft(initial)}
          >
            Discard
          </button>
          <SkySubmit
            className={`${s.button} ${s.primary}`}
            pendingLabel="Saving…"
          >
            Save
          </SkySubmit>
        </form>
      ) : null}
    </>
  );
}

function LoanRow({
  who,
  d,
  onChange,
}: {
  who: Who;
  d: Draft;
  onChange: (field: string, v: string) => void;
}) {
  const limits = {
    maxBooks: [1, 50],
    loanDays: [1, 365],
    maxRenewals: [0, 20],
  } as const;
  return (
    <>
      <span>{who === "student" ? "Students" : "Staff"}</span>
      {LOAN_FIELDS.map((f) => (
        <input
          key={f.id}
          type="number"
          min={limits[f.id][0]}
          max={limits[f.id][1]}
          step={1}
          value={d[`${who}.${f.id}`] ?? ""}
          onChange={(e) => onChange(`${who}.${f.id}`, e.target.value)}
          aria-label={`${who === "student" ? "Students" : "Staff"}: ${f.label}`}
          className={s.input}
        />
      ))}
    </>
  );
}

/** An on/off setting: saves the moment it is flipped. */
function SwitchForm({
  settingKey,
  on,
  label,
}: {
  settingKey: string;
  on: boolean;
  label: string;
}) {
  return (
    <form
      action={saveSetting}
      style={{ display: "flex", alignItems: "center", gap: 10 }}
    >
      <input type="hidden" name="key" value={settingKey} />
      <input type="hidden" name="value" value={on ? "false" : "true"} />
      <span className={st.switchLabel}>{on ? "On" : "Off"}</span>
      <SwitchButton on={on} label={label} />
    </form>
  );
}

function SwitchButton({ on, label }: { on: boolean; label: string }) {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      role="switch"
      aria-checked={pending ? !on : on}
      aria-label={label}
      disabled={pending}
      className={st.switch}
    />
  );
}

const DOC_OPTIONS: ReadonlyArray<{ value: DocChoice; label: string }> = [
  { value: "none", label: "Not needed" },
  { value: "required", label: "Required" },
  { value: "any", label: "Any one of" },
];

function RequiredDocs({
  docTypes,
  programmes,
  config,
  canEdit,
  help,
}: {
  docTypes: Array<{ code: string; label: string }>;
  programmes: Array<{ programmeId: number; name: string }>;
  config: unknown;
  canEdit: boolean;
  help: string;
}) {
  const defaults = requiredDocChoices(config, "default") ?? {};
  return (
    <div className={st.docs}>
      <p className={st.glossary}>{help}</p>
      <form action={saveRequiredDocuments} className={st.docBlock}>
        <input type="hidden" name="scope" value="default" />
        <div className={st.docBlockHead}>
          <strong>All programmes</strong>
        </div>
        <DocTable docTypes={docTypes} choices={defaults} canEdit={canEdit} />
        {canEdit ? (
          <div className={st.docActions}>
            <span />
            <SkySubmit
              className={`${s.button} ${s.primary}`}
              pendingLabel="Saving…"
            >
              Save
            </SkySubmit>
          </div>
        ) : null}
      </form>

      {programmes.map((p) => {
        const own = requiredDocChoices(config, String(p.programmeId));
        return (
          <details
            key={p.programmeId}
            className={`${st.docBlock} ${st.custom}`}
          >
            <summary className={st.docBlockHead}>
              <span>
                <strong>{p.name}</strong>{" "}
                <small>
                  · {own ? "Its own list" : "Same as all programmes"}
                </small>
              </span>
              <span className={`${s.button} ${s.ghost} ${s.small}`}>
                {canEdit ? "Customise" : "View"}
              </span>
            </summary>
            <form action={saveRequiredDocuments}>
              <input type="hidden" name="scope" value={p.programmeId} />
              <DocTable
                docTypes={docTypes}
                choices={own ?? defaults}
                canEdit={canEdit}
              />
              {canEdit ? (
                <div className={st.docActions}>
                  <label className={st.useDefault}>
                    <input
                      type="checkbox"
                      name="useDefault"
                      defaultChecked={!own}
                    />
                    Use the list for all programmes
                  </label>
                  <SkySubmit
                    className={`${s.button} ${s.primary}`}
                    pendingLabel="Saving…"
                  >
                    Save
                  </SkySubmit>
                </div>
              ) : null}
            </form>
          </details>
        );
      })}
    </div>
  );
}

/** Radios are grouped per form, so each scope's table keeps its own choices. */
function DocTable({
  docTypes,
  choices,
  canEdit,
}: {
  docTypes: Array<{ code: string; label: string }>;
  choices: Record<string, DocChoice>;
  canEdit: boolean;
}) {
  return (
    <div className={st.docTable}>
      {docTypes.map((d) => {
        const chosen = choices[d.code] ?? "none";
        return (
          <div key={d.code} className={st.docRow}>
            <span>{d.label}</span>
            {canEdit ? (
              <span
                className={st.segment}
                role="radiogroup"
                aria-label={d.label}
              >
                {DOC_OPTIONS.map((o) => (
                  <label key={o.value}>
                    <input
                      type="radio"
                      name={`doc.${d.code}`}
                      value={o.value}
                      defaultChecked={chosen === o.value}
                    />
                    <span>{o.label}</span>
                  </label>
                ))}
              </span>
            ) : (
              <span className={st.value}>
                {DOC_OPTIONS.find((o) => o.value === chosen)?.label}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}
