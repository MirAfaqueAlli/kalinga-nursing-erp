"use client";

import { ChevronDown, Pencil, Plus, Search } from "lucide-react";
import Link from "next/link";
import { useActionState, useMemo, useState } from "react";

import {
  createRole,
  resetRolePermissions,
  saveRolePermissions,
  toggleRoleStatus,
  updateRoleDetails,
} from "@/app/(app)/core/actions";
import m from "@/components/core/masters.module.css";
import st from "@/components/settings/settings.module.css";
import { closeDialog, SkyDialogButton } from "@/components/sky/dialog-button";
import d from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";

import r from "./roles.module.css";

export type RoleInfo = {
  roleId: number;
  name: string;
  description: string | null;
  isSuper: boolean;
  isStudent: boolean;
  isActive: boolean;
  builtIn: boolean;
  /** Permissions differ from the ERP's default for this built-in role. */
  edited: boolean;
  granted: string[];
  people: number;
  /** You hold it and aren't a Super Admin, so only a Super Admin may change it. */
  heldByMe: boolean;
};

export type PermModule = {
  key: string;
  title: string;
  perms: Array<{ code: string; label: string }>;
};

const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export function RolesWorkspace({
  roles,
  modules,
  initialRoleId,
  canEdit,
  canDeactivate,
}: {
  roles: RoleInfo[];
  modules: PermModule[];
  initialRoleId: number;
  canEdit: boolean;
  canDeactivate: boolean;
}) {
  const [roleId, setRoleId] = useState(initialRoleId);
  const current = roles.find((x) => x.roleId === roleId) ?? roles[0];
  const [draft, setDraft] = useState<Set<string>>(
    () => new Set(current.granted),
  );
  const [openModules, setOpenModules] = useState<Set<string>>(() => new Set());
  const [query, setQuery] = useState("");
  const [saveState, saveAction] = useActionState(saveRolePermissions, null);

  const total = modules.reduce((n, mod) => n + mod.perms.length, 0);
  const editable = canEdit && !current.isSuper && !current.heldByMe;
  const shown = current.isSuper
    ? new Set(modules.flatMap((mod) => mod.perms.map((p) => p.code)))
    : draft;

  const changes = useMemo(() => {
    const before = new Set(current.granted);
    let n = 0;
    for (const c of draft) if (!before.has(c)) n += 1;
    for (const c of before) if (!draft.has(c)) n += 1;
    return n;
  }, [draft, current.granted]);

  const term = query.trim().toLowerCase();
  const matches = (p: { code: string; label: string }) =>
    !term ||
    p.label.toLowerCase().includes(term) ||
    p.code.toLowerCase().includes(term);

  function pick(id: number) {
    if (id === current.roleId) return;
    if (
      changes > 0 &&
      !window.confirm(
        `Discard ${plural(changes, "unsaved change", "unsaved changes")}?`,
      )
    )
      return;
    const next = roles.find((x) => x.roleId === id);
    if (!next) return;
    setRoleId(id);
    setDraft(new Set(next.granted));
    setOpenModules(new Set());
    setQuery("");
    window.history.replaceState(null, "", `/core/roles?role=${id}`);
  }

  function setMany(codes: string[], on: boolean) {
    setDraft((prev) => {
      const next = new Set(prev);
      for (const c of codes) {
        if (on) next.add(c);
        else next.delete(c);
      }
      return next;
    });
  }

  function toggleModule(key: string) {
    setOpenModules((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  }

  const onRoles = roles.filter((x) => x.isActive);
  const offRoles = roles.filter((x) => !x.isActive);
  const pickerItem = (x: RoleInfo) => (
    <button
      key={x.roleId}
      type="button"
      onClick={() => pick(x.roleId)}
      className={`${m.item} ${r.pick} ${x.roleId === current.roleId ? m.itemOn : ""} ${x.isActive ? "" : r.pickOff}`}
      aria-current={x.roleId === current.roleId ? "true" : undefined}
    >
      <span>
        {x.name}
        <small>
          {plural(x.people, "person", "people")} ·{" "}
          {x.isSuper ? "everything" : `${x.granted.length} permissions`}
        </small>
      </span>
    </button>
  );

  const visibleModules = modules.filter((mod) => mod.perms.some(matches));

  return (
    <>
      <div className={m.phonePick}>
        <label className={s.label} htmlFor="roles-pick">
          Role
        </label>
        <select
          id="roles-pick"
          value={current.roleId}
          onChange={(e) => pick(Number(e.target.value))}
          className={s.select}
        >
          {roles.map((x) => (
            <option key={x.roleId} value={x.roleId}>
              {x.name}
              {x.isActive ? "" : " (switched off)"}
            </option>
          ))}
        </select>
      </div>

      {saveState?.error && changes > 0 ? (
        <div
          className={`${s.banner} ${s.bannerError}`}
          role="alert"
          style={{ marginBottom: 16 }}
        >
          Not saved: {saveState.error}
        </div>
      ) : null}

      <div className={m.layout}>
        <nav className={`${s.card} ${m.picker}`} aria-label="Roles">
          <div style={{ padding: "6px 0" }}>
            {onRoles.map(pickerItem)}
            {offRoles.length > 0 ? (
              <>
                <p className={m.group}>Switched off</p>
                {offRoles.map(pickerItem)}
              </>
            ) : null}
          </div>
        </nav>

        <section className={s.card}>
          <div className={m.head}>
            <div style={{ minWidth: 0, flex: "1 1 320px" }}>
              <h2 className={r.title}>
                {current.name}
                {current.isSuper ? (
                  <span className={`${s.pill} ${s.pillSky}`}>
                    Everything, always
                  </span>
                ) : null}
                {!current.builtIn ? (
                  <span className={`${s.pill} ${s.pillSky}`}>Custom</span>
                ) : null}
                {current.edited ? (
                  <span className={`${s.pill} ${s.pillAmber}`}>Edited</span>
                ) : null}
                {!current.isActive ? (
                  <span className={`${s.pill} ${s.pillGrey}`}>
                    Switched off
                  </span>
                ) : null}
              </h2>
              {current.description ? (
                <p className={m.about}>{current.description}</p>
              ) : null}
              <p className={r.facts}>
                {current.people > 0 ? (
                  <Link href={`/core/users?role=${current.roleId}`}>
                    {plural(current.people, "person", "people")} →
                  </Link>
                ) : (
                  <span>Nobody holds it</span>
                )}
                <span>
                  {current.isSuper ? total : current.granted.length} of {total}{" "}
                  permissions
                </span>
              </p>
            </div>
            {!current.isSuper &&
            !current.heldByMe &&
            (canEdit || (canDeactivate && !current.isStudent)) ? (
              <EditRoleButton
                key={current.roleId}
                role={current}
                canEdit={canEdit}
                canDeactivate={canDeactivate}
              />
            ) : null}
          </div>

          {current.isStudent ? (
            <p className={r.note}>
              Every student holds this role. Anything ticked is given to all
              students at once, so tick only what a student should see or do
              about themselves.
            </p>
          ) : null}
          {current.isSuper ? (
            <p className={r.info}>
              Super Admin always has every permission, including new ones. It
              can&apos;t be limited.
            </p>
          ) : null}
          {current.heldByMe ? (
            <p className={r.info}>
              You hold this role, so only a Super Admin can change it.
            </p>
          ) : null}

          <div className={r.tools}>
            <div className={r.search}>
              <Search size={15} aria-hidden />
              <input
                type="search"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Find a permission"
                aria-label="Find a permission"
                className={s.input}
              />
            </div>
          </div>

          <ul className={r.modules} key={current.roleId}>
            {visibleModules.length === 0 ? (
              <li className={m.noMatch}>No permission matches “{query}”.</li>
            ) : null}
            {visibleModules.map((mod) => {
              const ticked = mod.perms.filter((p) => shown.has(p.code)).length;
              const isOpen = term !== "" || openModules.has(mod.key);
              const visible = mod.perms.filter(matches);
              return (
                <li key={mod.key} className={r.module}>
                  <button
                    type="button"
                    className={r.moduleHead}
                    onClick={() => toggleModule(mod.key)}
                    aria-expanded={isOpen}
                  >
                    <ChevronDown
                      size={16}
                      aria-hidden
                      className={isOpen ? r.chevOpen : r.chev}
                    />
                    <span className={r.moduleTitle}>{mod.title}</span>
                    <span className={r.count}>
                      {ticked} of {mod.perms.length}
                    </span>
                    <span className={r.bar} aria-hidden>
                      <i
                        style={{
                          width: `${(ticked / mod.perms.length) * 100}%`,
                        }}
                      />
                    </span>
                  </button>
                  {isOpen ? (
                    <div className={r.moduleBody}>
                      {editable ? (
                        <div className={r.bulk}>
                          <button
                            type="button"
                            onClick={() =>
                              setMany(
                                visible.map((p) => p.code),
                                true,
                              )
                            }
                          >
                            Tick all
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setMany(
                                visible.map((p) => p.code),
                                false,
                              )
                            }
                          >
                            Clear all
                          </button>
                        </div>
                      ) : null}
                      <div className={r.checks}>
                        {visible.map((p) => (
                          <label
                            key={p.code}
                            className={r.check}
                            title={p.code}
                          >
                            <input
                              type="checkbox"
                              checked={shown.has(p.code)}
                              onChange={(e) =>
                                setMany([p.code], e.target.checked)
                              }
                              disabled={!editable}
                            />
                            <span>{p.label}</span>
                          </label>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </section>
      </div>

      {editable && changes > 0 ? (
        <>
          <div aria-hidden style={{ height: 76 }} />
          <form
            action={saveAction}
            className={st.saveBar}
            role="region"
            aria-label="Unsaved changes"
          >
            <input type="hidden" name="roleId" value={current.roleId} />
            {[...draft].map((code) => (
              <input key={code} type="hidden" name="perm" value={code} />
            ))}
            <span className={st.saveText}>
              {plural(changes, "change", "changes")}
            </span>
            <button
              type="button"
              className={`${s.button} ${s.ghost}`}
              onClick={() => setDraft(new Set(current.granted))}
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
        </>
      ) : null}
    </>
  );
}

/** Name and purpose, back to default permissions, switch off / on. */
function EditRoleButton({
  role,
  canEdit,
  canDeactivate,
}: {
  role: RoleInfo;
  canEdit: boolean;
  canDeactivate: boolean;
}) {
  const id = role.roleId;
  const canToggle = canDeactivate && !role.isStudent;
  return (
    <SkyDialogButton
      label="Edit"
      icon={<Pencil size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={role.name}
    >
      {canEdit ? (
        <form action={updateRoleDetails} className={d.dialogForm}>
          <input type="hidden" name="roleId" value={id} />
          <div className={d.field}>
            <label className={s.label} htmlFor={`role-name-${id}`}>
              Name
            </label>
            <input
              id={`role-name-${id}`}
              name="name"
              defaultValue={role.name}
              disabled={role.builtIn}
              required
              maxLength={100}
              className={`${s.input} ${r.locked}`}
            />
            {role.builtIn ? (
              <p className={r.hint}>
                Built-in role names are used by the ERP and can&apos;t change.
              </p>
            ) : null}
          </div>
          <div className={d.field}>
            <label className={s.label} htmlFor={`role-desc-${id}`}>
              What it&apos;s for
            </label>
            <input
              id={`role-desc-${id}`}
              name="description"
              defaultValue={role.description ?? ""}
              maxLength={255}
              className={s.input}
            />
          </div>
          <div className={s.dialogActions}>
            <button
              type="button"
              className={`${s.button} ${s.ghost}`}
              onClick={closeDialog}
            >
              Cancel
            </button>
            <SkySubmit
              className={`${s.button} ${s.primary}`}
              pendingLabel="Saving…"
            >
              Save
            </SkySubmit>
          </div>
        </form>
      ) : null}

      {canEdit && role.edited ? (
        <form
          action={resetRolePermissions}
          className={d.dangerZone}
          onSubmit={(e) => {
            if (
              !window.confirm(
                `Put ${role.name} back to its default permissions?`,
              )
            )
              e.preventDefault();
          }}
        >
          <input type="hidden" name="roleId" value={id} />
          <p>
            Its permissions differ from the ERP&apos;s default for {role.name}.
          </p>
          <div className={s.dialogActions}>
            <SkySubmit
              className={`${s.button} ${s.ghost}`}
              pendingLabel="Resetting…"
            >
              Reset to default permissions
            </SkySubmit>
          </div>
        </form>
      ) : null}

      {canToggle ? (
        <form
          action={toggleRoleStatus}
          className={canEdit ? d.dangerZone : d.dialogForm}
        >
          <input type="hidden" name="roleId" value={id} />
          <input
            type="hidden"
            name="isActive"
            value={role.isActive ? "0" : "1"}
          />
          <p>
            {!role.isActive
              ? "Switched off. Switch it back on to give its permissions again."
              : role.people === 0
                ? "Nobody holds this role. Switching it off hides it from the role choices."
                : `${plural(role.people, "person holds", "people hold")} this role and will lose its permissions straight away.`}
          </p>
          <div className={s.dialogActions}>
            <SkySubmit
              className={`${s.button} ${role.isActive ? (role.people ? s.dangerSolid : s.danger) : s.primary}`}
              pendingLabel={role.isActive ? "Switching off…" : "Switching on…"}
            >
              {role.isActive ? "Switch off" : "Switch on"}
            </SkySubmit>
          </div>
        </form>
      ) : null}
    </SkyDialogButton>
  );
}

/** Add a role, optionally starting from another role's permissions. */
export function AddRoleButton({
  copyFrom,
}: {
  copyFrom: Array<{ roleId: number; name: string }>;
}) {
  return (
    <SkyDialogButton
      label="Add role"
      icon={<Plus size={17} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Add a role"
    >
      <form action={createRole} className={d.dialogForm}>
        <div className={d.field}>
          <label className={s.label} htmlFor="new-role-name">
            Name
          </label>
          <input
            id="new-role-name"
            name="name"
            required
            maxLength={100}
            placeholder="e.g. Clinical Coordinator"
            className={s.input}
            autoFocus
          />
        </div>
        <div className={d.field}>
          <label className={s.label} htmlFor="new-role-desc">
            What it&apos;s for
          </label>
          <input
            id="new-role-desc"
            name="description"
            maxLength={255}
            className={s.input}
          />
        </div>
        <div className={d.field}>
          <label className={s.label} htmlFor="new-role-copy">
            Start with the permissions of
          </label>
          <select
            id="new-role-copy"
            name="copyFromRoleId"
            defaultValue=""
            className={s.select}
          >
            <option value="">Nothing (empty role)</option>
            {copyFrom.map((x) => (
              <option key={x.roleId} value={x.roleId}>
                {x.name}
              </option>
            ))}
          </select>
        </div>
        <div className={s.dialogActions}>
          <button
            type="button"
            className={`${s.button} ${s.ghost}`}
            onClick={closeDialog}
          >
            Cancel
          </button>
          <SkySubmit
            className={`${s.button} ${s.primary}`}
            pendingLabel="Adding…"
          >
            Add
          </SkySubmit>
        </div>
      </form>
    </SkyDialogButton>
  );
}
