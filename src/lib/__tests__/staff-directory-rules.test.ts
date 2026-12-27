import assert from "node:assert/strict";
import { test } from "node:test";

import {
  changedFields,
  designationGroup,
  matchesStaffFilters,
  readStaffFilters,
  staffDatesError,
  staffPhotoFromForm,
  staffQuery,
  isTeachingPost,
  staffTypeForGroup,
  type StaffRowForFilter,
  usualRoleName,
} from "../staff-directory-rules";

const row: StaffRowForFilter = {
  name: "Asha Sample",
  employeeCode: "KNC-07",
  email: "asha@example.com",
  phone: "9000000000",
  staffType: "teaching",
  designationId: 8,
  designationTitle: "Tutor",
  deptId: 6,
  userId: null,
  status: "active",
};

test("no status in the address means active staff, and links keep the filters", () => {
  assert.equal(readStaffFilters({}).status, "active");
  assert.equal(readStaffFilters({ status: "all" }).status, "");
  const f = readStaffFilters({ q: " Asha ", type: "teaching", designationId: "8", login: "none", status: "inactive" });
  assert.deepEqual(readStaffFilters(Object.fromEntries(new URLSearchParams(staffQuery(f)).entries())), f);
  assert.equal(staffQuery(readStaffFilters({})), "");
  assert.equal(staffQuery(readStaffFilters({}), { page: 2 }), "?page=2");
  assert.equal(readStaffFilters({ designationId: "x", deptId: "-1", login: "yes" }).designationId, 0);
});

test("search looks at name, code, phone, email and designation", () => {
  for (const q of ["asha", "knc-07", "90000", "EXAMPLE.com", "tutor"]) {
    assert.ok(matchesStaffFilters(row, readStaffFilters({ q })), q);
  }
  assert.ok(!matchesStaffFilters(row, readStaffFilters({ q: "nobody" })));
});

test("the dropdowns narrow the list", () => {
  assert.ok(matchesStaffFilters(row, readStaffFilters({ type: "teaching", designationId: "8", deptId: "6", login: "none" })));
  assert.ok(!matchesStaffFilters(row, readStaffFilters({ type: "admin" })));
  assert.ok(!matchesStaffFilters(row, readStaffFilters({ designationId: "3" })));
  assert.ok(!matchesStaffFilters({ ...row, userId: 5 }, readStaffFilters({ login: "none" })));
});

test("dates must be real, adult and in order", () => {
  const today = "2026-12-23";
  assert.equal(staffDatesError(null, null, today), null);
  assert.equal(staffDatesError("1990-02-28", "2020-07-01", today), null);
  assert.match(staffDatesError("1990-02-30", null, today) ?? "", /real date of birth/);
  assert.match(staffDatesError(null, "2026-13-01", today) ?? "", /real joining date/);
  assert.match(staffDatesError("2015-01-01", null, today) ?? "", /at least 18/);
  assert.match(staffDatesError("1990-01-01", "2005-01-01", today) ?? "", /before turning 18/);
  assert.match(staffDatesError("0206-06-29", null, today) ?? "", /year of birth/);
  assert.match(staffDatesError(null, "0202-06-29", today) ?? "", /year of joining/);
  assert.equal(staffDatesError("2008-12-23", null, today), null);
});

test("teachers start with the Faculty role, office staff with none", () => {
  assert.equal(usualRoleName("teaching"), "Faculty");
  assert.equal(usualRoleName("clinical_instructor"), "Clinical Instructor");
  assert.equal(usualRoleName("admin"), null);
  // The post says more than the staff type.
  assert.equal(usualRoleName("non_teaching", "Accountant"), "Accountant");
  assert.equal(usualRoleName("teaching", " librarian "), "Librarian");
  assert.equal(usualRoleName("non_teaching", "Clerk"), "Office Staff");
  assert.equal(usualRoleName("teaching", "Lecturer"), "Faculty");
});

test("only a photo from the staff photo folder is taken", () => {
  assert.equal(staffPhotoFromForm("/api/files/staff-photos/1-a.jpg"), "/api/files/staff-photos/1-a.jpg");
  assert.equal(staffPhotoFromForm(""), null);
  assert.equal(staffPhotoFromForm(null), undefined);
  for (const bad of ["https://x.example/a.jpg", "/api/files/qualifications/a.pdf", "/api/files/staff-photos/../x", "javascript:1"]) {
    assert.equal(staffPhotoFromForm(bad), undefined, bad);
  }
});

test("the audit lists only what changed, and empty is the same as missing", () => {
  const c = changedFields({ name: "A", phone: null, email: "a@x" }, { name: "A", phone: undefined, email: null });
  assert.deepEqual(c, { old: { email: "a@x" }, now: { email: null }, any: true });
  assert.equal(changedFields({ name: "A" }, { name: "A" }).any, false);
});

test("the council filter keeps only registrations to renew", () => {
  const f = readStaffFilters({ council: "due" });
  assert.equal(staffQuery(f), "?council=due");
  assert.ok(!matchesStaffFilters(row, f));
  assert.ok(matchesStaffFilters({ ...row, councilDue: "over" }, f));
});

test("designation groups are listed in order; older free text comes last", () => {
  assert.deepEqual(designationGroup("leadership"), { order: 0, label: "Leadership" });
  assert.deepEqual(designationGroup("Non_Teaching"), { order: 3, label: "Non-teaching" });
  assert.deepEqual(designationGroup("Hostel"), { order: 4, label: "Hostel" });
  assert.equal(designationGroup(null).label, "No group");
  assert.equal(staffTypeForGroup("clinical"), "clinical_instructor");
  assert.equal(staffTypeForGroup("non_teaching"), "non_teaching");
  assert.equal(staffTypeForGroup("leadership"), null);
  assert.deepEqual(["leadership", "non_teaching", "teaching", "clinical", null].map(isTeachingPost), [false, false, true, true, true]);
});
