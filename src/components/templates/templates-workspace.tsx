"use client";

import { Pencil, Search } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useFormStatus } from "react-dom";

import {
  resetMessageTemplate,
  saveMessageTemplate,
  toggleMessageTemplate,
} from "@/app/(app)/core/actions";
import { TemplateEditor } from "@/components/core/template-editor";
import m from "@/components/core/masters.module.css";
import st from "@/components/settings/settings.module.css";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import {
  TEMPLATE_GROUPS,
  TEMPLATES,
  type TemplateGroup,
} from "@/lib/template-registry";

import t from "./templates.module.css";

/** What the page knows about one template besides its definition. */
export type TemplateState = {
  code: string;
  row: {
    templateId: number;
    subject: string;
    body: string;
    isActive: boolean;
  } | null;
  defaultSubject: string | null;
  defaultBody: string | null;
  usedBy: string[];
  /** The Settings switch that must be on for this email to go out, when it is off. */
  gateOff: { label: string; group: string } | null;
};

export function TemplatesWorkspace({
  initialGroup,
  states,
  canEdit,
  institutionName,
  unused,
}: {
  initialGroup: TemplateGroup;
  states: Record<string, TemplateState>;
  canEdit: boolean;
  institutionName: string;
  unused: Array<{ code: string; subject: string | null }>;
}) {
  const [group, setGroup] = useState<TemplateGroup>(initialGroup);
  const [query, setQuery] = useState("");

  const groups = TEMPLATE_GROUPS.map((g) => ({
    ...g,
    defs: TEMPLATES.filter((d) => d.group === g.id),
  })).filter((g) => g.defs.length > 0);
  const q = query.trim().toLowerCase();
  const shown = q
    ? groups.filter(
        (g) =>
          g.title.toLowerCase().includes(q) ||
          g.defs.some((d) =>
            `${d.label} ${d.when} ${d.to}`.toLowerCase().includes(q),
          ),
      )
    : groups;
  const current = groups.find((g) => g.id === group) ?? groups[0];

  // When every template in the group waits on the same Settings switch, say it once at the top.
  const gates = current.defs.map((d) => states[d.code]?.gateOff ?? null);
  const sharedGate = gates.every((g) => g && g.label === gates[0]?.label)
    ? gates[0]
    : null;

  function pick(id: TemplateGroup) {
    setGroup(id);
    window.history.replaceState(null, "", `/core/templates?group=${id}`);
  }

  return (
    <>
      <div className={m.phonePick}>
        <label className={s.label} htmlFor="templates-group">
          Group
        </label>
        <select
          id="templates-group"
          value={current.id}
          onChange={(e) => pick(e.target.value as TemplateGroup)}
          className={s.select}
        >
          {groups.map((g) => (
            <option key={g.id} value={g.id}>
              {g.title}
            </option>
          ))}
        </select>
      </div>

      <div className={m.layout}>
        <nav className={`${s.card} ${m.picker}`} aria-label="Template groups">
          <div className={m.search}>
            <Search size={15} aria-hidden />
            <input
              type="search"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Find a template"
              aria-label="Find a template"
              className={s.input}
            />
          </div>
          <div style={{ padding: "6px 0" }}>
            {shown.length === 0 ? (
              <p className={m.noMatch}>No template matches “{query}”.</p>
            ) : (
              shown.map((g) => (
                <button
                  key={g.id}
                  type="button"
                  onClick={() => pick(g.id)}
                  className={`${m.item} ${g.id === current.id ? m.itemOn : ""}`}
                  aria-current={g.id === current.id ? "true" : undefined}
                >
                  <span title={g.title}>{g.title}</span>
                  <small>{g.defs.length}</small>
                </button>
              ))
            )}
          </div>
        </nav>

        <section className={s.card}>
          <div className={t.head}>
            <h2>{current.title}</h2>
            {sharedGate ? <GateNote gate={sharedGate} /> : null}
          </div>

          <ul className={`${t.list} ${s.rise}`} key={current.id}>
            {current.defs.map((def) => {
              const state = states[def.code];
              const row = state?.row ?? null;
              const edited =
                row && state.defaultBody !== null
                  ? row.body !== state.defaultBody ||
                    (row.subject || null) !== state.defaultSubject
                  : false;
              const off = row ? !row.isActive : false;
              return (
                <li
                  key={def.code}
                  className={`${t.row} ${off ? t.rowOff : ""}`}
                >
                  <div className={t.text}>
                    <strong>
                      {def.label}
                      {!row ? (
                        <span className={`${s.pill} ${s.pillRed}`}>
                          Missing
                        </span>
                      ) : null}
                      {off ? (
                        <span className={`${s.pill} ${s.pillGrey}`}>Off</span>
                      ) : null}
                      {def.kind === "sms" ? (
                        <span className={`${s.pill} ${s.pillSky}`}>
                          Text message
                        </span>
                      ) : null}
                      {def.kind === "certificate" ? (
                        <span className={`${s.pill} ${s.pillSky}`}>
                          Certificate
                        </span>
                      ) : null}
                      {edited ? (
                        <span className={`${s.pill} ${s.pillAmber}`}>
                          Edited
                        </span>
                      ) : null}
                      {!sharedGate && state?.gateOff && !off ? (
                        <span
                          className={`${s.pill} ${s.pillAmber}`}
                          title={`${state.gateOff.label} is off in Settings`}
                        >
                          Not sent
                        </span>
                      ) : null}
                    </strong>
                    <p>
                      {!row
                        ? def.kind === "certificate"
                          ? "Missing from the database, so the built-in wording is printed. Run npm run db:seed to add it."
                          : "Missing from the database, so it isn't sent. Run npm run db:seed to add it."
                        : off && def.kind === "certificate"
                          ? "Off: the built-in wording is printed."
                          : `${def.when.replace(/\.$/, "")} · To: ${def.to}`}
                    </p>
                  </div>
                  {row ? (
                    <div className={t.controls}>
                      {def.alwaysOn ? (
                        <span className={t.lock}>Always on</span>
                      ) : canEdit ? (
                        <TemplateSwitch
                          templateId={row.templateId}
                          on={row.isActive}
                          label={def.label}
                        />
                      ) : null}
                      <SkyDialogButton
                        label={canEdit ? "Edit" : "View"}
                        icon={<Pencil size={14} aria-hidden />}
                        className={`${s.button} ${s.ghost} ${s.small}`}
                        title={def.label}
                        dialogClassName={t.wide}
                      >
                        <TemplateEditor
                          key={`${row.subject}|${row.body}`}
                          templateId={row.templateId}
                          def={def}
                          subject={row.subject}
                          body={row.body}
                          defaultSubject={state.defaultSubject}
                          defaultBody={state.defaultBody}
                          canEdit={canEdit}
                          institutionName={institutionName}
                          usedBy={state.usedBy}
                          saveAction={saveMessageTemplate}
                          resetAction={resetMessageTemplate}
                        />
                      </SkyDialogButton>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {unused.length > 0 ? (
        <details className={t.unused}>
          <summary>Not used by the ERP ({unused.length})</summary>
          <ul>
            {unused.map((u) => (
              <li key={u.code}>
                {u.code}: {u.subject ?? "(no subject)"}
              </li>
            ))}
          </ul>
        </details>
      ) : null}
    </>
  );
}

function GateNote({ gate }: { gate: { label: string; group: string } }) {
  return (
    <div className={t.gate}>
      These aren&apos;t sent: {gate.label} is off in Settings.
      <Link href={`/core/settings?group=${gate.group}`}>Turn on →</Link>
    </div>
  );
}

/** On/off for one template: saves the moment it is flipped. */
function TemplateSwitch({
  templateId,
  on,
  label,
}: {
  templateId: number;
  on: boolean;
  label: string;
}) {
  return (
    <form
      action={toggleMessageTemplate}
      style={{ display: "flex", alignItems: "center", gap: 10 }}
    >
      <input type="hidden" name="templateId" value={templateId} />
      <input type="hidden" name="isActive" value={on ? "0" : "1"} />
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
