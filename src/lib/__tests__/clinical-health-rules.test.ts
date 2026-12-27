import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SEED_MASTER_TYPES, SEED_SYSTEM_SETTINGS } from "../c1-defaults";
import {
  clearanceAsOf,
  clearanceProblem,
  evaluateClearance,
  healthRecordError,
  requirementFromMaster,
  toClearanceMode,
  validUntilFrom,
  type HealthRecordLite,
  type HealthRequirement,
} from "../clinical-health-rules";
import { canReadFile } from "../file-access-rules";
import { ALL_PERMISSIONS, ROLE_PERMISSIONS } from "../permissions";

const hepB: HealthRequirement = { valueId: 1, code: "hepatitis_b", label: "Hepatitis B", dosesRequired: 3, validMonths: null };
const fitness: HealthRequirement = { valueId: 2, code: "medical_fitness", label: "Fitness", dosesRequired: 1, validMonths: 12 };

const rec = (checkupTypeId: number, checkupDate: string | null, outcome = "satisfactory", validUntil: string | null = null): HealthRecordLite => ({
  checkupTypeId,
  checkupDate,
  outcome,
  validUntil,
});
const one = (req: HealthRequirement, records: HealthRecordLite[], asOf = "2027-01-04", until: string | null = "2027-01-16") => {
  const res = evaluateClearance([req], records, asOf, until);
  return { ...res, item: res.items[0] };
};

describe("clearance requirements", () => {
  const value = (extra: Record<string, unknown> | null) => ({ valueId: 9, code: "x", label: "X", extra });
  it("only counts types flagged clearance_required", () => {
    assert.equal(requirementFromMaster(value(null)), null);
    assert.equal(requirementFromMaster(value({ doses_required: 3 })), null);
    assert.equal(requirementFromMaster(value({ clearance_required: false })), null);
  });
  it("reads doses and validity, falling back on bad values", () => {
    const full = requirementFromMaster(value({ clearance_required: true, doses_required: "3", valid_months: 12 }));
    assert.deepEqual([full?.dosesRequired, full?.validMonths], [3, 12]);
    const bad = requirementFromMaster(value({ clearance_required: true, doses_required: 0, valid_months: "abc" }));
    assert.deepEqual([bad?.dosesRequired, bad?.validMonths], [1, null]);
  });
  it("blocks unless the setting says otherwise", () => {
    assert.equal(toClearanceMode("warn"), "warn");
    assert.equal(toClearanceMode(" OFF "), "off");
    assert.equal(toClearanceMode(undefined), "block");
    assert.equal(toClearanceMode("nonsense"), "block");
  });
});

describe("validity dates", () => {
  it("lasts until the day before the anniversary", () => {
    assert.equal(validUntilFrom("2026-01-15", 12), "2027-01-14");
    assert.equal(validUntilFrom("2026-11-10", 3), "2027-02-09");
    assert.equal(validUntilFrom("2026-01-01", 12), "2026-12-31");
  });
  it("clamps to short months", () => {
    assert.equal(validUntilFrom("2026-01-31", 1), "2026-02-27");
  });
  it("checks from the posting's first day, or today once it has begun", () => {
    assert.equal(clearanceAsOf("2027-01-04", "2026-12-21"), "2027-01-04");
    assert.equal(clearanceAsOf("2026-12-01", "2026-12-21"), "2026-12-21");
  });
});

describe("evaluateClearance", () => {
  it("clears everyone when nothing is required", () => {
    assert.equal(evaluateClearance([], [], "2027-01-04").cleared, true);
  });
  it("counts doses", () => {
    assert.equal(one(hepB, []).item.state, "missing");
    const two = one(hepB, [rec(1, "2026-01-01"), rec(1, "2026-02-01")]);
    assert.equal(two.item.state, "incomplete");
    assert.deepEqual(two.issues, ["Hepatitis B: 2 of 3 doses"]);
    const three = one(hepB, [rec(1, "2026-01-01"), rec(1, "2026-02-01"), rec(1, "2026-07-01")]);
    assert.equal(three.cleared, true);
    assert.equal(three.item.validUntil, null);
  });
  it("ignores other types, undated records and records after the check date", () => {
    assert.equal(one(fitness, [rec(1, "2026-12-01"), rec(2, null), rec(2, "2027-02-01")]).item.state, "missing");
  });
  it("expires records, and warns when one runs out during the posting", () => {
    const expired = one(fitness, [rec(2, "2025-12-01")]);
    assert.equal(expired.item.state, "expired");
    assert.deepEqual(expired.issues, ["Fitness: expired 30/11/2026"]);
    const expiring = one(fitness, [rec(2, "2026-01-11")]);
    assert.equal(expiring.item.state, "expiring");
    assert.equal(expiring.cleared, true);
    assert.deepEqual(expiring.warnings, ["Fitness expires on 10/01/2027, before the posting ends"]);
  });
  it("is still valid on its last day", () => {
    assert.equal(one(fitness, [rec(2, "2026-01-17")]).item.state, "cleared");
    assert.equal(one(fitness, [rec(2, "2026-01-05")], "2027-01-04", "2027-01-04").item.state, "cleared");
  });
  it("prefers the expiry printed on the certificate", () => {
    assert.equal(one(fitness, [rec(2, "2026-12-01", "satisfactory", "2026-12-31")]).item.state, "expired");
  });
  it("lets the latest record decide", () => {
    assert.equal(one(fitness, [rec(2, "2026-10-01"), rec(2, "2026-12-01", "unsatisfactory")]).item.state, "unsatisfactory");
    assert.equal(one(fitness, [rec(2, "2026-12-01", "unsatisfactory"), rec(2, "2026-12-10")]).cleared, true);
  });
  it("does not clear on a pending result, but keeps an earlier valid one", () => {
    assert.equal(one(fitness, [rec(2, "2026-12-10", "pending")]).item.state, "pending");
    assert.equal(one(fitness, [rec(2, "2026-10-01"), rec(2, "2026-12-10", "pending")]).cleared, true);
  });
  it("names the student and every problem", () => {
    const res = evaluateClearance([hepB, fitness], [rec(1, "2026-01-01")], "2027-01-04");
    assert.equal(
      clearanceProblem("Asha", res.issues),
      "Asha is not health-cleared — Hepatitis B: 1 of 3 doses; Fitness: not recorded.",
    );
  });
});

describe("recording", () => {
  const base = { checkupDate: "2026-12-01", outcome: "satisfactory", validUntil: null, todayIso: "2026-12-21", dateRequired: true };
  it("accepts a dated record", () => assert.equal(healthRecordError(base), null));
  it("refuses bad dates and outcomes", () => {
    assert.match(healthRecordError({ ...base, checkupDate: "2026-12-22" })!, /future/);
    assert.match(healthRecordError({ ...base, checkupDate: null })!, /date/);
    assert.equal(healthRecordError({ ...base, checkupDate: null, dateRequired: false }), null);
    assert.match(healthRecordError({ ...base, validUntil: "2026-11-30" })!, /before/);
    assert.match(healthRecordError({ ...base, validUntil: "soon", checkupDate: null, dateRequired: false })!, /valid until/i);
    assert.match(healthRecordError({ ...base, outcome: "maybe" })!, /outcome/);
  });
});

describe("clearance grants, files and defaults", () => {
  const perms = (role: string) => new Set<string>(ROLE_PERMISSIONS[role] ?? []);
  it("registers the permissions and keeps overrides with HOD and above", () => {
    for (const code of ["clinical.health.view", "clinical.health.record", "clinical.health.override"]) {
      assert.ok((ALL_PERMISSIONS as readonly string[]).includes(code), code);
    }
    for (const role of ["HOD", "Principal", "Vice-Principal"]) assert.ok(perms(role).has("clinical.health.override"), role);
    assert.ok(perms("Office Staff").has("clinical.health.view"));
    assert.ok(!perms("Office Staff").has("clinical.health.override"));
    // Every student's vaccinations are not for teachers (the user, 2026-12-27).
    for (const role of ["Faculty", "Clinical Instructor"]) {
      assert.ok(![...perms(role)].some((c) => c.startsWith("clinical.health")), role);
    }
    assert.ok(![...perms("Student")].some((c) => c.startsWith("clinical.health")));
  });
  it("opens certificates to clearance staff through the record only", () => {
    const reader = { userId: 5, isSuper: false, permissions: ["clinical.health.view"] };
    assert.ok(canReadFile(reader, "health-reports", [{ kind: "student_health", ownerUserId: 77 }]));
    assert.ok(!canReadFile(reader, "health-reports", []));
    assert.ok(!canReadFile(reader, "health-reports", [{ kind: "application_draft", ownerUserId: null }]));
  });
  it("ships three required types and a blocking default", () => {
    const type = SEED_MASTER_TYPES.find((t) => t.code === "checkup_type")!;
    const required = type.values
      .map((v, i) => requirementFromMaster({ valueId: i, code: v.code, label: v.label, extra: (v as { extra?: Record<string, unknown> }).extra ?? null }))
      .filter((r) => r !== null);
    assert.deepEqual(required.map((r) => r.code), ["hepatitis_b", "tetanus", "medical_fitness"]);
    assert.equal(SEED_SYSTEM_SETTINGS.find((s) => s.key === "clinical.health_clearance_mode")?.value, "block");
  });
});
