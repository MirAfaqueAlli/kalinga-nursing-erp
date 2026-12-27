import { inArray } from "drizzle-orm";

import { db } from "@/db";
import { role } from "@/db/schema";
import { roleGrantError } from "@/lib/users/role-grant-rules";

export * from "@/lib/users/role-grant-rules";

/** Why the actor may not give these roles, or null when they may. */
export async function checkRoleGrant(actor: { isSuper: boolean }, roleIds: readonly number[]): Promise<string | null> {
  const ids = [...new Set(roleIds)];
  const found =
    ids.length > 0
      ? await db
          .select({ roleId: role.roleId, isSuper: role.isSuper, isActive: role.isActive })
          .from(role)
          .where(inArray(role.roleId, ids))
      : [];
  return roleGrantError({ actorIsSuper: actor.isSuper, requestedRoleIds: ids, found });
}
