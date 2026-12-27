"use client";

import { KeyRound, Pencil, Plus } from "lucide-react";
import { useId, useState } from "react";

import { createStaff, provisionStaffLogin, saveStaffRecord } from "@/app/(app)/staff/actions";
import a from "@/components/admissions/admissions.module.css";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import { Text } from "@/components/sky/record";
import s from "@/components/sky/sky.module.css";
import { PhotoCropper } from "@/components/students/photo-cropper";
import u from "@/components/users/users.module.css";
import { hasTeachingDetails, staffTypeForGroup, usualRoleName } from "@/lib/staff-directory-rules";
import { LEAVING_REASONS } from "@/lib/staff-service-rules";

import t from "./staff.module.css";

type Option = { id: number; name: string };

export type StaffFormLists = {
  staffTypes: Array<Option & { code: string }>;
  designations: Array<Option & { category?: string | null }>;
  departments: Option[];
  genders: readonly string[];
  /** Leaving details and the council date can be kept (migration 59). */
  service: boolean;
};

export type StaffFormValue = {
  staffId: number;
  name: string;
  employeeCode: string;
  staffTypeId: number | null;
  staffType: string;
  designationId: number;
  deptId: number;
  joinDate: string | null;
  councilFacultyRegNo: string | null;
  councilValidTill: string | null;
  specialization: string | null;
  experienceYears: number;
  gender: string | null;
  dob: string | null;
  phone: string | null;
  email: string | null;
  address: string | null;
  photoUrl: string | null;
  status: string;
  leftOn: string | null;
  leftReason: string | null;
  leftNote: string | null;
};

function Select({
  label,
  name,
  value,
  options,
  placeholder,
  onChange,
}: {
  label: string;
  name: string;
  value: number | undefined;
  options: Option[];
  placeholder: string;
  onChange?: (id: number) => void;
}) {
  return (
    <label>
      <span className={s.label}>{label}</span>
      <select
        name={name}
        required
        defaultValue={value ?? ""}
        onChange={onChange ? (e) => onChange(Number(e.target.value)) : undefined}
        className={s.select}
      >
        <option value="" disabled>
          {placeholder}
        </option>
        {options.map((x) => (
          <option key={x.id} value={x.id}>
            {x.name}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Work, teaching and personal details: the same fields for adding and editing. */
function StaffFields({
  lists,
  value,
  typeId,
  onType,
  onDesignation,
  emailRequired,
  children,
}: {
  lists: StaffFormLists;
  value?: StaffFormValue;
  typeId: number;
  onType: (id: number) => void;
  onDesignation?: (id: number) => void;
  emailRequired?: boolean;
  /** Extra fields at the end of Work. */
  children?: React.ReactNode;
}) {
  const teaches = hasTeachingDetails(lists.staffTypes.find((x) => x.id === typeId)?.code);
  const onlyDept = lists.departments.length === 1 ? lists.departments[0].id : null;
  return (
    <>
      <fieldset className={t.part}>
        <legend>Work</legend>
        <div className={t.grid}>
          <div className={t.span2}>
            <Text label="Full name *" name="name" value={value?.name} required maxLength={255} />
          </div>
          <Text label="Employee code *" name="employeeCode" value={value?.employeeCode} required maxLength={50} />
          <label>
            <span className={s.label}>Staff type *</span>
            <select
              name="staffTypeId"
              required
              className={s.select}
              value={typeId || ""}
              onChange={(e) => onType(Number(e.target.value))}
            >
              {typeId ? null : (
                <option value="" disabled>
                  Choose…
                </option>
              )}
              {lists.staffTypes.map((x) => (
                <option key={x.id} value={x.id}>
                  {x.name}
                </option>
              ))}
            </select>
          </label>
          <Select
            label="Designation *"
            name="designationId"
            value={value?.designationId}
            options={lists.designations}
            placeholder="Choose…"
            onChange={onDesignation}
          />
          <Text label="Joined on" name="joinDate" type="date" value={value?.joinDate} />
          {onlyDept !== null && (!value || value.deptId === onlyDept) ? (
            <input type="hidden" name="deptId" value={onlyDept} />
          ) : (
            <Select
              label="Department *"
              name="deptId"
              value={value?.deptId}
              options={lists.departments}
              placeholder="Choose…"
            />
          )}
          {teaches ? (
            <>
              <Text
                label="Council reg. no."
                name="councilFacultyRegNo"
                value={value?.councilFacultyRegNo}
                maxLength={100}
              />
              {lists.service ? (
                <Text label="Council reg. valid till" name="councilValidTill" type="date" value={value?.councilValidTill} />
              ) : null}
              <Text label="Specialisation" name="specialization" value={value?.specialization} maxLength={150} />
              <label>
                <span className={s.label}>Past experience (years)</span>
                <input
                  name="experienceYears"
                  type="number"
                  min={0}
                  max={60}
                  defaultValue={value?.experienceYears || ""}
                  className={s.input}
                />
              </label>
            </>
          ) : null}
          {children}
        </div>
      </fieldset>

      <fieldset className={t.part}>
        <legend>Personal</legend>
        <div className={t.grid}>
          <div className={t.span3}>
            <PhotoCropper name="photoUrl" initialUrl={value?.photoUrl} subdir="staff-photos" look="sky" />
          </div>
          <label>
            <span className={s.label}>Gender</span>
            <select name="gender" defaultValue={value?.gender ?? ""} className={s.select}>
              <option value="">Not set</option>
              {lists.genders.map((g) => (
                <option key={g}>{g}</option>
              ))}
            </select>
          </label>
          <Text label="Date of birth" name="dob" type="date" value={value?.dob} />
          <Text label="Phone" name="phone" value={value?.phone} placeholder="10 digits" maxLength={20} />
          <Text
            label={emailRequired ? "Email *" : "Email"}
            name="email"
            type="email"
            value={value?.email}
            required={emailRequired}
            maxLength={255}
          />
          <div className={t.span2}>
            <Text label="Address" name="address" value={value?.address} maxLength={500} />
          </div>
        </div>
      </fieldset>
    </>
  );
}

function usualRoles(roles: Option[], code: string | undefined, designation?: string): ReadonlySet<number> {
  const r = roles.find((x) => x.name === usualRoleName(code ?? "", designation));
  return new Set(r ? [r.id] : []);
}

/** Roles and username for a new login. */
function LoginFields({
  roles,
  roleIds,
  onChange,
}: {
  roles: Option[];
  roleIds: ReadonlySet<number>;
  onChange: (next: ReadonlySet<number>) => void;
}) {
  const id = useId();
  const toggle = (roleId: number) => {
    const next = new Set(roleIds);
    if (!next.delete(roleId)) next.add(roleId);
    onChange(next);
  };
  return (
    <div className={t.loginBody} role="group" aria-labelledby={id}>
      <span className={s.label} id={id}>
        Roles *
      </span>
      <div className={u.roles}>
        {roles.map((r) => (
          <label key={r.id} className={u.role}>
            <input
              type="checkbox"
              name="roleIds"
              value={r.id}
              checked={roleIds.has(r.id)}
              onChange={() => toggle(r.id)}
            />
            {r.name}
          </label>
        ))}
      </div>
      <div style={{ marginTop: 14 }}>
        <Text
          label="Username"
          name="loginUsername"
          value=""
          placeholder="Made from the email if blank"
          maxLength={60}
        />
      </div>
    </div>
  );
}

/** Add a staff member, with a login if wanted. `roles` is null for who can't give logins. */
export function AddStaffButton({ lists, roles: given }: { lists: StaffFormLists; roles: Option[] | null }) {
  const roles = given ?? [];
  const first = lists.staffTypes.find((x) => x.code === "teaching") ?? lists.staffTypes[0];
  const [typeId, setTypeId] = useState(first?.id ?? 0);
  const [post, setPost] = useState("");
  const [withLogin, setWithLogin] = useState(given !== null);
  const [roleIds, setRoleIds] = useState(() => usualRoles(roles, first?.code));
  const codeOf = (id: number) => lists.staffTypes.find((x) => x.id === id)?.code;

  return (
    <SkyDialogButton
      label="Add staff"
      icon={<Plus size={17} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Add a staff member"
      dialogClassName={a.wide}
    >
      <KeepForm action={createStaff} submitLabel="Add staff" pendingLabel="Adding…" className={t.addForm}>
        <input type="hidden" name="returnTo" value="/staff/directory" />
        <StaffFields
          lists={lists}
          typeId={typeId}
          onType={(next) => {
            setTypeId(next);
            setRoleIds(usualRoles(roles, codeOf(next), post));
          }}
          onDesignation={(id) => {
            const chosen = lists.designations.find((x) => x.id === id);
            const code = staffTypeForGroup(chosen?.category);
            const nextType = lists.staffTypes.find((x) => x.code === code)?.id ?? typeId;
            setTypeId(nextType);
            setPost(chosen?.name ?? "");
            setRoleIds(usualRoles(roles, codeOf(nextType), chosen?.name));
          }}
          emailRequired={withLogin}
        />
        <fieldset className={t.part}>
          <legend>Login</legend>
          {given ? (
            <label className={s.check} style={{ clear: "both" }}>
              <input
                type="checkbox"
                name="createLogin"
                value="1"
                checked={withLogin}
                onChange={(e) => setWithLogin(e.target.checked)}
              />
              Email them a login
            </label>
          ) : (
            <p style={{ clear: "both", margin: 0 }}>The admin gives them a login afterwards.</p>
          )}
          {withLogin ? <LoginFields roles={roles} roleIds={roleIds} onChange={setRoleIds} /> : null}
        </fieldset>
      </KeepForm>
    </SkyDialogButton>
  );
}

/** Everything about one staff member in one window. `stillHas`: what they'd leave behind if made inactive. */
export function EditStaffButton({
  lists,
  value,
  returnTo,
  isSelf,
  stillHas,
}: {
  lists: StaffFormLists;
  value: StaffFormValue;
  returnTo: string;
  isSelf: boolean;
  stillHas: string[];
}) {
  const [typeId, setTypeId] = useState(
    value.staffTypeId ?? lists.staffTypes.find((x) => x.code === value.staffType)?.id ?? 0,
  );
  const [status, setStatus] = useState(value.status);
  const leaving = status === "inactive" && value.status === "active";
  return (
    <SkyDialogButton
      label="Edit details"
      icon={<Pencil size={15} aria-hidden />}
      className={`${s.button} ${s.primary}`}
      title="Edit details"
      dialogClassName={a.wide}
    >
      <KeepForm action={saveStaffRecord} submitLabel="Save" pendingLabel="Saving…" className={t.addForm}>
        <input type="hidden" name="returnTo" value={returnTo} />
        <input type="hidden" name="staffId" value={value.staffId} />
        <StaffFields lists={lists} value={value} typeId={typeId} onType={setTypeId}>
          {isSelf ? (
            <input type="hidden" name="status" value={value.status} />
          ) : (
            <label>
              <span className={s.label}>Status</span>
              <select name="status" value={status} onChange={(e) => setStatus(e.target.value)} className={s.select}>
                <option value="active">Active</option>
                <option value="inactive">Inactive</option>
              </select>
            </label>
          )}
          {status === "inactive" && lists.service ? (
            <>
              <Text
                label={leaving ? "Last working day *" : "Last working day"}
                name="leftOn"
                type="date"
                value={value.leftOn}
                required={leaving}
              />
              <label>
                <span className={s.label}>{leaving ? "Why they left *" : "Why they left"}</span>
                <select name="leftReason" defaultValue={value.leftReason ?? ""} required={leaving} className={s.select}>
                  <option value="">Choose…</option>
                  {LEAVING_REASONS.map((x) => (
                    <option key={x.value} value={x.value}>
                      {x.label}
                    </option>
                  ))}
                </select>
              </label>
              <Text label="Note" name="leftNote" value={value.leftNote} maxLength={255} />
            </>
          ) : null}
          {leaving ? (
            <div className={`${a.formNote} ${a.noteAmber} ${t.span3}`}>
              Their login is switched off.{stillHas.length > 0 ? ` Hand over first: ${stillHas.join(", ")}.` : ""}
            </div>
          ) : null}
        </StaffFields>
      </KeepForm>
    </SkyDialogButton>
  );
}

/** A login for a staff member who has none. */
export function CreateLoginButton({
  staffId,
  staffType,
  designation,
  email,
  roles,
  returnTo,
}: {
  staffId: number;
  staffType: string;
  designation: string;
  email: string | null;
  roles: Option[];
  returnTo: string;
}) {
  const [roleIds, setRoleIds] = useState(() => usualRoles(roles, staffType, designation));
  return (
    <SkyDialogButton
      label="Create login"
      icon={<KeyRound size={14} aria-hidden />}
      className={`${s.button} ${s.ghost} ${s.small}`}
      title="Create a login"
      dialogClassName={u.wide}
    >
      <KeepForm action={provisionStaffLogin} submitLabel="Create login" pendingLabel="Creating…" className={t.addForm}>
        <input type="hidden" name="returnTo" value={returnTo} />
        <input type="hidden" name="staffId" value={staffId} />
        <Text label="Email * (the login details go here)" name="email" type="email" value={email} required />
        <LoginFields roles={roles} roleIds={roleIds} onChange={setRoleIds} />
      </KeepForm>
    </SkyDialogButton>
  );
}
