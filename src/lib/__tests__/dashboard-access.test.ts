import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  DASHBOARD_SECTION_PERMISSIONS,
  QUICK_ACTIONS,
  getDashboardAccess,
  isExamDesk,
  isOfficeDesk,
  hasStaffOverview,
  quickActionsFor,
} from "../dashboard-access";
import { ALL_PERMISSIONS, ROLE_PERMISSIONS } from "../permissions";

function roleUser(roleName: string) {
  return { isSuper: false, permissions: [...(ROLE_PERMISSIONS[roleName] ?? [])] };
}

describe("dashboard access", () => {
  it("a student sees no institution-wide section", () => {
    const access = getDashboardAccess(roleUser("Student"));
    for (const [section, visible] of Object.entries(access)) {
      assert.equal(visible, false, section);
    }
    assert.equal(hasStaffOverview(access), false);
  });

  it("a student gets only their own shortcuts", () => {
    const actions = quickActionsFor(roleUser("Student"));
    assert.ok(actions.length > 0);
    assert.ok(actions.every((a) => a.self), actions.map((a) => a.href).join(", "));
    assert.ok(actions.some((a) => a.href === "/fees/my"));
  });

  it("Super Admin sees every section but no student shortcuts", () => {
    const admin = { isSuper: true, permissions: [...ALL_PERMISSIONS] };
    const access = getDashboardAccess(admin);
    assert.ok(Object.values(access).every(Boolean));
    assert.ok(quickActionsFor(admin).every((a) => !a.self));
  });

  it("finance and audit follow their permissions", () => {
    const accountant = getDashboardAccess(roleUser("Accountant"));
    assert.equal(accountant.finance, true);
    assert.equal(accountant.audit, false);
    assert.equal(accountant.staffLeave, false);

    const faculty = getDashboardAccess(roleUser("Faculty"));
    assert.equal(faculty.finance, false);
    assert.equal(faculty.audit, false);
    assert.equal(faculty.attendanceWatch, true);
  });

  it("office roles get their everyday shortcuts first, not setup pages", () => {
    const accountant = quickActionsFor(roleUser("Accountant")).map((a) => a.href);
    assert.ok(accountant.includes("/fees/counter"), accountant.join(", "));
    const admin = quickActionsFor({ isSuper: true, permissions: [...ALL_PERMISSIONS] }).map((a) => a.href);
    assert.equal(admin[0], "/admissions/applications/new");
    assert.ok(!admin.includes("/core/departments") && !admin.includes("/core/programmes"));
  });

  it("to-do counts follow their permissions", () => {
    const faculty = getDashboardAccess(roleUser("Faculty"));
    assert.equal(faculty.outbox, false);
    assert.equal(faculty.setup, false);
    assert.equal(faculty.admissions, false);
    const accountant = getDashboardAccess(roleUser("Accountant"));
    assert.equal(accountant.certificates, false);
  });

  it("Principal sees the full overview, less the admin's setup and unsent emails", () => {
    const access = getDashboardAccess(roleUser("Principal"));
    const off = Object.entries(access).filter(([, on]) => !on).map(([k]) => k);
    assert.deepEqual(off.sort(), ["outbox", "setup"]);
  });

  it("offers the Principal decisions, not office work, and the office the other way round", () => {
    const hrefs = (role: string) => quickActionsFor(roleUser(role)).map((a) => a.href);
    const principal = hrefs("Principal");
    for (const h of ["/students/leave", "/exams", "/grievances/all"]) assert.ok(principal.includes(h), h);
    for (const h of ["/admissions/applications/new", "/attendance/classes"]) assert.ok(!principal.includes(h), h);
    assert.ok(hrefs("Office Staff").includes("/admissions/applications/new"));
    assert.ok(hrefs("Faculty").includes("/attendance/classes"));
    assert.ok(!hrefs("Exam Cell").includes("/exams"));
  });

  it("gives the office its own work, without class and exam figures", () => {
    const office = getDashboardAccess(roleUser("Office Staff"));
    assert.ok(isOfficeDesk(roleUser("Office Staff")));
    for (const on of ["admissions", "institution"] as const) assert.equal(office[on], true, on);
    for (const off of ["attendanceWatch", "exams", "clinicalToday", "finance"] as const) assert.equal(office[off], false, off);
    for (const role of ["Principal", "Vice-Principal", "Faculty", "Accountant", "Exam Cell"]) assert.ok(!isOfficeDesk(roleUser(role)), role);
  });

  it("gives the exam office its exams, without attendance figures", () => {
    const access = getDashboardAccess(roleUser("Exam Cell"));
    assert.ok(isExamDesk(roleUser("Exam Cell")));
    assert.equal(access.exams, true);
    assert.equal(access.attendanceWatch, false);
    for (const role of ["Principal", "Faculty", "Office Staff", "Accountant"]) assert.ok(!isExamDesk(roleUser(role)), role);
    assert.ok(!quickActionsFor(roleUser("Exam Cell")).some((a) => a.href === "/exams/marks"));
    assert.ok(quickActionsFor(roleUser("Faculty")).some((a) => a.href === "/exams/marks"));
  });

  it("only names registered permission codes", () => {
    const known = new Set<string>(ALL_PERMISSIONS);
    const used = [
      ...Object.values(DASHBOARD_SECTION_PERMISSIONS).flat(),
      ...QUICK_ACTIONS.flatMap((a) => a.permissions),
    ];
    for (const code of used) assert.ok(known.has(code), `unknown permission ${code}`);
  });
});
