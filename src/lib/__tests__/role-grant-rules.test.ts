import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ROLE_NOT_ACTIVE, roleGrantError, SUPER_ROLE_RESERVED } from "../users/role-grant-rules";

const faculty = { roleId: 4, isSuper: 0, isActive: 1 };
const superAdmin = { roleId: 1, isSuper: 1, isActive: 1 };
const oldRole = { roleId: 9, isSuper: 0, isActive: 0 };

describe("roleGrantError", () => {
  it("lets anyone give an ordinary active role", () => {
    assert.equal(roleGrantError({ actorIsSuper: false, requestedRoleIds: [4], found: [faculty] }), null);
  });
  it("keeps super roles for super users", () => {
    assert.equal(
      roleGrantError({ actorIsSuper: false, requestedRoleIds: [4, 1], found: [faculty, superAdmin] }),
      SUPER_ROLE_RESERVED,
    );
    assert.equal(roleGrantError({ actorIsSuper: true, requestedRoleIds: [1], found: [superAdmin] }), null);
  });
  it("refuses unknown, inactive or no roles", () => {
    assert.equal(roleGrantError({ actorIsSuper: true, requestedRoleIds: [4, 77], found: [faculty] }), ROLE_NOT_ACTIVE);
    assert.equal(roleGrantError({ actorIsSuper: true, requestedRoleIds: [9], found: [oldRole] }), ROLE_NOT_ACTIVE);
    assert.equal(roleGrantError({ actorIsSuper: true, requestedRoleIds: [], found: [] }), ROLE_NOT_ACTIVE);
  });
});
