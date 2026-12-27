// Which roles a user may give when creating a login. Pure: no database access.
//
// Super roles bypass every permission check, so only a super user may give
// one. Inactive or unknown roles are refused.

export type GrantableRole = { roleId: number; isSuper: number; isActive: number };

export const ROLE_NOT_ACTIVE = "Choose roles that exist and are active.";
export const SUPER_ROLE_RESERVED = "Only a Super Admin can give a super administrator role.";

export function roleGrantError(params: {
  actorIsSuper: boolean;
  requestedRoleIds: readonly number[];
  found: readonly GrantableRole[];
}): string | null {
  const requested = new Set(params.requestedRoleIds);
  const found = params.found.filter((r) => requested.has(r.roleId));
  if (requested.size === 0 || found.length !== requested.size || found.some((r) => r.isActive !== 1)) {
    return ROLE_NOT_ACTIVE;
  }
  if (!params.actorIsSuper && found.some((r) => r.isSuper === 1)) return SUPER_ROLE_RESERVED;
  return null;
}
