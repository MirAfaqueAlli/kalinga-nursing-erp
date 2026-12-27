import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { addressText, changeLines, mobileNo, readAddress, readContact, refusedReason, refusedRemark } from "../contact-change-rules";
import { studentShortcuts } from "../dashboard-access";
import { ROLE_PERMISSIONS } from "../permissions";
import { buildProfileCheck } from "../profile-check-rules";
import { ownStudentLeaveCancelError } from "../student-leave-access-rules";

const now = { phone: "9876543210", email: "asha@example.com" };
const typed = { line1: "12 Main Road", village: "Bari", postOffice: "Bari", district: "Khordha", state: "Odisha", pin: "751001" };

describe("a new phone or email", () => {
  it("reads a mobile number as people write it", () => {
    assert.equal(mobileNo("+91 98765 43210"), "9876543210");
    assert.equal(mobileNo("098765-43210"), "9876543210");
    assert.equal(mobileNo("12345"), null);
    assert.equal(mobileNo("1234567890"), null);
  });
  it("sends only what is different", () => {
    assert.deepEqual(readContact({ phone: "+91 9876543210", email: "new@example.com" }, now), { phone: null, email: "new@example.com" });
    assert.deepEqual(readContact({ phone: "9000000001", email: "" }, now), { phone: "9000000001", email: null });
  });
  it("refuses nothing new, half a number and half an email", () => {
    assert.ok("error" in readContact({ phone: "9876543210", email: "ASHA@example.com" }, now));
    assert.ok("error" in readContact({ phone: "98765", email: "" }, now));
    for (const email of ["asha", "a@b", "a b@example.com", "a@example.com,b@example.com"]) assert.ok("error" in readContact({ phone: "", email }, now), email);
  });
});

describe("a new address", () => {
  it("is read whole, and only when it differs", () => {
    const next = readAddress(typed, null);
    assert.ok(!("error" in next));
    assert.equal(addressText(next as never), "12 Main Road, Bari, Bari, Khordha, Odisha, 751001");
    assert.ok("error" in readAddress(typed, next as never));
  });
  it("needs a place, state, district and PIN", () => {
    for (const x of [{ line1: "", village: "" }, { district: "" }, { state: "" }, { pin: "0123" }]) assert.ok("error" in readAddress({ ...typed, ...x }, null), JSON.stringify(x));
  });
  it("shows the office the old beside the new", () => {
    const none = { line1: null, village: null, postOffice: null, district: null, state: null, pin: null };
    assert.deepEqual(changeLines({ kind: "contact", phone: "9000000001", email: null, ...none }, { ...now, address: null }), [{ label: "Phone", from: "9876543210", to: "9000000001" }]);
    assert.deepEqual(changeLines({ kind: "address", phone: null, email: null, ...typed }, { ...now, address: null })[0].from, null);
  });
});

describe("a document the office refused", () => {
  const check = (docs: Array<{ code: string; verified: boolean }>) =>
    buildProfileCheck({ hasPhoto: true, guardians: [{ name: "Ravi", phone: "9876543210" }], requirements: ["marksheet_10"], docs, docLabels: {}, refused: { marksheet_10: "Not readable" } }).items[2];
  it("is asked for again with the reason, until a new one is there", () => {
    assert.equal(refusedReason(refusedRemark("Not readable")), "Not readable");
    assert.equal(refusedReason("From the school"), null);
    assert.deepEqual([check([]).state, check([]).detail], ["todo", "Not accepted: Not readable"]);
    assert.equal(check([{ code: "marksheet_10", verified: false }]).state, "waiting");
  });
});

describe("a student's own leave", () => {
  const error = (status: string, fromDate: string) => ownStudentLeaveCancelError({ status, fromDate, today: "2026-12-27" });
  it("is cancelled until the day before it starts", () => {
    for (const status of ["pending", "coordinator_approved", "approved"]) {
      assert.equal(error(status, "2026-12-28"), null);
      assert.match(error(status, "2026-12-27") ?? "", /already started/);
      assert.match(error(status, "2026-12-01") ?? "", /already started/);
    }
    assert.match(error("cancelled", "2026-12-28") ?? "", /already cancelled/);
  });
});

describe("what a student is offered", () => {
  const user = { userId: 7, isSuper: false, permissions: [...ROLE_PERMISSIONS.Student] };
  it("has only their own pages", () => assert.deepEqual(user.permissions, ["student.self.view"]));
  it("leaves out clinical and training until there is something", () => {
    const hrefs = (clinical: boolean, training: boolean) => studentShortcuts(user, { clinical, training }).map((x) => x.href);
    assert.ok(!hrefs(false, false).some((x) => x === "/clinical/my" || x === "/training/my"));
    assert.ok(hrefs(true, true).includes("/clinical/my") && hrefs(true, true).includes("/training/my"));
    assert.ok(!hrefs(true, true).includes("/fees/my"));
  });
});
