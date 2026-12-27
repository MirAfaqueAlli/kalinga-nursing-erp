import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ALL_PERMISSIONS } from "../permissions";
import {
  defaultPermissionsFor,
  isAdminOnlyPermission,
  isBuiltInRole,
  MODULE_TITLES,
  permissionLabel,
  roleChangeProblem,
  sameSet,
} from "../role-rules";

const all = new Set<string>(ALL_PERMISSIONS as readonly string[]);

describe("roleChangeProblem", () => {
  const base = {
    actorIsSuper: false,
    actorRoleNames: ["Principal"],
    actorPermissions: ["student.profile.view", "student.profile.edit", "core.role.edit"],
    roleName: "Office Staff",
    adding: ["student.profile.edit"],
  };
  it("allows giving permissions you have to a role you don't hold", () => {
    assert.equal(roleChangeProblem(base), null);
  });
  it("Super Admin may do anything", () => {
    assert.equal(roleChangeProblem({ ...base, actorIsSuper: true, roleName: "Principal", adding: ["core.user.edit"] }), null);
  });
  it("can't change your own role", () => {
    assert.match(roleChangeProblem({ ...base, roleName: "Principal" }) ?? "", /role you hold/);
  });
  it("can't give login or role management", () => {
    assert.match(roleChangeProblem({ ...base, adding: ["core.role.edit"] }) ?? "", /Super Admin/);
    assert.equal(isAdminOnlyPermission("core.user.add"), true);
    assert.equal(isAdminOnlyPermission("core.setting.edit"), false);
  });
  it("can't give what you don't have", () => {
    assert.match(roleChangeProblem({ ...base, adding: ["fees.payment.collect"] }) ?? "", /you have yourself/);
  });
});

describe("roles and labels", () => {
  it("built-in roles and their defaults", () => {
    assert.equal(isBuiltInRole("HOD"), true);
    assert.equal(isBuiltInRole("Warden"), false);
    assert.equal(isBuiltInRole("Clinical Coordinator"), false);
    assert.ok(defaultPermissionsFor("Faculty")?.length);
    assert.equal(defaultPermissionsFor("Clinical Coordinator"), null);
  });

  it("no payroll permissions remain", () => {
    assert.deepEqual([...all].filter((c) => c.includes("payroll")), []);
  });

  it("every permission module has a plain title", () => {
    const titled = new Set(MODULE_TITLES.map(([m]) => m));
    const firstSegments = new Set([...all].map((c) => c.split(".")[0]));
    assert.deepEqual([...firstSegments].filter((m) => !titled.has(m)), []);
  });

  it("labels drop internal names in brackets", () => {
    assert.equal(permissionLabel("x", "Rename departments one heads (department.head_user_id)"), "Rename departments one heads");
    assert.equal(permissionLabel("x", "View notices (all)"), "View notices (all)");
  });

  it("sameSet ignores order", () => {
    assert.equal(sameSet(["a", "b"], ["b", "a"]), true);
    assert.equal(sameSet(["a"], ["a", "b"]), false);
  });
});
