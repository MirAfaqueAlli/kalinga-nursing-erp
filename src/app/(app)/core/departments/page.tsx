import { asc, count, eq, inArray } from "drizzle-orm";
import { Briefcase } from "lucide-react";
import Link from "next/link";

import {
  AddDepartmentButton,
  EditDepartmentButton,
} from "@/components/departments/department-dialogs";
import dp from "@/components/departments/departments.module.css";
import r from "@/components/sky/rows.module.css";
import { Avatar, HeadPicker } from "@/components/departments/head-picker";
import {
  SkyBanner,
  SkyEmpty,
  SkyHero,
  SkyPage,
  shortCode,
  sky,
} from "@/components/sky/kit";
import { db } from "@/db";
import {
  department,
  institution,
  programme,
  staff,
  userAccount,
} from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  DEPARTMENT_EDIT_DEPARTMENT,
  deptInScope,
  getDepartmentScope,
} from "@/lib/department-scope";
import { getHodRoleId, listHeadCandidates } from "@/lib/department-heads";

import { createDepartment, toggleDepartmentActive } from "../actions";
import { assignDepartmentHead, renameDepartment } from "./actions";

export default async function DepartmentsPage({
  searchParams,
}: {
  searchParams: Promise<{ q?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("core.department.view");
  const { q, error, notice } = await searchParams;
  const term = (q ?? "").trim().toLowerCase();

  const canAdd = hasPermission(session, "core.department.add");
  // Setting heads needs the every-department right; a head may rename the departments they head.
  const canEdit = hasPermission(session, "core.department.edit");
  const renameScope = await getDepartmentScope(session, {
    any: "core.department.edit",
    own: DEPARTMENT_EDIT_DEPARTMENT,
  });
  const canDeactivate = hasPermission(session, "core.department.deactivate");
  const canGrantRole = hasPermission(session, "core.user.edit");

  const [departments, institutions, activeProgCounts, activeStaffCounts] =
    await Promise.all([
      db
        .select({
          deptId: department.deptId,
          name: department.name,
          headUserId: department.headUserId,
          isActive: department.isActive,
          institutionName: institution.name,
        })
        .from(department)
        .innerJoin(
          institution,
          eq(department.institutionId, institution.institutionId),
        )
        .orderBy(asc(department.name)),
      db.select().from(institution),
      db
        .select({ deptId: programme.deptId, c: count() })
        .from(programme)
        .where(eq(programme.isActive, 1))
        .groupBy(programme.deptId),
      db
        .select({ deptId: staff.deptId, c: count() })
        .from(staff)
        .where(eq(staff.status, "active"))
        .groupBy(staff.deptId),
    ]);

  const [candidates, hodRoleId] = await Promise.all([listHeadCandidates(departments), getHodRoleId()]);
  // The college may run without HODs: with the HOD role switched off and no
  // heads set, the head column and "without a head" count are left out.
  const usesHeads = hodRoleId !== null || departments.some((d) => d.isActive === 1 && d.headUserId != null);

  // Heads who are no longer candidates (e.g. role removed) still need a name.
  const candidateById = new Map(candidates.map((c) => [c.userId, c]));
  const orphanHeadIds = [
    ...new Set(
      departments
        .map((d) => d.headUserId)
        .filter((id): id is number => id != null && !candidateById.has(id)),
    ),
  ];
  const orphanHeads = orphanHeadIds.length
    ? await db
        .select({ userId: userAccount.userId, username: userAccount.username })
        .from(userAccount)
        .where(inArray(userAccount.userId, orphanHeadIds))
    : [];
  const orphanById = new Map(orphanHeads.map((u) => [u.userId, u.username]));

  const activeProgByDept = new Map(
    activeProgCounts.map((r) => [r.deptId, Number(r.c)]),
  );
  const activeStaffByDept = new Map(
    activeStaffCounts.map((r) => [r.deptId, Number(r.c)]),
  );

  const filtered = (
    term
      ? departments.filter(
          (d) =>
            d.name.toLowerCase().includes(term) ||
            d.institutionName.toLowerCase().includes(term),
        )
      : departments
  ).toSorted((a, b) => b.isActive - a.isActive || a.name.localeCompare(b.name));

  const activeCount = departments.filter((d) => d.isActive === 1).length;
  const withoutHead = departments.filter(
    (d) => d.isActive === 1 && d.headUserId == null,
  ).length;
  const multiInstitution = institutions.length > 1;
  // Search only earns its place once the list is long.
  const showSearch = departments.length > 10 || term !== "";

  const headOf = (d: (typeof departments)[number]) =>
    d.headUserId != null
      ? (candidateById.get(d.headUserId) ?? {
          userId: d.headUserId,
          displayName: orphanById.get(d.headUserId) ?? `User #${d.headUserId}`,
          designation: null,
          deptName: null,
          username: orphanById.get(d.headUserId) ?? "",
        })
      : null;

  // The picker also lists HOD-role logins with no staff record; only staff-linked
  // candidates carry a designation (both staff lookups join it).
  const headHasStaff = (d: (typeof departments)[number]) =>
    d.headUserId != null && candidateById.get(d.headUserId)?.designation != null;
  const live = filtered.filter((d) => d.isActive === 1);
  const switchedOff = filtered.filter((d) => d.isActive !== 1);
  const counts = [
    `${activeCount} ${activeCount === 1 ? "department" : "departments"}`,
    usesHeads && withoutHead > 0 ? `${withoutHead} without a head` : null,
  ]
    .filter(Boolean)
    .join(" · ");

  const row = (d: (typeof departments)[number]) => {
    const active = d.isActive === 1;
    const head = headOf(d);
    const progs = activeProgByDept.get(d.deptId) ?? 0;
    const staffCount = activeStaffByDept.get(d.deptId) ?? 0;
    const canRename = deptInScope(renameScope, d.deptId);
    return (
      <li key={d.deptId} className={`${r.row} ${active ? "" : r.off}`}>
        <div className={r.who}>
          <span className={r.code} aria-hidden>
            {shortCode(d.name)}
          </span>
          <div style={{ minWidth: 0 }}>
            <span className={r.name} title={d.name}>
              {d.name}
            </span>
            <span className={r.sub}>
              {progs || staffCount ? (
                <>
                  {progs ? (
                    <Link
                      href={`/core/programmes?q=${encodeURIComponent(d.name)}`}
                    >
                      {progs} {progs === 1 ? "programme" : "programmes"}
                    </Link>
                  ) : null}
                  {progs && staffCount ? " · " : null}
                  {staffCount ? (
                    <Link href={`/staff/directory?deptId=${d.deptId}`}>
                      {staffCount} staff
                    </Link>
                  ) : null}
                </>
              ) : (
                "No programmes or staff yet"
              )}
              {multiInstitution ? ` · ${d.institutionName}` : null}
            </span>
          </div>
        </div>

        {usesHeads ? (
          <div className={`${r.mid} ${dp.head}`}>
            {head ? (
              <>
                <Avatar name={head.displayName} seed={head.userId} />
                <div className={dp.headName}>
                  <strong>{head.displayName}</strong>
                  {headHasStaff(d) ? (
                    head.designation ? (
                      <small>{head.designation}</small>
                    ) : null
                  ) : (
                    <small className={dp.noStaff}>No staff record</small>
                  )}
                </div>
                {canEdit && active ? (
                  <HeadPicker
                    variant="change"
                    dept={{ deptId: d.deptId, name: d.name }}
                    currentHeadUserId={d.headUserId}
                    candidates={candidates}
                    canGrantRole={canGrantRole}
                    action={assignDepartmentHead}
                  />
                ) : (
          <div className={r.mid} aria-hidden />
        )}
              </>
            ) : canEdit && active ? (
              <HeadPicker
                variant="assign"
                compact
                dept={{ deptId: d.deptId, name: d.name }}
                currentHeadUserId={null}
                candidates={candidates}
                canGrantRole={canGrantRole}
                action={assignDepartmentHead}
              />
            ) : (
              <span className={dp.noHead}>No head</span>
            )}
          </div>
        ) : null}

        <div className={r.actions}>
          {(canRename && active) || canDeactivate ? (
            <EditDepartmentButton
              dept={{ deptId: d.deptId, name: d.name, isActive: active }}
              programmes={progs}
              staff={staffCount}
              canRename={canRename}
              canToggle={canDeactivate}
              renameAction={renameDepartment}
              toggleAction={toggleDepartmentActive}
            />
          ) : null}
        </div>
      </li>
    );
  };

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={counts}
        title="Departments"
        actions={
          canAdd && institutions.length > 0 ? (
            <AddDepartmentButton
              institutions={institutions.map((i) => ({
                institutionId: i.institutionId,
                name: i.name,
              }))}
              action={createDepartment}
            />
          ) : null
        }
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={error} />
        <SkyBanner tone="ok" message={notice} />
        {canAdd && institutions.length === 0 ? (
          <SkyBanner
            tone="error"
            message="Set up the institution first to add departments."
          />
        ) : null}
      </div>

      {showSearch ? (
        <form method="GET" className="mb-4 flex gap-2">
          <input
            name="q"
            type="search"
            defaultValue={q ?? ""}
            placeholder="Search departments"
            aria-label="Search departments"
            className={sky.input}
            style={{ maxWidth: 360 }}
          />
          <button type="submit" className={`${sky.button} ${sky.ghost}`}>
            Search
          </button>
        </form>
      ) : null}

      {filtered.length === 0 ? (
        <SkyEmpty
          icon={<Briefcase size={22} />}
          title={
            term ? "No department matches that search." : "No departments yet."
          }
        />
      ) : (
        <>
          {live.length > 0 ? (
            <div className={`${sky.card} skin-palette`}>
              <ul className={`${r.list} ${sky.rise}`}>{live.map(row)}</ul>
            </div>
          ) : null}
          {switchedOff.length > 0 ? (
            <>
              <h2 className={r.groupLabel}>
                Switched off ({switchedOff.length})
              </h2>
              <div className={`${sky.card} skin-palette`}>
                <ul className={r.list}>{switchedOff.map(row)}</ul>
              </div>
            </>
          ) : null}
        </>
      )}
    </SkyPage>
  );
}
