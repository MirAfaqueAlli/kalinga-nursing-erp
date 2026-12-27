import assert from "node:assert/strict";
import test from "node:test";

import { hasAnyPermission, hasPermission, resolvePermissionCode } from "../auth/can";
import { getRegisteredPermissions, registerPermissions } from "../permissions";

test("hasPermission grants everything to isSuper and restricts others", () => {
  const superUser = { isSuper: true, permissions: [] };
  const staffUser = { isSuper: false, permissions: ["core.master.view"] };

  assert.equal(hasPermission(superUser, "anything.at.all"), true);
  assert.equal(hasPermission(staffUser, "core.master.view"), true);
  assert.equal(hasPermission(staffUser, "core.master.edit"), false);
  assert.equal(hasPermission(null, "core.master.view"), false);

  assert.equal(hasAnyPermission(staffUser, ["core.master.edit", "core.master.view"]), true);
  assert.equal(hasAnyPermission(staffUser, ["core.setting.edit"]), false);
});

test("reconciles C2 structure.* aliases to canonical core/student/staff codes", () => {
  const userWithCore = {
    isSuper: false,
    permissions: [
      "core.institution.view",
      "core.programme.add",
      "student.batch.add",
      "staff.designation.deactivate",
    ],
  };

  assert.equal(resolvePermissionCode("structure.institution.view"), "core.institution.view");
  assert.equal(resolvePermissionCode("structure.programme.create"), "core.programme.add");
  assert.equal(hasPermission(userWithCore, "structure.institution.view"), true);
  assert.equal(hasPermission(userWithCore, "structure.programme.create"), true);
  assert.equal(hasPermission(userWithCore, "structure.batch.create"), true);
  assert.equal(hasPermission(userWithCore, "structure.designation.deactivate"), true);
  assert.equal(hasPermission(userWithCore, "structure.batch.edit"), false);
});

test("registerPermissions adds module permissions dynamically", () => {
  registerPermissions([
    {
      code: "testmod.sample.view",
      module: "testmod",
      description: "Test permission",
    },
  ]);
  const found = getRegisteredPermissions().find((p) => p.code === "testmod.sample.view");
  assert.ok(found);
  assert.equal(found.module, "testmod");
  assert.equal(found.description, "Test permission");
});
