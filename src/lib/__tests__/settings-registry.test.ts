import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SEED_SYSTEM_SETTINGS } from "../c1-defaults";
import {
  SETTINGS,
  SETTING_GROUPS,
  buildRequiredDocs,
  getSettingDef,
  parseSettingInput,
  patternError,
  requiredDocChoices,
  type SettingDef,
} from "../settings-registry";

const form = (fields: Record<string, string>) => (name: string) => fields[name] ?? null;
const def = (key: string): SettingDef => {
  const d = getSettingDef(key);
  assert.ok(d, `missing ${key}`);
  return d;
};

describe("settings registry", () => {
  it("has unique keys, each in a known group", () => {
    const keys = SETTINGS.map((s) => s.key);
    assert.equal(new Set(keys).size, keys.length);
    const groups = new Set(SETTING_GROUPS.map((g) => g.id));
    for (const s of SETTINGS) assert.ok(groups.has(s.group), s.key);
  });

  it("covers every seeded setting except the ones edited on Fee rules", () => {
    const known = new Set(SETTINGS.map((s) => s.key));
    const missing = SEED_SYSTEM_SETTINGS.map((s) => s.key).filter(
      (k) => !known.has(k) && k !== "fees.due_day_of_month",
    );
    assert.deepEqual(missing, []);
  });

  it("seeded number formats pass their own check", () => {
    for (const s of SEED_SYSTEM_SETTINGS) {
      const d = getSettingDef(s.key);
      if (d?.kind !== "pattern") continue;
      assert.equal(patternError(String(s.value), d.tokens), null, s.key);
    }
  });
});

describe("parseSettingInput", () => {
  it("numbers: limits and whole numbers", () => {
    const d = def("attendance.min_percentage_theory");
    assert.deepEqual(parseSettingInput(d, form({ value: "80" })), { ok: true, value: 80 });
    assert.equal(parseSettingInput(d, form({ value: "101" })).ok, false);
    assert.equal(parseSettingInput(d, form({ value: "" })).ok, false);
    assert.equal(parseSettingInput(d, form({ value: "abc" })).ok, false);
    const hours = def("attendance.lock_after_hours");
    assert.equal(parseSettingInput(hours, form({ value: "2.5" })).ok, false);
  });

  it("booleans accept only true/false", () => {
    const d = def("attendance.count_leave_as_present");
    assert.deepEqual(parseSettingInput(d, form({ value: "false" })), { ok: true, value: false });
    assert.equal(parseSettingInput(d, form({ value: "yes" })).ok, false);
  });

  it("selects accept only listed options", () => {
    const d = def("clinical.health_clearance_mode");
    assert.deepEqual(parseSettingInput(d, form({ value: "warn" })), { ok: true, value: "warn" });
    assert.equal(parseSettingInput(d, form({ value: "maybe" })).ok, false);
  });

  it("time and url", () => {
    assert.deepEqual(parseSettingInput(def("academics.half_day_split_time"), form({ value: "13:00" })), {
      ok: true,
      value: "13:00",
    });
    assert.equal(parseSettingInput(def("academics.half_day_split_time"), form({ value: "25:00" })).ok, false);
    assert.deepEqual(parseSettingInput(def("auth.app_base_url"), form({ value: "https://erp.example.in/" })), {
      ok: true,
      value: "https://erp.example.in",
    });
    assert.equal(parseSettingInput(def("auth.app_base_url"), form({ value: "erp.example.in" })).ok, false);
  });

  it("loan rules for students and staff", () => {
    const d = def("library.loan_rules");
    const good = {
      "student.maxBooks": "2",
      "student.loanDays": "14",
      "student.maxRenewals": "1",
      "staff.maxBooks": "5",
      "staff.loanDays": "30",
      "staff.maxRenewals": "0",
    };
    assert.deepEqual(parseSettingInput(d, form(good)), {
      ok: true,
      value: {
        student: { maxBooks: 2, loanDays: 14, maxRenewals: 1 },
        staff: { maxBooks: 5, loanDays: 30, maxRenewals: 0 },
      },
    });
    const noDays = parseSettingInput(d, form({ ...good, "student.loanDays": "" }));
    assert.ok(noDays.ok);
    assert.equal((noDays.value as { student: { loanDays: number | null } }).student.loanDays, null);
    for (const x of ["0", "2.5", "a", "400"]) assert.equal(parseSettingInput(d, form({ ...good, "student.loanDays": x })).ok, false, x);
    assert.equal(parseSettingInput(d, form({ ...good, "staff.maxBooks": "0" })).ok, false);
  });

  it("member types from checkboxes", () => {
    const d = def("library.fine_member_types");
    assert.deepEqual(parseSettingInput(d, form({ "type.student": "on" })), { ok: true, value: ["student"] });
    assert.deepEqual(parseSettingInput(d, form({})), { ok: true, value: [] });
  });

  it("refuses settings saved elsewhere", () => {
    assert.equal(parseSettingInput(def("fees.first_due_rule"), form({ value: "x" })).ok, false);
    assert.equal(parseSettingInput(def("admissions.required_documents_by_programme"), form({})).ok, false);
  });
});

describe("patternError", () => {
  const tokens = ["{YEAR}", "{YY}", "{PROG}"];
  it("accepts a good format", () => {
    assert.equal(patternError("KNC-{YEAR}-{SEQ4}", tokens), null);
  });
  it("needs {SEQ}", () => {
    assert.match(patternError("KNC-{YEAR}", tokens) ?? "", /SEQ/);
  });
  it("refuses unknown tokens and odd characters", () => {
    assert.match(patternError("{AY}-{SEQ4}", tokens) ?? "", /not understood/);
    assert.ok(patternError("KNC {SEQ4}", tokens));
    assert.ok(patternError("", tokens));
  });
});

describe("required documents", () => {
  const config = {
    default: ["photo", "marksheet_12", ["aadhaar", "voter_id"]],
    "3": ["photo"],
  };
  it("reads a scope into choices", () => {
    assert.deepEqual(requiredDocChoices(config, "default"), {
      photo: "required",
      marksheet_12: "required",
      aadhaar: "any",
      voter_id: "any",
    });
    assert.deepEqual(requiredDocChoices(config, "3"), { photo: "required" });
    assert.equal(requiredDocChoices(config, "9"), null);
    assert.equal(requiredDocChoices(null, "default"), null);
  });
  it("round-trips through buildRequiredDocs", () => {
    const choices = requiredDocChoices(config, "default") ?? {};
    assert.deepEqual(buildRequiredDocs(choices), config.default);
  });
  it("a lone 'any one of' becomes required; none is dropped", () => {
    assert.deepEqual(buildRequiredDocs({ photo: "required", aadhaar: "any", tc: "none" }), ["photo", "aadhaar"]);
  });
});

describe("a number that may stay empty", () => {
  it("is saved empty, and still checked when filled", () => {
    const d = getSettingDef("grievances.answer_days")!;
    assert.deepEqual(parseSettingInput(d, () => ""), { ok: true, value: "" });
    assert.deepEqual(parseSettingInput(d, () => "15"), { ok: true, value: 15 });
    assert.equal(parseSettingInput(d, () => "0").ok, false);
  });
});
