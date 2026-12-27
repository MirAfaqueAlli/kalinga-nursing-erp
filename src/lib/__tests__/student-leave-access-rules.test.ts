import assert from "node:assert/strict";
import { test } from "node:test";

import {
  canCancelLeaveRequest,
  canSeeLeaveRequest,
  checkLeaveDecision,
  isBatchLeaveOwner,
  studentLeaveApprovedStatus,
  type LeaveActor,
} from "../student-leave-access-rules";

const teacher = (over: Partial<LeaveActor> = {}): LeaveActor => ({
  userId: 10,
  staffId: 3,
  isSuper: false,
  canApprove: true,
  canPrincipal: false,
  canCancelAny: false,
  canViewAll: false,
  ...over,
});

const coordinatedByMe = { coordinatorStaffId: 3, deptHeadUserId: 55 };
const coordinatedByOther = { coordinatorStaffId: 24, deptHeadUserId: 55 };
const noCoordinator = { coordinatorStaffId: null, deptHeadUserId: 55 };
const noOneAtAll = { coordinatorStaffId: null, deptHeadUserId: null };

test("batch coordinator owns the batch's leave requests", () => {
  assert.equal(isBatchLeaveOwner(teacher(), coordinatedByMe), true);
  assert.equal(isBatchLeaveOwner(teacher(), coordinatedByOther), false);
});

test("department head owns a batch only while it has no coordinator", () => {
  const hod = teacher({ userId: 55, staffId: 40 });
  assert.equal(isBatchLeaveOwner(hod, noCoordinator), true);
  assert.equal(isBatchLeaveOwner(hod, coordinatedByOther), false);
});

test("a teacher without a staff record owns nothing", () => {
  assert.equal(isBatchLeaveOwner(teacher({ staffId: null }), coordinatedByMe), false);
});

test("queue: teachers see only their batches; office and principal see all", () => {
  assert.equal(canSeeLeaveRequest(teacher(), coordinatedByMe), true);
  assert.equal(canSeeLeaveRequest(teacher(), coordinatedByOther), false);
  assert.equal(canSeeLeaveRequest(teacher(), noCoordinator), false);
  assert.equal(canSeeLeaveRequest(teacher({ canViewAll: true }), coordinatedByOther), true);
  assert.equal(canSeeLeaveRequest(teacher({ canPrincipal: true }), noOneAtAll), true);
  assert.equal(canSeeLeaveRequest(teacher({ isSuper: true }), noOneAtAll), true);
});

test("queue: department head sees every batch of the department, coordinated or not", () => {
  const hod = teacher({ userId: 55, staffId: 40 });
  assert.equal(canSeeLeaveRequest(hod, coordinatedByOther), true);
  assert.equal(canSeeLeaveRequest(hod, noCoordinator), true);
});

test("decide pending: only the coordinator, not another teacher", () => {
  assert.deepEqual(checkLeaveDecision(teacher(), coordinatedByMe, "pending"), { ok: true });
  const other = checkLeaveDecision(teacher(), coordinatedByOther, "pending");
  assert.equal(other.ok, false);
  assert.match(other.ok ? "" : other.reason, /Coordinator or the Principal/);
});

test("decide pending: a department head cannot overrule an assigned coordinator", () => {
  const hod = teacher({ userId: 55, staffId: 40 });
  assert.equal(checkLeaveDecision(hod, coordinatedByOther, "pending").ok, false);
});

test("decide pending with no coordinator: department head yes, other teachers no", () => {
  const hod = teacher({ userId: 55, staffId: 40 });
  assert.equal(checkLeaveDecision(hod, noCoordinator, "pending").ok, true);
  const res = checkLeaveDecision(teacher(), noCoordinator, "pending");
  assert.equal(res.ok, false);
  assert.match(res.ok ? "" : res.reason, /no Coordinator yet/);
  assert.equal(checkLeaveDecision(teacher(), noOneAtAll, "pending").ok, false);
});

test("decide: viewing everything does not grant deciding", () => {
  const office = teacher({ canApprove: false, canViewAll: true, canCancelAny: true });
  assert.equal(checkLeaveDecision(office, noOneAtAll, "pending").ok, false);
});

test("decide: an owner without the approve permission cannot decide", () => {
  assert.equal(checkLeaveDecision(teacher({ canApprove: false }), coordinatedByMe, "pending").ok, false);
});

test("decide second step: principal level only", () => {
  assert.equal(checkLeaveDecision(teacher(), coordinatedByMe, "coordinator_approved").ok, false);
  assert.equal(
    checkLeaveDecision(teacher({ canPrincipal: true }), noOneAtAll, "coordinator_approved").ok,
    true,
  );
  assert.equal(
    checkLeaveDecision(teacher({ isSuper: true }), noOneAtAll, "coordinator_approved").ok,
    true,
  );
});

test("decide: finished requests cannot be decided by anyone", () => {
  for (const status of ["approved", "rejected", "cancelled"]) {
    const res = checkLeaveDecision(teacher({ isSuper: true }), coordinatedByMe, status);
    assert.equal(res.ok, false);
    assert.match(res.ok ? "" : res.reason, new RegExp(status));
  }
});

test("cancel: student, office, principal, or the batch's coordinator", () => {
  assert.equal(canCancelLeaveRequest(teacher({ canApprove: false }), noOneAtAll, true), true);
  assert.equal(canCancelLeaveRequest(teacher({ canCancelAny: true }), coordinatedByOther, false), true);
  assert.equal(canCancelLeaveRequest(teacher({ canPrincipal: true }), coordinatedByOther, false), true);
  assert.equal(canCancelLeaveRequest(teacher(), coordinatedByMe, false), true);
  assert.equal(canCancelLeaveRequest(teacher(), coordinatedByOther, false), false);
  assert.equal(canCancelLeaveRequest(teacher(), noCoordinator, false), false);
});

test("a long leave goes to the Principal after the coordinator, and the Principal approves in one step", () => {
  const long = { status: "pending", requiresPrincipal: true };
  assert.equal(studentLeaveApprovedStatus(teacher(), long), "coordinator_approved");
  assert.equal(studentLeaveApprovedStatus(teacher({ canPrincipal: true }), long), "approved");
  assert.equal(studentLeaveApprovedStatus(teacher({ isSuper: true }), long), "approved");
  assert.equal(
    studentLeaveApprovedStatus(teacher({ canPrincipal: true }), { ...long, status: "coordinator_approved" }),
    "approved",
  );
  assert.equal(studentLeaveApprovedStatus(teacher(), { status: "pending", requiresPrincipal: false }), "approved");
});
