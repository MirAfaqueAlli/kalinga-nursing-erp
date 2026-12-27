import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { ROLE_PERMISSIONS } from "../permissions";
import {
  allDeptsInScope,
  batchYearOfStudy,
  buildDepartmentScope,
  departmentFilterMatches,
  departmentFilterValue,
  parseDepartmentFilter,
  deptInScope,
  deptScopeHasAny,
  leaveDecisionError,
  staffLeaveApprovedStatus,
} from "../department-scope-rules";

describe("buildDepartmentScope", () => {
  it("every department with the any-permission", () => {
    const s = buildDepartmentScope({ hasAny: true, hasOwn: true, headedDeptIds: [6] });
    assert.equal(deptInScope(s, 3), true);
  });
  it("only headed departments with the department permission", () => {
    const s = buildDepartmentScope({ hasAny: false, hasOwn: true, headedDeptIds: [6, 8] });
    assert.equal(deptInScope(s, 6), true);
    assert.equal(deptInScope(s, 3), false);
    assert.equal(deptInScope(s, null), false);
    // Every department includes a record whose department is unknown.
    assert.equal(deptInScope(buildDepartmentScope({ hasAny: true, hasOwn: false, headedDeptIds: [] }), null), true);
  });
  it("nothing without either, or without a headed department", () => {
    assert.equal(deptScopeHasAny(buildDepartmentScope({ hasAny: false, hasOwn: false, headedDeptIds: [6] })), false);
    assert.equal(deptScopeHasAny(buildDepartmentScope({ hasAny: false, hasOwn: true, headedDeptIds: [] })), false);
  });
});

describe("leaveDecisionError", () => {
  const base = {
    status: "pending",
    isOwnLeave: false,
    isSuper: false,
    firstStageInScope: true,
    scopeAll: false,
    canPrincipal: false,
    deptHeadUserId: 55,
    actorUserId: 55,
  };
  it("a head decides first stage in their department", () => {
    assert.equal(leaveDecisionError(base), null);
  });
  it("a head cannot decide another department's leave, or a headless department's", () => {
    assert.match(leaveDecisionError({ ...base, firstStageInScope: false, deptHeadUserId: null }) ?? "", /departments you head/);
  });
  it("nobody decides their own leave, not even the Principal", () => {
    assert.match(leaveDecisionError({ ...base, isOwnLeave: true }) ?? "", /own leave/);
    assert.match(leaveDecisionError({ ...base, isOwnLeave: true, scopeAll: true, canPrincipal: true }) ?? "", /own leave/);
    assert.equal(leaveDecisionError({ ...base, isOwnLeave: true, isSuper: true }), null);
  });
  it("final sign-off needs Principal permission", () => {
    assert.match(leaveDecisionError({ ...base, status: "hod_approved" }) ?? "", /Principal/);
    assert.equal(leaveDecisionError({ ...base, status: "hod_approved", canPrincipal: true }), null);
  });
  it("an every-department approver who is not Principal defers to the department's head", () => {
    assert.match(leaveDecisionError({ ...base, scopeAll: true, actorUserId: 9 }) ?? "", /Department HOD/);
    assert.equal(leaveDecisionError({ ...base, scopeAll: true, actorUserId: 9, deptHeadUserId: null }), null);
    assert.equal(leaveDecisionError({ ...base, scopeAll: true, canPrincipal: true, actorUserId: 9 }), null);
  });
  it("refuses decided leave", () => {
    assert.match(leaveDecisionError({ ...base, status: "approved" }) ?? "", /'approved'/);
  });
});

describe("batchYearOfStudy", () => {
  it("counts from the batch's start year", () => {
    assert.equal(batchYearOfStudy(2026, "2026-08-04", 4), 1);
    assert.equal(batchYearOfStudy(2024, "2026-08-04", 4), 3);
  });
  it("is null outside the programme", () => {
    assert.equal(batchYearOfStudy(2020, "2026-08-04", 4), null);
    assert.equal(batchYearOfStudy(2027, "2026-08-04", 4), null);
  });
});

describe("parseDepartmentFilter", () => {
  it("defaults to the departments one heads", () => {
    const f = parseDepartmentFilter(undefined, [6, 8]);
    assert.equal(departmentFilterMatches(f, 6), true);
    assert.equal(departmentFilterMatches(f, 3), false);
    assert.equal(departmentFilterValue(f), "mine");
  });
  it("defaults to everything for someone heading nothing", () => {
    assert.equal(parseDepartmentFilter(undefined, []).kind, "all");
    assert.equal(parseDepartmentFilter("mine", []).kind, "all");
  });
  it("an explicit choice wins", () => {
    assert.equal(parseDepartmentFilter("", [6]).kind, "all");
    const one = parseDepartmentFilter("3", [6]);
    assert.equal(departmentFilterMatches(one, 3), true);
    assert.equal(departmentFilterMatches(one, 6), false);
    assert.equal(departmentFilterValue(one), "3");
  });
});

describe("allDeptsInScope", () => {
  const head = buildDepartmentScope({ hasAny: false, hasOwn: true, headedDeptIds: [6, 8] });
  it("needs every department to be one the head heads", () => {
    assert.equal(allDeptsInScope(head, [6, 8]), true);
    assert.equal(allDeptsInScope(head, [6, 3]), false);
    assert.equal(allDeptsInScope(head, [6, null]), false);
  });
  it("refuses a record in no department, unless the scope is every department", () => {
    assert.equal(allDeptsInScope(head, []), false);
    assert.equal(allDeptsInScope(buildDepartmentScope({ hasAny: true, hasOwn: false, headedDeptIds: [] }), []), true);
  });
});

describe("HOD role", () => {
  const hod = new Set<string>(ROLE_PERMISSIONS.HOD ?? []);
  const pairs: Array<[string, string]> = [
    ["core.department.edit", "core.department.edit.department"],
    ["curriculum.course.edit", "curriculum.course.department"],
    ["curriculum.curriculum.edit", "curriculum.curriculum.department"],
    ["staff.attendance.edit", "staff.attendance.edit.department"],
    ["attendance.warning.send", "attendance.warning.send.department"],
    ["hours.record.edit", "hours.record.edit.department"],
    ["internship.record.manage", "internship.record.department"],
  ];
  it("holds department versions instead of every-department rights", () => {
    for (const [any, own] of pairs) {
      assert.ok(!hod.has(any), any);
      assert.ok(hod.has(own), own);
    }
  });
  it("cannot add courses or curriculum college-wide, or edit the calendar", () => {
    for (const code of ["curriculum.course.add", "curriculum.curriculum.add", "academics.calendar.edit"]) {
      assert.ok(!hod.has(code), code);
    }
  });
  it("the Principal keeps the every-department rights", () => {
    const principal = new Set<string>(ROLE_PERMISSIONS.Principal ?? []);
    for (const [any] of pairs) assert.ok(principal.has(any), any);
  });
});

describe("staffLeaveApprovedStatus", () => {
  it("the Principal approves a long leave in one step", () => {
    assert.equal(staffLeaveApprovedStatus({ status: "pending", requiresPrincipal: true, actorIsFinal: true }), "approved");
  });
  it("an HOD's approval of a long leave waits for the Principal", () => {
    assert.equal(staffLeaveApprovedStatus({ status: "pending", requiresPrincipal: true, actorIsFinal: false }), "hod_approved");
    assert.equal(staffLeaveApprovedStatus({ status: "pending", requiresPrincipal: false, actorIsFinal: false }), "approved");
    assert.equal(staffLeaveApprovedStatus({ status: "hod_approved", requiresPrincipal: true, actorIsFinal: true }), "approved");
  });
});
