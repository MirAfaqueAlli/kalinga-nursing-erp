import {
  and,
  asc,
  count,
  desc,
  eq,
  inArray,
  isNotNull,
  isNull,
  like,
  or,
  type SQL,
} from "drizzle-orm";
import { UserRound } from "lucide-react";
import Link from "next/link";

import { Avatar } from "@/components/departments/head-picker";
import {
  SkyBanner,
  SkyEmpty,
  SkyHero,
  SkyPage,
  sky,
} from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import {
  AddLoginButton,
  EditLoginButton,
} from "@/components/users/user-dialogs";
import { UsersFilter } from "@/components/users/users-filter";
import u from "@/components/users/users.module.css";
import { db } from "@/db";
import { role, staff, student, userAccount, userRole } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formatIstDateTime } from "@/lib/notice-rules";
import { studentNo } from "@/lib/roll-no";
import {
  STUDENT_ROLE_NAME,
  studentKeepsLogin,
} from "@/lib/users/account-sync-rules";

const PAGE_SIZE = 20;

export default async function UsersPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    notice?: string;
    q?: string;
    page?: string;
    role?: string;
    kind?: string;
  }>;
}) {
  const session = await requirePermission("core.user.view");
  const sp = await searchParams;
  const q = (sp.q ?? "").trim();
  const kind =
    sp.kind === "staff" || sp.kind === "student" || sp.kind === "other"
      ? sp.kind
      : "";
  const roleFilterId = Number(sp.role) > 0 ? Number(sp.role) : 0;

  const canAdd = hasPermission(session, "core.user.add");
  const canEdit = hasPermission(session, "core.user.edit");
  const canReset = hasPermission(session, "core.user.reset_password");

  const rawPage = Number(sp.page ?? "1");
  const page =
    Number.isFinite(rawPage) && rawPage >= 1 ? Math.floor(rawPage) : 1;

  const conds: SQL[] = [];
  if (q) {
    const t = `%${q}%`;
    conds.push(
      or(
        like(userAccount.username, t),
        like(userAccount.email, t),
        like(userAccount.phone, t),
        like(staff.name, t),
        like(staff.employeeCode, t),
        like(student.name, t),
        like(student.admissionNo, t),
        like(studentNo, t),
      )!,
    );
  }
  if (kind === "staff") conds.push(isNotNull(staff.staffId));
  if (kind === "student") conds.push(isNotNull(student.studentId));
  if (kind === "other")
    conds.push(and(isNull(staff.staffId), isNull(student.studentId))!);
  if (roleFilterId) {
    conds.push(
      inArray(
        userAccount.userId,
        db
          .select({ userId: userRole.userId })
          .from(userRole)
          .where(eq(userRole.roleId, roleFilterId)),
      ),
    );
  }
  const where = conds.length ? and(...conds) : undefined;

  const [accounts, countRows, roles, unlinkedStaff] = await Promise.all([
    db
      .select({
        userId: userAccount.userId,
        username: userAccount.username,
        email: userAccount.email,
        phone: userAccount.phone,
        status: userAccount.status,
        lastLogin: userAccount.lastLogin,
        mustChangePassword: userAccount.mustChangePassword,
        staffId: staff.staffId,
        staffName: staff.name,
        staffStatus: staff.status,
        studentId: student.studentId,
        studentName: student.name,
        studentStatus: student.status,
        studentNo,
      })
      .from(userAccount)
      .leftJoin(staff, eq(staff.userId, userAccount.userId))
      .leftJoin(student, eq(student.userId, userAccount.userId))
      .where(where)
      // Logins that are on first ('active' < 'inactive'), newest first.
      .orderBy(asc(userAccount.status), desc(userAccount.userId))
      .limit(PAGE_SIZE)
      .offset((page - 1) * PAGE_SIZE),
    db
      .select({ value: count() })
      .from(userAccount)
      .leftJoin(staff, eq(staff.userId, userAccount.userId))
      .leftJoin(student, eq(student.userId, userAccount.userId))
      .where(where),
    db
      .select({ roleId: role.roleId, name: role.name })
      .from(role)
      .where(eq(role.isActive, 1))
      .orderBy(role.roleId),
    db
      .select({
        staffId: staff.staffId,
        name: staff.name,
        employeeCode: staff.employeeCode,
        status: staff.status,
      })
      .from(staff)
      .where(isNull(staff.userId))
      .orderBy(asc(staff.name)),
  ]);

  const grantableRoles = roles.filter((x) => x.name !== STUDENT_ROLE_NAME);
  const userIds = accounts.map((a) => a.userId);
  const roleRows = userIds.length
    ? await db
        .select({
          userId: userRole.userId,
          roleId: role.roleId,
          name: role.name,
        })
        .from(userRole)
        .innerJoin(role, eq(userRole.roleId, role.roleId))
        .where(inArray(userRole.userId, userIds))
        .orderBy(role.roleId)
    : [];
  const rolesByUser = new Map<
    number,
    Array<{ roleId: number; name: string }>
  >();
  for (const row of roleRows) {
    const list = rolesByUser.get(row.userId) ?? [];
    list.push({ roleId: row.roleId, name: row.name });
    rolesByUser.set(row.userId, list);
  }

  const total = Number(countRows[0]?.value ?? 0);
  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const query = new URLSearchParams();
  if (q) query.set("q", q);
  if (kind) query.set("kind", kind);
  if (roleFilterId) query.set("role", String(roleFilterId));
  const pageHref = (p: number) => {
    const next = new URLSearchParams(query);
    if (p > 1) next.set("page", String(p));
    return `/core/users${next.size ? `?${next}` : ""}`;
  };
  const returnTo = pageHref(page);
  const filtered = query.size > 0;

  const staffChoices = unlinkedStaff.map((st) => ({
    staffId: st.staffId,
    name: st.name,
    employeeCode: st.employeeCode,
    inactive: st.status === "inactive",
  }));

  function row(a: (typeof accounts)[number]) {
    const assigned = rolesByUser.get(a.userId) ?? [];
    const on = a.status === "active";
    const isStaff = a.staffId != null;
    const isStudent = a.studentId != null;
    const name = a.staffName ?? a.studentName ?? a.username;
    const isSelf = a.userId === session.userId;
    const mismatch =
      on && isStaff && a.staffStatus === "inactive"
        ? "Staff record off, login still on"
        : on && isStudent && !studentKeepsLogin(a.studentStatus)
          ? `Student ${a.studentStatus}, login still on`
          : null;
    const roleNames = assigned.map((x) => x.name).join(", ");

    return (
      <li key={a.userId} className={`${r.row} ${on ? "" : r.off}`}>
        <div className={r.who}>
          <Avatar name={name} seed={a.userId} size="lg" />
          <div style={{ minWidth: 0 }}>
            <span className={r.name}>
              {name}
              {isSelf ? (
                <span className={`${sky.pill} ${sky.pillSky} ${u.you}`}>
                  You
                </span>
              ) : null}
            </span>
            <span className={r.sub}>
              {name !== a.username ? `${a.username} · ` : ""}
              {isStaff ? (
                <Link href={`/staff/directory/${a.staffId}`}>Staff</Link>
              ) : isStudent ? (
                <Link href={`/students/directory/${a.studentId}`}>Student</Link>
              ) : (
                "Not linked"
              )}
              {isStudent
                ? a.studentNo
                  ? ` · ${a.studentNo}`
                  : ""
                : roleNames
                  ? ` · ${roleNames}`
                  : " · No role"}
            </span>
          </div>
        </div>
        <div className={`${r.mid} ${u.mid}`}>
          {mismatch ? (
            <span className={`${sky.pill} ${sky.pillAmber}`}>{mismatch}</span>
          ) : null}
          {on && a.lastLogin && a.mustChangePassword === 1 ? (
            <span className={`${sky.pill} ${sky.pillAmber}`}>
              Must change password
            </span>
          ) : null}
          {!a.email ? (
            <span className={`${sky.pill} ${sky.pillAmber}`}>No email</span>
          ) : null}
          <span className={u.seen}>
            {a.lastLogin
              ? `Last sign-in ${formatIstDateTime(a.lastLogin)}`
              : "Never signed in"}
          </span>
        </div>
        <div className={r.actions}>
          {canEdit || canReset ? (
            <EditLoginButton
              login={{
                userId: a.userId,
                title: name,
                email: a.email,
                phone: a.phone,
                on,
                kind: isStaff ? "staff" : isStudent ? "student" : "other",
                roleIds: assigned.map((x) => x.roleId),
                isSelf,
              }}
              roles={grantableRoles}
              unlinkedStaff={staffChoices}
              canEdit={canEdit}
              canReset={canReset}
              returnTo={returnTo}
            />
          ) : null}
        </div>
      </li>
    );
  }

  const onRows = accounts.filter((a) => a.status === "active");
  const offRows = accounts.filter((a) => a.status !== "active");
  const pager =
    totalPages > 1 ? (
      <div className={u.pager}>
        <span>
          Page {page} of {totalPages}
        </span>
        <div>
          {page > 1 ? (
            <Link
              href={pageHref(page - 1)}
              className={`${sky.button} ${sky.ghost} ${sky.small}`}
            >
              Previous
            </Link>
          ) : null}
          {page < totalPages ? (
            <Link
              href={pageHref(page + 1)}
              className={`${sky.button} ${sky.ghost} ${sky.small}`}
            >
              Next
            </Link>
          ) : null}
        </div>
      </div>
    ) : null;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={`${total} ${total === 1 ? "login" : "logins"}${filtered ? " found" : ""}`}
        title="Users"
        actions={
          canAdd ? (
            <AddLoginButton roles={grantableRoles} returnTo={returnTo} />
          ) : null
        }
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={sp.error} />
        <SkyBanner tone="ok" message={sp.notice} />
      </div>

      <UsersFilter
        q={q}
        kind={kind}
        role={roleFilterId ? String(roleFilterId) : ""}
        roles={roles}
      />

      {accounts.length === 0 ? (
        <SkyEmpty
          icon={<UserRound size={22} />}
          title={filtered ? "No login matches" : "No logins yet"}
        />
      ) : (
        <>
          {onRows.length > 0 ? (
            <section className={`${sky.card} ${sky.rise}`}>
              <ul className={r.list}>{onRows.map(row)}</ul>
              {offRows.length === 0 ? pager : null}
            </section>
          ) : null}
          {offRows.length > 0 ? (
            <>
              <p className={r.groupLabel}>Switched off</p>
              <section className={sky.card}>
                <ul className={r.list}>{offRows.map(row)}</ul>
                {pager}
              </section>
            </>
          ) : null}
        </>
      )}
    </SkyPage>
  );
}
