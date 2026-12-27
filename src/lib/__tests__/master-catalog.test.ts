import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  docCodesNeededForAdmission,
  DEFAULT_REQUIRED_DOCS,
} from "../admission-rules";
import { SEED_MASTER_TYPES } from "../c1-defaults";
import {
  buildMasterExtra,
  codeFromLabel,
  describeMasterFields,
  groupMasterTypes,
  MASTER_CATALOG,
  planMasterMove,
  readMasterFields,
} from "../master-catalog";
import { isLockedMasterValue } from "../master-locks";

const form = (o: Record<string, string>) => (name: string) => o[name] ?? null;

describe("master catalog", () => {
  it("describes every seeded list in plain words, with no technical keys", () => {
    for (const t of SEED_MASTER_TYPES) {
      const info = MASTER_CATALOG[t.code];
      assert.ok(info, `${t.code} has no catalog entry`);
      assert.ok(info.description.length > 10);
      assert.doesNotMatch(info.description, /extra\.|_/, t.code);
    }
  });

  it("gives a field for every setting the seeded values carry (except unused ones)", () => {
    const unused = new Set(["document_type.sensitive"]);
    for (const t of SEED_MASTER_TYPES) {
      const keys = new Set(
        (MASTER_CATALOG[t.code]?.fields ?? []).map((f) => f.key),
      );
      for (const v of t.values) {
        for (const k of Object.keys(v.extra ?? {})) {
          if (unused.has(`${t.code}.${k}`)) continue;
          assert.ok(keys.has(k), `${t.code}.${k} has no field`);
        }
      }
    }
  });

  it("groups lists by area in a fixed order", () => {
    const g = groupMasterTypes([
      { code: "payment_mode", name: "Payment Modes" },
      { code: "religion", name: "Religions" },
      { code: "blood_group", name: "Blood Groups" },
      { code: "mystery", name: "Mystery" },
    ]);
    assert.deepEqual(
      g.map((x) => [x.group, x.types.map((t) => t.code)]),
      [
        ["Admissions & student records", ["blood_group", "religion"]],
        ["Fees", ["payment_mode"]],
        ["Other", ["mystery"]],
      ],
    );
  });
});

describe("master value settings", () => {
  it("reads current settings, falling back to the app's defaults", () => {
    assert.deepEqual(readMasterFields("clinical_work_type", null), {
      requires_file: true,
      max_marks: "",
    });
    assert.deepEqual(readMasterFields("clinical_shift", { hours: 12 }), {
      hours: "12",
    });
    assert.deepEqual(
      readMasterFields("attendance_session_type", { category: "Practical" }),
      {
        category: "practical",
      },
    );
  });

  it("saves ticked and unticked boxes, numbers and choices", () => {
    const r = buildMasterExtra(
      "attendance_status",
      form({ x_counts_as_present: "1" }),
      { counts_as_present: false },
    );
    assert.deepEqual(r, {
      extra: { counts_as_present: true, is_leave: false, is_on_duty: false },
    });
    assert.deepEqual(
      buildMasterExtra("clinical_shift", form({ x_hours: "7.5" }), null),
      { extra: { hours: 7.5 } },
    );
  });

  it("a blank fee removes it (free) and keeps settings the page doesn't know", () => {
    assert.deepEqual(
      buildMasterExtra("reevaluation_type", form({ x_fee: "" }), { fee: 500 }),
      { extra: null },
    );
    assert.deepEqual(
      buildMasterExtra("document_type", form({}), { sensitive: true }),
      {
        extra: { sensitive: true },
      },
    );
    assert.deepEqual(buildMasterExtra("religion", form({}), null), {
      extra: null,
    });
  });

  it("refuses numbers out of range or not whole", () => {
    const h = buildMasterExtra("clinical_shift", form({ x_hours: "30" }), null);
    assert.ok("error" in h && /between 0.5 and 24/.test(h.error));
    const r = buildMasterExtra(
      "reevaluation_type",
      form({ x_fee: "10.5" }),
      null,
    );
    assert.ok("error" in r && /whole number/.test(r.error));
    const c = buildMasterExtra(
      "attendance_session_type",
      form({ x_category: "lunch" }),
      null,
    );
    assert.ok("error" in c);
  });

  it("summarises settings for read-only viewers", () => {
    assert.deepEqual(describeMasterFields("reevaluation_type", null), ["Free"]);
    assert.deepEqual(describeMasterFields("reevaluation_type", { fee: 300 }), [
      "Fee ₹300",
    ]);
    assert.deepEqual(describeMasterFields("clinical_shift", { hours: 6 }), [
      "Shift length 6 h",
    ]);
    assert.deepEqual(
      describeMasterFields("checkup_type", {
        clearance_required: true,
        doses_required: 3,
      }),
      ["Needed before clinical postings", "Doses needed 3"],
    );
  });
});

describe("value codes from labels", () => {
  it("makes a tidy, unique code", () => {
    assert.equal(
      codeFromLabel("Hepatitis B vaccination"),
      "hepatitis_b_vaccination",
    );
    assert.equal(
      codeFromLabel("  Re-totalling (paper) "),
      "re_totalling_paper",
    );
    assert.equal(codeFromLabel("A+"), "a_pos");
    assert.equal(codeFromLabel("AB-"), "ab_neg");
    assert.equal(
      codeFromLabel("Passport", ["passport", "passport_2"]),
      "passport_3",
    );
    assert.equal(codeFromLabel("!!!"), "value");
  });
});

describe("values that can't be hidden", () => {
  it("locks the values the admission form, import and re-evaluation rely on", () => {
    assert.equal(isLockedMasterValue("address_type", "permanent"), true);
    assert.equal(isLockedMasterValue("address_type", "current"), false);
    assert.equal(isLockedMasterValue("level", "10th"), true);
    assert.equal(isLockedMasterValue("level", "12th"), true);
    assert.equal(isLockedMasterValue("document_type", "aadhaar"), true);
    assert.equal(isLockedMasterValue("reevaluation_type", "retotalling"), true);
  });

  it("protects documents admission needs, and the last option of a group", () => {
    const all = ["marksheet_10", "marksheet_12", "aadhaar", "id_proof", "tc"];
    assert.deepEqual(
      [...docCodesNeededForAdmission(DEFAULT_REQUIRED_DOCS, all)].sort(),
      ["marksheet_10", "marksheet_12"],
    );
    const noIdProof = all.filter((c) => c !== "id_proof");
    assert.ok(
      docCodesNeededForAdmission(DEFAULT_REQUIRED_DOCS, noIdProof).has(
        "aadhaar",
      ),
    );
    assert.ok(
      docCodesNeededForAdmission({ default: [], "24": ["tc"] }, all).has("tc"),
    );
    assert.equal(docCodesNeededForAdmission(null, all).size, 0);
  });
});

describe("planMasterMove", () => {
  const list = [
    { valueId: 1, sortOrder: 10 },
    { valueId: 2, sortOrder: 20 },
    { valueId: 3, sortOrder: 30 },
  ];
  it("swaps positions with the neighbour", () => {
    assert.deepEqual(planMasterMove(list, 2, "up"), [
      { valueId: 2, from: 20, to: 10 },
      { valueId: 1, from: 10, to: 20 },
    ]);
    assert.deepEqual(planMasterMove(list, 2, "down"), [
      { valueId: 2, from: 20, to: 30 },
      { valueId: 3, from: 30, to: 20 },
    ]);
  });
  it("does nothing at the ends or for an unknown value", () => {
    assert.deepEqual(planMasterMove(list, 1, "up"), []);
    assert.deepEqual(planMasterMove(list, 3, "down"), []);
    assert.deepEqual(planMasterMove(list, 9, "up"), []);
  });
  it("renumbers when positions tie", () => {
    const tied = [
      { valueId: 1, sortOrder: 0 },
      { valueId: 2, sortOrder: 0 },
      { valueId: 3, sortOrder: 0 },
    ];
    assert.deepEqual(planMasterMove(tied, 3, "up"), [
      { valueId: 1, from: 0, to: 10 },
      { valueId: 3, from: 0, to: 20 },
      { valueId: 2, from: 0, to: 30 },
    ]);
  });
});
