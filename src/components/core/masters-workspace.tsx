"use client";

import {
  ArrowDown,
  ArrowUp,
  Pencil,
  Plus,
  Search,
  Settings2,
} from "lucide-react";
import { useMemo, useState } from "react";

import {
  createMasterValue,
  moveMasterValue,
  toggleMasterValueActive,
  updateMasterValue,
} from "@/app/(app)/core/actions";
import { SkyDialogButton, closeDialog } from "@/components/sky/dialog-button";
import r from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import {
  codeFromLabel,
  describeMasterFields,
  fieldInputName,
  groupMasterTypes,
  masterFields,
  masterTypeInfo,
  readMasterFields,
  type MasterField,
} from "@/lib/master-catalog";
import { isLockedMasterValue } from "@/lib/master-locks";
import type { MasterValueDTO } from "@/lib/masters";

import m from "./masters.module.css";

export type MasterTypeWithCountsDTO = {
  masterTypeId: number;
  code: string;
  name: string;
  description: string | null;
  isSystem: number;
  valueCount: number;
  activeCount: number;
};

type Props = {
  types: MasterTypeWithCountsDTO[];
  valuesByTypeId: Record<number, MasterValueDTO[]>;
  initialSelectedCode: string;
  canAdd: boolean;
  canEdit: boolean;
  canDeactivate: boolean;
  /** Document type codes needed before admission (Settings → Admissions). */
  admissionDocCodes: string[];
};

type Guard = { badge: string; why: string };

export function MastersWorkspace({
  types,
  valuesByTypeId,
  initialSelectedCode,
  canAdd,
  canEdit,
  canDeactivate,
  admissionDocCodes,
}: Props) {
  const [selectedCode, setSelectedCode] = useState(initialSelectedCode);
  const [typeQuery, setTypeQuery] = useState("");

  const groups = useMemo(() => groupMasterTypes(types), [types]);
  const selectedType =
    types.find((t) => t.code === selectedCode) ?? groups[0]?.types[0] ?? null;
  const info = selectedType
    ? masterTypeInfo(selectedType.code, selectedType.description)
    : null;
  const fields = masterFields(selectedType?.code);

  const filteredGroups = useMemo(() => {
    const q = typeQuery.trim().toLowerCase();
    if (!q) return groups;
    return groups
      .map((g) => ({
        group: g.group,
        types: g.types.filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            g.group.toLowerCase().includes(q) ||
            masterTypeInfo(t.code, t.description)
              .description.toLowerCase()
              .includes(q),
        ),
      }))
      .filter((g) => g.types.length > 0);
  }, [groups, typeQuery]);

  const values = selectedType
    ? (valuesByTypeId[selectedType.masterTypeId] ?? [])
    : [];
  const shown = values.filter((v) => v.isActive);
  const hidden = values.filter((v) => !v.isActive);

  const admissionDocs = useMemo(
    () => new Set(admissionDocCodes),
    [admissionDocCodes],
  );
  function guardOf(code: string): Guard | null {
    if (!selectedType) return null;
    if (isLockedMasterValue(selectedType.code, code)) {
      return {
        badge: "Used by system",
        why: "The app's own rules depend on this value, so it can be renamed but not hidden.",
      };
    }
    if (selectedType.code === "document_type" && admissionDocs.has(code)) {
      return {
        badge: "Needed for admission",
        why: "Settings → Admissions asks for this document before admission. Take it off that list to hide it.",
      };
    }
    return null;
  }

  function selectType(code: string) {
    setSelectedCode(code);
    window.history.replaceState(
      null,
      "",
      `/core/masters?type=${encodeURIComponent(code)}`,
    );
  }

  const returnUrl = selectedType
    ? `/core/masters?type=${encodeURIComponent(selectedType.code)}`
    : "/core/masters";

  const row = (v: MasterValueDTO, index: number) => {
    const guard = guardOf(v.code);
    const summary =
      fields.length > 0
        ? describeMasterFields(selectedType!.code, v.extra).join(" · ")
        : "";
    return (
      <li key={v.valueId} className={`${r.row} ${v.isActive ? "" : r.off}`}>
        <div style={{ minWidth: 0 }}>
          <span className={r.name} title={v.label}>
            {v.label}
          </span>
          {summary ? <span className={r.sub}>{summary}</span> : null}
        </div>
        <div className={`${r.mid} ${m.tags}`}>
          {guard ? (
            <span className={`${s.pill} ${s.pillAmber}`} title={guard.why}>
              {guard.badge}
            </span>
          ) : null}
        </div>
        <div className={m.rowActions}>
          {canEdit && v.isActive ? (
            <div className={m.move}>
              <MoveButton
                valueId={v.valueId}
                direction="up"
                disabled={index === 0}
                returnUrl={returnUrl}
              />
              <MoveButton
                valueId={v.valueId}
                direction="down"
                disabled={index === shown.length - 1}
                returnUrl={returnUrl}
              />
            </div>
          ) : null}
          {canEdit || canDeactivate ? (
            <EditValueButton
              value={v}
              typeCode={selectedType!.code}
              fields={fields}
              guard={guard}
              canEdit={canEdit}
              canToggle={canDeactivate}
              returnUrl={returnUrl}
            />
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <>
      <div className={m.phonePick}>
        <label className={s.label} htmlFor="masters-list">
          List
        </label>
        <select
          id="masters-list"
          value={selectedType?.code ?? ""}
          onChange={(e) => selectType(e.target.value)}
          className={s.select}
        >
          {groups.map((g) => (
            <optgroup key={g.group} label={g.group}>
              {g.types.map((t) => (
                <option key={t.masterTypeId} value={t.code}>
                  {t.name}
                </option>
              ))}
            </optgroup>
          ))}
        </select>
      </div>

      <div className={m.layout}>
        <nav className={`${s.card} ${m.picker}`} aria-label="Lists">
          <div className={m.search}>
            <Search size={15} aria-hidden />
            <input
              type="search"
              value={typeQuery}
              onChange={(e) => setTypeQuery(e.target.value)}
              placeholder="Find a list"
              aria-label="Find a list"
              className={s.input}
            />
          </div>
          {filteredGroups.length === 0 ? (
            <p className={m.noMatch}>No list matches “{typeQuery}”.</p>
          ) : (
            filteredGroups.map((g) => (
              <div key={g.group} style={{ paddingBottom: 6 }}>
                <div className={m.group}>{g.group}</div>
                {g.types.map((t) => (
                  <button
                    key={t.masterTypeId}
                    type="button"
                    onClick={() => selectType(t.code)}
                    className={`${m.item} ${t.code === selectedType?.code ? m.itemOn : ""}`}
                    aria-current={
                      t.code === selectedType?.code ? "true" : undefined
                    }
                  >
                    <span>{t.name}</span>
                    {masterFields(t.code).length > 0 ? (
                      <Settings2 size={14} aria-label="Has settings" />
                    ) : null}
                    <small>{Number(t.activeCount)}</small>
                  </button>
                ))}
              </div>
            ))
          )}
        </nav>

        <section className={s.card}>
          {!selectedType || !info ? (
            <p className={m.empty}>No lists yet.</p>
          ) : (
            <>
              <div className={m.head}>
                <div style={{ minWidth: 0, flex: "1 1 320px" }}>
                  <span className={m.eyebrow}>{info.group}</span>
                  <h2>{selectedType.name}</h2>
                  {info.description ? (
                    <p className={m.about}>{info.description}</p>
                  ) : null}
                </div>
                {canAdd ? (
                  <AddValueButton
                    key={selectedType.masterTypeId}
                    typeId={selectedType.masterTypeId}
                    typeCode={selectedType.code}
                    fields={fields}
                    takenCodes={values.map((v) => v.code)}
                    nextSort={
                      values.reduce((n, v) => Math.max(n, v.sortOrder), 0) + 10
                    }
                    returnUrl={returnUrl}
                  />
                ) : null}
              </div>

              {shown.length === 0 ? (
                <p className={m.empty}>Nothing in this list yet.</p>
              ) : (
                <ul className={`${r.list} ${s.rise}`}>{shown.map(row)}</ul>
              )}
              {hidden.length > 0 ? (
                <>
                  <h3 className={m.hiddenLabel}>Hidden ({hidden.length})</h3>
                  <ul className={r.list}>{hidden.map(row)}</ul>
                </>
              ) : null}
            </>
          )}
        </section>
      </div>
    </>
  );
}

function MoveButton({
  valueId,
  direction,
  disabled,
  returnUrl,
}: {
  valueId: number;
  direction: "up" | "down";
  disabled: boolean;
  returnUrl: string;
}) {
  return (
    <form action={moveMasterValue}>
      <input type="hidden" name="valueId" value={valueId} />
      <input type="hidden" name="direction" value={direction} />
      <input type="hidden" name="returnTo" value={returnUrl} />
      <button
        type="submit"
        disabled={disabled}
        aria-label={direction === "up" ? "Move up" : "Move down"}
        title={direction === "up" ? "Move up" : "Move down"}
      >
        {direction === "up" ? (
          <ArrowUp size={16} aria-hidden />
        ) : (
          <ArrowDown size={16} aria-hidden />
        )}
      </button>
    </form>
  );
}

function WindowActions({
  submit,
  pending,
}: {
  submit: string;
  pending: string;
}) {
  return (
    <div className={s.dialogActions}>
      <button
        type="button"
        className={`${s.button} ${s.ghost}`}
        onClick={closeDialog}
      >
        Cancel
      </button>
      <SkySubmit className={`${s.button} ${s.primary}`} pendingLabel={pending}>
        {submit}
      </SkySubmit>
    </div>
  );
}

function AddValueButton({
  typeId,
  typeCode,
  fields,
  takenCodes,
  nextSort,
  returnUrl,
}: {
  typeId: number;
  typeCode: string;
  fields: readonly MasterField[];
  takenCodes: string[];
  nextSort: number;
  returnUrl: string;
}) {
  const [label, setLabel] = useState("");
  const code = label.trim() ? codeFromLabel(label, takenCodes) : "";
  return (
    <SkyDialogButton
      label="Add value"
      icon={<Plus size={17} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Add a value"
      onClose={() => setLabel("")}
    >
      <form action={createMasterValue} className={r.dialogForm}>
        <input type="hidden" name="masterTypeId" value={typeId} />
        <input type="hidden" name="returnTo" value={returnUrl} />
        <input type="hidden" name="sortOrder" value={nextSort} />
        <div className={r.field}>
          <label className={s.label} htmlFor={`add-${typeId}-label`}>
            Name
          </label>
          <input
            id={`add-${typeId}-label`}
            name="label"
            required
            maxLength={150}
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            placeholder="As it should appear in the dropdown"
            className={s.input}
          />
        </div>
        {fields.length > 0 ? (
          <SettingFields
            fields={fields}
            values={readMasterFields(typeCode, null)}
            idPrefix={`add-${typeId}`}
          />
        ) : null}
        {code ? (
          <p className={m.codeNote}>
            Saved as code “{code}”. The name can be changed later; the code
            can&apos;t.
          </p>
        ) : null}
        <WindowActions submit="Add" pending="Adding…" />
      </form>
    </SkyDialogButton>
  );
}

/** Edit: the name and settings (when allowed), then hide / show again (when allowed). */
function EditValueButton({
  value: v,
  typeCode,
  fields,
  guard,
  canEdit,
  canToggle,
  returnUrl,
}: {
  value: MasterValueDTO;
  typeCode: string;
  fields: readonly MasterField[];
  guard: Guard | null;
  canEdit: boolean;
  canToggle: boolean;
  returnUrl: string;
}) {
  const prefix = `v${v.valueId}`;
  return (
    <SkyDialogButton
      label="Edit"
      icon={<Pencil size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={v.label}
    >
      {canEdit ? (
        <form
          key={`${v.label}-${v.sortOrder}-${JSON.stringify(v.extra ?? null)}`}
          action={updateMasterValue}
          className={r.dialogForm}
        >
          <input type="hidden" name="valueId" value={v.valueId} />
          <input type="hidden" name="returnTo" value={returnUrl} />
          <input type="hidden" name="sortOrder" value={v.sortOrder} />
          <div className={r.field}>
            <label className={s.label} htmlFor={`${prefix}-label`}>
              Name
            </label>
            <input
              id={`${prefix}-label`}
              name="label"
              defaultValue={v.label}
              required
              maxLength={150}
              className={s.input}
            />
          </div>
          {fields.length > 0 ? (
            <SettingFields
              fields={fields}
              values={readMasterFields(typeCode, v.extra)}
              idPrefix={prefix}
            />
          ) : null}
          <p className={m.codeNote}>Code “{v.code}” (never changes).</p>
          <WindowActions submit="Save" pending="Saving…" />
        </form>
      ) : null}

      {canToggle ? (
        <form
          action={toggleMasterValueActive}
          className={canEdit ? r.dangerZone : r.dialogForm}
        >
          <input type="hidden" name="valueId" value={v.valueId} />
          <input type="hidden" name="isActive" value={v.isActive ? "0" : "1"} />
          <input type="hidden" name="returnTo" value={returnUrl} />
          {v.isActive && guard ? (
            <p>{guard.why}</p>
          ) : v.isActive ? (
            <>
              <p>
                Hiding takes it out of the dropdowns. Records that already use
                it keep it.
              </p>
              <div className={s.dialogActions}>
                <SkySubmit
                  className={`${s.button} ${s.danger}`}
                  pendingLabel="Hiding…"
                >
                  Hide
                </SkySubmit>
              </div>
            </>
          ) : (
            <>
              <p>Hidden from the dropdowns.</p>
              <div className={s.dialogActions}>
                {!canEdit ? (
                  <button
                    type="button"
                    className={`${s.button} ${s.ghost}`}
                    onClick={closeDialog}
                  >
                    Cancel
                  </button>
                ) : null}
                <SkySubmit
                  className={`${s.button} ${s.primary}`}
                  pendingLabel="Showing…"
                >
                  Show again
                </SkySubmit>
              </div>
            </>
          )}
        </form>
      ) : null}
    </SkyDialogButton>
  );
}

/** The labelled settings of one value (see master-catalog), with their help text. */
function SettingFields({
  fields,
  values,
  idPrefix,
}: {
  fields: readonly MasterField[];
  values: Record<string, string | boolean>;
  idPrefix: string;
}) {
  return (
    <>
      {fields.map((f) => {
        const id = `${idPrefix}-${f.key}`;
        const name = fieldInputName(f.key);
        if (f.kind === "boolean") {
          return (
            <label key={f.key} htmlFor={id} className={`${r.field} ${m.check}`}>
              <input
                id={id}
                type="checkbox"
                name={name}
                value="1"
                defaultChecked={values[f.key] === true}
              />
              <span>
                {f.label}
                {f.help ? <small>{f.help}</small> : null}
              </span>
            </label>
          );
        }
        if (f.kind === "number") {
          return (
            <div key={f.key} className={r.field}>
              <label className={s.label} htmlFor={id}>
                {f.label}
              </label>
              <div className={m.withUnit}>
                {f.unit === "₹" ? <span>₹</span> : null}
                <input
                  id={id}
                  type="number"
                  name={name}
                  min={f.min}
                  max={f.max}
                  step={f.step}
                  defaultValue={String(values[f.key] ?? "")}
                  placeholder={f.blankMeans}
                  className={s.input}
                  style={{ maxWidth: 180 }}
                />
                {f.unit && f.unit !== "₹" ? <span>{f.unit}</span> : null}
              </div>
              {f.help ? <p className={s.hint}>{f.help}</p> : null}
            </div>
          );
        }
        return (
          <div key={f.key} className={r.field}>
            <label className={s.label} htmlFor={id}>
              {f.label}
            </label>
            <select
              id={id}
              name={name}
              defaultValue={String(values[f.key] ?? f.whenMissing)}
              className={s.select}
            >
              {f.options.map((o) => (
                <option key={o.value} value={o.value}>
                  {o.label}
                </option>
              ))}
            </select>
            {f.help ? <p className={s.hint}>{f.help}</p> : null}
          </div>
        );
      })}
    </>
  );
}
