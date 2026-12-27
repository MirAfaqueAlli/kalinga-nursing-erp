import { eq, sql } from "drizzle-orm";

import { db } from "@/db";
import { permission, role, rolePermission } from "@/db/schema";
import { getRegisteredPermissions } from "@/lib/permissions";

type GlobalWithSync = typeof globalThis & {
  __erpPermsSynced?: boolean;
};

const globalRef = globalThis as GlobalWithSync;

/**
 * Idempotently syncs all registered permission codes from code into the
 * `permission` table and ensures `is_super = 1` roles hold every code in DB
 * (in addition to runtime `isSuper` bypass).
 */
export async function syncPermissionsToDb(options?: {
  force?: boolean;
}): Promise<number> {
  if (!options?.force && globalRef.__erpPermsSynced) {
    return 0;
  }

  const defs = getRegisteredPermissions();
  for (const def of defs) {
    await db
      .insert(permission)
      .values({
        code: def.code,
        module: def.module,
        description: def.description,
      })
      .onDuplicateKeyUpdate({
        set: {
          module: sql`VALUES(module)`,
          description: sql`COALESCE(VALUES(description), ${permission.description})`,
        },
      });
  }

  const superRoles = await db
    .select({ roleId: role.roleId })
    .from(role)
    .where(eq(role.isSuper, 1));

  if (superRoles.length > 0) {
    const allPerms = await db
      .select({ permissionId: permission.permissionId })
      .from(permission);
    for (const sr of superRoles) {
      if (allPerms.length > 0) {
        await db
          .insert(rolePermission)
          .values(
            allPerms.map((p) => ({
              roleId: sr.roleId,
              permissionId: p.permissionId,
            })),
          )
          .onDuplicateKeyUpdate({
            set: { roleId: sql`${rolePermission.roleId}` },
          });
      }
    }
  }

  globalRef.__erpPermsSynced = true;
  return defs.length;
}
