import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  addDraftItem,
  cleanDraftItem,
  diffFields,
  parseDraft,
  removeDraftItem,
} from "../application-draft";

describe("parseDraft", () => {
  it("accepts objects and JSON strings, ignores junk", () => {
    assert.deepEqual(parseDraft('{"guardians":[{"name":"A"}]}').guardians, [{ name: "A" }]);
    assert.deepEqual(parseDraft("not json"), {});
    assert.deepEqual(parseDraft([1, 2]), {});
    assert.equal(parseDraft({ health: "x" }).health, undefined);
  });
});

describe("cleanDraftItem", () => {
  it("validates each kind", () => {
    assert.ok("error" in cleanDraftItem("guardians", { name: " " }));
    assert.ok("error" in cleanDraftItem("addresses", { pin: "12345" }));
    assert.ok("error" in cleanDraftItem("previousEducation", { schoolName: "X", marksObtained: "510", marksTotal: "500" }));
    assert.ok("error" in cleanDraftItem("health", { checkupTypeId: "3" }));
    const ok = cleanDraftItem("health", { checkupTypeId: "3", checkupDate: "2026-07-01", result: "Fit" });
    assert.deepEqual("item" in ok ? ok.item : null, {
      checkupTypeId: "3",
      checkupDate: "2026-07-01",
      result: "Fit",
      remarks: undefined,
      fileUrl: undefined,
    });
  });
});

describe("guardian primary flag", () => {
  it("first guardian becomes primary; a new primary replaces the old", () => {
    let d = addDraftItem({}, "guardians", { name: "Father" });
    assert.equal(d.guardians?.[0].isPrimary, true);
    d = addDraftItem(d, "guardians", { name: "Mother", isPrimary: true });
    assert.deepEqual(d.guardians?.map((g) => g.isPrimary), [false, true]);
    const r = removeDraftItem(d, "guardians", 1);
    assert.deepEqual(r?.guardians?.map((g) => [g.name, g.isPrimary]), [["Father", true]]);
  });
  it("rejects a bad index", () => {
    assert.equal(removeDraftItem({ addresses: [] }, "addresses", 0), null);
  });
});

describe("diffFields", () => {
  it("returns only changed keys", () => {
    const before: Record<string, unknown> = { name: "A", phone: null, score: "80.00" };
    const d = diffFields(before, { name: "A", phone: "98", score: "80.00" });
    assert.deepEqual(d, { oldValue: { phone: null }, newValue: { phone: "98" } });
  });
});
