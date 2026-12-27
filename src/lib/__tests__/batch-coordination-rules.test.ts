import assert from "node:assert/strict";
import { test } from "node:test";

import {
  batchInScope,
  buildBatchScope,
  NOT_YOUR_BATCH,
  NOT_YOUR_BATCH_OR_DEPARTMENT,
  notYourBatchMessage,
  scopeHasAny,
} from "../batch-coordination-rules";

test("the every-batch permission covers all batches", () => {
  const scope = buildBatchScope({ hasAny: true, hasOwn: false, staffId: null, coordinatedBatchIds: [] });
  assert.ok(batchInScope(scope, 35));
  assert.ok(scopeHasAny(scope));
  assert.ok(!batchInScope(scope, null));
});

test("a coordinator covers only the batches they coordinate", () => {
  const scope = buildBatchScope({ hasAny: false, hasOwn: true, staffId: 3, coordinatedBatchIds: [35] });
  assert.ok(batchInScope(scope, 35));
  assert.ok(!batchInScope(scope, 36));
  assert.ok(scopeHasAny(scope));
});

test("coordinating a batch without the permission gives nothing", () => {
  const scope = buildBatchScope({ hasAny: false, hasOwn: false, staffId: 3, coordinatedBatchIds: [35] });
  assert.ok(!batchInScope(scope, 35));
  assert.ok(!scopeHasAny(scope));
});

test("the permission without a staff record or a batch gives nothing", () => {
  assert.ok(!scopeHasAny(buildBatchScope({ hasAny: false, hasOwn: true, staffId: null, coordinatedBatchIds: [35] })));
  assert.ok(!scopeHasAny(buildBatchScope({ hasAny: false, hasOwn: true, staffId: 3, coordinatedBatchIds: [] })));
});

test("a department head covers their departments' batches, plus any they coordinate", () => {
  const scope = buildBatchScope({
    hasAny: false,
    hasOwn: true,
    staffId: 3,
    coordinatedBatchIds: [35],
    hasDepartment: true,
    departmentBatchIds: [40, 41],
  });
  for (const id of [35, 40, 41]) assert.ok(batchInScope(scope, id), String(id));
  assert.ok(!batchInScope(scope, 50));
  assert.equal(notYourBatchMessage(scope), NOT_YOUR_BATCH_OR_DEPARTMENT);
});

test("the department permission works without a staff record, and only with it", () => {
  const head = buildBatchScope({
    hasAny: false,
    hasOwn: false,
    staffId: null,
    coordinatedBatchIds: [],
    hasDepartment: true,
    departmentBatchIds: [40],
  });
  assert.ok(batchInScope(head, 40));
  const notHead = buildBatchScope({
    hasAny: false,
    hasOwn: true,
    staffId: 3,
    coordinatedBatchIds: [35],
    hasDepartment: false,
    departmentBatchIds: [40],
  });
  assert.ok(!batchInScope(notHead, 40));
  assert.equal(notYourBatchMessage(notHead), NOT_YOUR_BATCH);
});
