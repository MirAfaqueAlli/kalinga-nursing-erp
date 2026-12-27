import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  AUDIT_AREAS,
  auditChanges,
  auditEntityHref,
  changesAsText,
  describeAuditAction,
  entityLabel,
  fieldLabel,
  istDateToDbTime,
} from "../audit-view-rules";

describe("audit entries in plain English", () => {
  it("names well-known actions", () => {
    assert.equal(describeAuditAction("auth.login_failed", "user_account"), "Failed sign-in (wrong password)");
    assert.equal(describeAuditAction("fees.payment.create", "payment"), "Recorded a fee payment");
  });
  it("builds the rest from the verb and the record", () => {
    assert.equal(describeAuditAction("master_value.update", "master_value"), "Changed dropdown value");
    assert.equal(describeAuditAction("department.deactivate", "department"), "Switched off department");
    assert.equal(describeAuditAction("create", "syllabus_unit"), "Added syllabus unit");
    assert.equal(describeAuditAction("exams.paper.add_missing", "exam_schedule"), "Add missing · exam schedule");
    assert.equal(entityLabel("user_account"), "login");
  });
  it("links records that have a page", () => {
    assert.equal(auditEntityHref("student", "12"), "/students/directory/12");
    assert.equal(auditEntityHref("receipt", "3"), "/fees/receipts/3");
    assert.equal(auditEntityHref("role", "3"), null);
    assert.equal(auditEntityHref("student", null), null);
  });
  it("gives every area a label and something to match", () => {
    const ids = new Set<string>();
    for (const a of AUDIT_AREAS) {
      assert.ok(a.label && (a.actionPrefixes.length || a.entities.length), a.id);
      assert.ok(!ids.has(a.id));
      ids.add(a.id);
    }
  });
});

describe("changes field by field", () => {
  it("lists only what changed when both sides exist", () => {
    const c = auditChanges({ label: "A", sortOrder: 10, extra: null }, { label: "B", sortOrder: 10, extra: { fee: 5 } });
    assert.deepEqual(c, [
      { field: "Label", before: "A", after: "B" },
      { field: "Extra", before: "—", after: '{"fee":5}' },
    ]);
    assert.equal(changesAsText(c), 'Label: A → B; Extra: — → {"fee":5}');
  });
  it("lists every field of a new record, with readable values", () => {
    const c = auditChanges(null, { isActive: true, roleIds: [3, 4], note: "" });
    assert.deepEqual(c, [
      { field: "Is active", before: null, after: "Yes" },
      { field: "Role IDs", before: null, after: "3, 4" },
      { field: "Note", before: null, after: "—" },
    ]);
    assert.equal(changesAsText(c), "Is active: Yes; Role IDs: 3, 4; Note: —");
  });
  it("handles plain values, JSON text and nothing at all", () => {
    assert.deepEqual(auditChanges(1, 0), [{ field: "Value", before: "1", after: "0" }]);
    assert.deepEqual(auditChanges(null, '{"a":1}'), [{ field: "A", before: null, after: "1" }]);
    assert.deepEqual(auditChanges(null, null), []);
    assert.equal(fieldLabel("password_reset_token"), "Password reset token");
  });
});

describe("date filters", () => {
  it("turns an India date into the database clock's time", () => {
    assert.equal(istDateToDbTime("2026-12-22", "start", 330), "2026-12-22 00:00:00");
    assert.equal(istDateToDbTime("2026-12-22", "end", 330), "2026-12-22 23:59:59");
    assert.equal(istDateToDbTime("2026-12-22", "start", 0), "2026-12-21 18:30:00");
    assert.equal(istDateToDbTime("bad", "start", 0), null);
  });
});
