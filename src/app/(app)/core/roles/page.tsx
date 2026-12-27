import { and, asc, count, eq } from "drizzle-orm";

import {
  AddRoleButton,
  RolesWorkspace,
  type PermModule,
  type RoleInfo,
} from "@/components/roles/roles-workspace";
import { SkyBanner, SkyHero, SkyPage } from "@/components/sky/kit";
import { db } from "@/db";
import {
  permission,
  role,
  rolePermission,
  userAccount,
  userRole,
} from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  defaultPermissionsFor,
  isBuiltInRole,
  MODULE_TITLES,
  moduleTitle,
  permissionLabel,
  sameSet,
} from "@/lib/role-rules";
import { STUDENT_ROLE_NAME } from "@/lib/users/account-sync-rules";

export default async function RolesPage({
  searchParams,
}: {
  searchParams: Promise<{
    error?: string;
    notice?: string;
    role?: string;
    open?: string;
  }>;
}) {
  const session = await requirePermission("core.role.view");
  const sp = await searchParams;

  const canAdd = hasPermission(session, "core.role.add");
  const canEdit = hasPermission(session, "core.role.edit");
  const canDeactivate = hasPermission(session, "core.role.deactivate");

  const [roleRows, permissions, rolePermRows, holderRows] = await Promise.all([
    db.select().from(role).orderBy(asc(role.roleId)),
    db
      .select()
      .from(permission)
      .orderBy(asc(permission.module), asc(permission.code)),
    db
      .select({ roleId: rolePermission.roleId, code: permission.code })
      .from(rolePermission)
      .innerJoin(
        permission,
        eq(rolePermission.permissionId, permission.permissionId),
      ),
    db
      .select({ roleId: userRole.roleId, value: count() })
      .from(userRole)
      .innerJoin(
        userAccount,
        and(
          eq(userRole.userId, userAccount.userId),
          eq(userAccount.status, "active"),
        ),
      )
      .groupBy(userRole.roleId),
  ]);

  const byRole = new Map<number, string[]>();
  for (const row of rolePermRows) {
    const list = byRole.get(row.roleId) ?? [];
    list.push(row.code);
    byRole.set(row.roleId, list);
  }
  const holders = new Map(holderRows.map((h) => [h.roleId, Number(h.value)]));

  const moduleOrder = new Map(MODULE_TITLES.map(([key], i) => [key, i]));
  const grouped = new Map<string, PermModule["perms"]>();
  for (const p of permissions) {
    const key = p.module ?? "other";
    const list = grouped.get(key) ?? [];
    list.push({ code: p.code, label: permissionLabel(p.code, p.description) });
    grouped.set(key, list);
  }
  const modules: PermModule[] = [...grouped.entries()]
    .sort(([a], [b]) => (moduleOrder.get(a) ?? 99) - (moduleOrder.get(b) ?? 99))
    .map(([key, perms]) => ({ key, title: moduleTitle(key), perms }));

  const roles: RoleInfo[] = roleRows.map((x) => {
    const isSuper = x.isSuper === 1;
    const granted = isSuper ? [] : (byRole.get(x.roleId) ?? []);
    const defaults = defaultPermissionsFor(x.name);
    return {
      roleId: x.roleId,
      name: x.name,
      description: x.description,
      isSuper,
      isStudent: x.name === STUDENT_ROLE_NAME,
      isActive: x.isActive === 1,
      builtIn: isSuper || isBuiltInRole(x.name),
      edited: !isSuper && defaults !== null && !sameSet(defaults, granted),
      granted,
      people: holders.get(x.roleId) ?? 0,
      heldByMe: !session.isSuper && session.roles.includes(x.name),
    };
  });

  // ?role= (or the older ?open=) picks the role; otherwise the first one that is on.
  const asked = Number(sp.role ?? sp.open);
  const initialRoleId = roles.some((x) => x.roleId === asked)
    ? asked
    : (roles.find((x) => x.isActive) ?? roles[0]).roleId;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={`${roles.length} roles`}
        title="Roles"
        actions={
          canAdd ? (
            <AddRoleButton
              copyFrom={roles
                .filter((x) => !x.isSuper && !x.isStudent)
                .map((x) => ({ roleId: x.roleId, name: x.name }))}
            />
          ) : null
        }
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={sp.error} />
        <SkyBanner tone="ok" message={sp.notice} />
      </div>

      <RolesWorkspace
        roles={roles}
        modules={modules}
        initialRoleId={initialRoleId}
        canEdit={canEdit}
        canDeactivate={canDeactivate}
      />
    </SkyPage>
  );
}
