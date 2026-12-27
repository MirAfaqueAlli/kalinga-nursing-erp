"use client";

import { Search } from "lucide-react";
import Form from "next/form";
import Link from "next/link";
import type { ChangeEvent } from "react";

import s from "@/components/sky/sky.module.css";

import u from "./users.module.css";

/** Search (Enter) and two dropdowns that apply as soon as they change. */
export function UsersFilter({
  q,
  kind,
  role,
  roles,
}: {
  q: string;
  kind: string;
  role: string;
  roles: Array<{ roleId: number; name: string }>;
}) {
  const apply = (e: ChangeEvent<HTMLSelectElement>) =>
    e.currentTarget.form?.requestSubmit();
  return (
    <Form action="/core/users" replace className={u.filters}>
      <div className={u.search}>
        <Search size={15} aria-hidden />
        <input
          type="search"
          name="q"
          defaultValue={q}
          placeholder="Name, username, email, phone, admission no."
          aria-label="Search logins"
          className={s.input}
        />
      </div>
      <select
        name="kind"
        defaultValue={kind}
        onChange={apply}
        aria-label="Belongs to"
        className={s.select}
      >
        <option value="">Everyone</option>
        <option value="staff">Staff</option>
        <option value="student">Students</option>
        <option value="other">Not linked</option>
      </select>
      <select
        name="role"
        defaultValue={role}
        onChange={apply}
        aria-label="Role"
        className={s.select}
      >
        <option value="">All roles</option>
        {roles.map((r) => (
          <option key={r.roleId} value={r.roleId}>
            {r.name}
          </option>
        ))}
      </select>
      {q || kind || role ? (
        <Link href="/core/users" className={u.clear}>
          Clear
        </Link>
      ) : null}
    </Form>
  );
}
