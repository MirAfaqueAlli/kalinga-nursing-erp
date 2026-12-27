"use client";

import { Pencil, Plus } from "lucide-react";
import Link from "next/link";

import {
  adminResetUserPassword,
  createUser,
  linkUserToStaff,
  setUserStatus,
  updateUserContact,
  updateUserRoles,
} from "@/app/(app)/core/actions";
import { closeDialog, SkyDialogButton } from "@/components/sky/dialog-button";
import d from "@/components/sky/rows.module.css";
import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";

import u from "./users.module.css";

type Role = { roleId: number; name: string };

export type LoginForEdit = {
  userId: number;
  title: string;
  email: string | null;
  phone: string | null;
  on: boolean;
  kind: "staff" | "student" | "other";
  roleIds: number[];
  isSelf: boolean;
};

/** Add a login that belongs to no staff or student record. */
export function AddLoginButton({
  roles,
  returnTo,
}: {
  roles: Role[];
  returnTo: string;
}) {
  return (
    <SkyDialogButton
      label="Add login"
      icon={<Plus size={17} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Add a login"
      dialogClassName={u.wide}
    >
      <p className={u.addNote}>
        Teachers and other staff get their login on the{" "}
        <Link href="/staff/directory">Staff</Link> page, so it is linked to
        their record. Students get one on admission. Use this for anyone else,
        such as an IT administrator.
      </p>
      <form action={createUser} className={d.dialogForm}>
        <input type="hidden" name="returnTo" value={returnTo} />
        <div className={d.fields}>
          <div>
            <label className={s.label} htmlFor="new-login-name">
              Full name
            </label>
            <input
              id="new-login-name"
              name="name"
              className={s.input}
              autoFocus
            />
          </div>
          <div>
            <label className={s.label} htmlFor="new-login-username">
              Username
            </label>
            <input
              id="new-login-username"
              name="username"
              placeholder="Made from the email if blank"
              className={s.input}
            />
          </div>
        </div>
        <div className={d.fields} style={{ marginTop: 14 }}>
          <div>
            <label className={s.label} htmlFor="new-login-email">
              Email
            </label>
            <input
              id="new-login-email"
              name="email"
              type="email"
              className={s.input}
            />
          </div>
          <div>
            <label className={s.label} htmlFor="new-login-phone">
              Phone
            </label>
            <input id="new-login-phone" name="phone" className={s.input} />
          </div>
        </div>
        <div style={{ marginTop: 14 }}>
          <label className={s.label} htmlFor="new-login-password">
            Temporary password
          </label>
          <input
            id="new-login-password"
            name="password"
            type="password"
            minLength={8}
            placeholder="Only if there's no email"
            className={s.input}
          />
          <p className={u.hint}>
            With an email, a temporary password is made and emailed to them.
          </p>
        </div>
        <div style={{ marginTop: 14 }}>
          <span className={s.label}>Roles</span>
          <RoleChoices roles={roles} checked={[]} />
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
            pendingLabel="Creating…"
          >
            Create login
          </SkySubmit>
        </div>
      </form>
    </SkyDialogButton>
  );
}

/** Everything about one login in one window: contact, roles, password, staff link, on/off. */
export function EditLoginButton({
  login,
  roles,
  unlinkedStaff,
  canEdit,
  canReset,
  returnTo,
}: {
  login: LoginForEdit;
  roles: Role[];
  unlinkedStaff: Array<{
    staffId: number;
    name: string;
    employeeCode: string;
    inactive: boolean;
  }>;
  canEdit: boolean;
  canReset: boolean;
  returnTo: string;
}) {
  const id = login.userId;
  const record =
    login.kind === "staff"
      ? "staff"
      : login.kind === "student"
        ? "student"
        : null;
  return (
    <SkyDialogButton
      label="Edit"
      icon={<Pencil size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title={login.title}
      dialogClassName={u.wide}
    >
      {canEdit ? (
        <form action={updateUserContact} className={u.section}>
          <h4>Contact</h4>
          <input type="hidden" name="userId" value={id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <div className={d.fields}>
            <div>
              <label className={s.label} htmlFor={`login-email-${id}`}>
                Email
              </label>
              <input
                id={`login-email-${id}`}
                name="email"
                type="email"
                defaultValue={login.email ?? ""}
                className={s.input}
              />
            </div>
            <div>
              <label className={s.label} htmlFor={`login-phone-${id}`}>
                Phone
              </label>
              <input
                id={`login-phone-${id}`}
                name="phone"
                defaultValue={login.phone ?? ""}
                className={s.input}
              />
            </div>
          </div>
          {record ? (
            <p className={u.hint}>Also changes their {record} record.</p>
          ) : null}
          <div className={u.sectionActions}>
            <SkySubmit
              className={`${s.button} ${s.primary} ${s.small}`}
              pendingLabel="Saving…"
            >
              Save contact
            </SkySubmit>
          </div>
        </form>
      ) : null}

      {canEdit && login.kind === "student" ? (
        <div className={u.section}>
          <h4>Roles</h4>
          <p>Student, from admission.</p>
        </div>
      ) : canEdit ? (
        <form action={updateUserRoles} className={u.section}>
          <h4>Roles</h4>
          <input type="hidden" name="userId" value={id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <RoleChoices roles={roles} checked={login.roleIds} />
          <div className={u.sectionActions}>
            <SkySubmit
              className={`${s.button} ${s.primary} ${s.small}`}
              pendingLabel="Saving…"
            >
              Save roles
            </SkySubmit>
          </div>
        </form>
      ) : null}

      {canReset ? (
        <form action={adminResetUserPassword} className={u.section}>
          <h4>Password</h4>
          <input type="hidden" name="userId" value={id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          {login.email ? (
            <div className={u.inline}>
              <p>
                A new temporary password is emailed. They are signed out
                everywhere and must change it.
              </p>
              <SkySubmit
                className={`${s.button} ${s.ghost} ${s.small}`}
                pendingLabel="Sending…"
              >
                Email a new password
              </SkySubmit>
            </div>
          ) : (
            <>
              <p>
                No email, so give them a temporary password. They are signed out
                everywhere and must change it.
              </p>
              <div className={u.inline}>
                <input
                  name="manualPassword"
                  type="password"
                  required
                  minLength={8}
                  placeholder="At least 8 characters"
                  aria-label="Temporary password"
                  className={s.input}
                />
                <SkySubmit
                  className={`${s.button} ${s.ghost} ${s.small}`}
                  pendingLabel="Setting…"
                >
                  Set password
                </SkySubmit>
              </div>
            </>
          )}
        </form>
      ) : null}

      {canEdit && login.kind === "other" && unlinkedStaff.length > 0 ? (
        <form action={linkUserToStaff} className={u.section}>
          <h4>Staff record</h4>
          <input type="hidden" name="userId" value={id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <p>Not linked. Link it if this login belongs to a staff member.</p>
          <div className={u.inline}>
            <select
              name="staffId"
              required
              className={s.select}
              aria-label="Staff member"
            >
              <option value="">Staff without a login…</option>
              {unlinkedStaff.map((st) => (
                <option key={st.staffId} value={st.staffId}>
                  {st.name} ({st.employeeCode})
                  {st.inactive ? " · inactive" : ""}
                </option>
              ))}
            </select>
            <SkySubmit
              className={`${s.button} ${s.ghost} ${s.small}`}
              pendingLabel="Linking…"
            >
              Link
            </SkySubmit>
          </div>
        </form>
      ) : null}

      {canEdit ? (
        <form action={setUserStatus} className={u.section}>
          <h4>Access</h4>
          <input type="hidden" name="id" value={id} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <input
            type="hidden"
            name="status"
            value={login.on ? "inactive" : "active"}
          />
          {login.isSelf ? (
            <p>This is your own login, so you can&apos;t switch it off.</p>
          ) : (
            <div className={u.inline}>
              <p>
                {login.on
                  ? "Switching it off stops them signing in. Nothing is deleted."
                  : "Switched off. Switch it back on to let them sign in."}
              </p>
              <SkySubmit
                className={`${s.button} ${login.on ? s.danger : s.primary} ${s.small}`}
                pendingLabel={login.on ? "Switching off…" : "Switching on…"}
              >
                {login.on ? "Switch off" : "Switch on"}
              </SkySubmit>
            </div>
          )}
        </form>
      ) : null}

      <div className={s.dialogActions}>
        <button
          type="button"
          className={`${s.button} ${s.ghost}`}
          onClick={closeDialog}
        >
          Close
        </button>
      </div>
    </SkyDialogButton>
  );
}

function RoleChoices({ roles, checked }: { roles: Role[]; checked: number[] }) {
  return (
    <div className={u.roles}>
      {roles.map((r) => (
        <label key={r.roleId} className={u.role}>
          <input
            type="checkbox"
            name="roleIds"
            value={r.roleId}
            defaultChecked={checked.includes(r.roleId)}
          />
          {r.name}
        </label>
      ))}
    </div>
  );
}
