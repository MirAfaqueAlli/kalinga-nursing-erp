import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { DEFAULT_REQUIRED_DOCS, resolveRequiredDocs } from "@/lib/admission-rules";
import { buildProfileCheck, type ProfileCheckInput } from "@/lib/profile-check-rules";

const labels = {
  marksheet_10: "10th Marksheet",
  marksheet_12: "12th Marksheet",
  aadhaar: "Aadhaar Card",
  id_proof: "Government ID Proof",
};

const base: ProfileCheckInput = {
  hasPhoto: true,
  guardians: [{ name: "R. Das", phone: "+91 98765 43210" }],
  requirements: resolveRequiredDocs(DEFAULT_REQUIRED_DOCS, 1),
  docs: [
    { code: "marksheet_10", verified: true },
    { code: "marksheet_12", verified: true },
    { code: "aadhaar", verified: true },
  ],
  docLabels: labels,
};

const item = (c: ReturnType<typeof buildProfileCheck>, key: string) => c.items.find((i) => i.key === key)!;

describe("first-login profile check", () => {
  it("is complete when photo, guardian with phone and every document are verified", () => {
    const c = buildProfileCheck(base);
    assert.equal(c.complete, true);
    assert.equal(c.todoCount, 0);
    assert.equal(c.waitingCount, 0);
    assert.deepEqual(
      c.items.map((i) => i.key),
      ["photo", "guardian", "doc:marksheet_10", "doc:marksheet_12", "doc:aadhaar|id_proof"],
    );
  });

  it("a brand-new student has everything to do", () => {
    const c = buildProfileCheck({ ...base, hasPhoto: false, guardians: [], docs: [] });
    assert.equal(c.todoCount, 5);
    assert.equal(c.complete, false);
    assert.match(item(c, "guardian").detail, /Ask the office/);
  });

  it("a guardian without a usable phone number still needs the office", () => {
    for (const phone of [null, "", "12345"]) {
      const c = buildProfileCheck({ ...base, guardians: [{ name: "R. Das", phone }] });
      assert.equal(item(c, "guardian").state, "todo", String(phone));
      assert.match(item(c, "guardian").detail, /No phone number for R\. Das/);
    }
    const blankName = buildProfileCheck({ ...base, guardians: [{ name: "  ", phone: "9876543210" }] });
    assert.equal(item(blankName, "guardian").state, "todo");
  });

  it("any guardian with a phone is enough", () => {
    const c = buildProfileCheck({
      ...base,
      guardians: [
        { name: "A", phone: null },
        { name: "B", phone: "9876543210" },
      ],
    });
    assert.equal(item(c, "guardian").state, "done");
    assert.equal(item(c, "guardian").detail, "B");
  });

  it("an uploaded but unverified document is waiting, not to-do", () => {
    const c = buildProfileCheck({ ...base, docs: [{ code: "marksheet_10", verified: false }, ...base.docs.slice(1)] });
    assert.equal(item(c, "doc:marksheet_10").state, "waiting");
    assert.equal(c.todoCount, 0);
    assert.equal(c.waitingCount, 1);
    assert.equal(c.complete, false);
  });

  it("an either-or requirement is met by any one type and labelled with both", () => {
    const withId = buildProfileCheck({
      ...base,
      docs: [...base.docs.slice(0, 2), { code: "id_proof", verified: false }, { code: "aadhaar", verified: true }],
    });
    assert.equal(item(withId, "doc:aadhaar|id_proof").state, "done");
    const none = buildProfileCheck({ ...base, docs: base.docs.slice(0, 2) });
    const either = item(none, "doc:aadhaar|id_proof");
    assert.equal(either.state, "todo");
    assert.equal(either.label, "Aadhaar Card or Government ID Proof");
    assert.deepEqual(either.codes, ["aadhaar", "id_proof"]);
    assert.deepEqual(either.options, [
      { code: "aadhaar", label: "Aadhaar Card" },
      { code: "id_proof", label: "Government ID Proof" },
    ]);
  });

  it("ignores documents without a type code and unrelated types", () => {
    const c = buildProfileCheck({
      ...base,
      requirements: ["marksheet_10"],
      docs: [
        { code: null, verified: true },
        { code: "tc", verified: true },
      ],
    });
    assert.equal(item(c, "doc:marksheet_10").state, "todo");
  });

  it("no configured requirements means only photo and guardian are checked", () => {
    const c = buildProfileCheck({ ...base, requirements: [], docs: [] });
    assert.equal(c.items.length, 2);
    assert.equal(c.complete, true);
  });

  it("an unknown code is shown as the code", () => {
    const c = buildProfileCheck({ ...base, requirements: ["nursing_reg"], docs: [] });
    assert.equal(item(c, "doc:nursing_reg").label, "nursing_reg");
  });
});
