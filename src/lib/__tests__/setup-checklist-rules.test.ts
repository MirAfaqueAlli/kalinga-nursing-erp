import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  buildSetupChecklist,
  CHECKLIST_GROUPS,
  checklistProgress,
  type SetupFacts,
} from "../setup-checklist-rules";

const ready: SetupFacts = {
  today: "2026-12-22",
  institution: {
    name: "Kalinga Nursing College",
    address: "Patia, Bhubaneswar",
    phone: "0674 2725000",
    email: "office@knc.edu.in",
    councilRegNo: "OCNM/123",
    universityAffiliation: "Utkal University",
    logoUrl: "/uploads/logo.png",
  },
  principalName: "Dr. A. Mohanty",
  currentYear: { label: "2026-27", startDate: "2026-08-04", endDate: "2027-08-03" },
  activeDepartments: 6,
  programmes: [
    { programmeId: 1, name: "BSC Nursing", hasActiveBatch: true, hasCurriculum: true, hasFeeStructureThisYear: true },
  ],
  holidaysThisYear: 12,
  activeHospitals: 2,
  unlinkedStaffLogins: [],
  activeSuperAdmins: 2,
  appBaseUrl: "https://erp.knc.edu.in",
  email: { driver: "smtp", hostConfigured: true, lastStatus: "sent" },
};

const byId = (facts: SetupFacts) => new Map(buildSetupChecklist(facts).map((i) => [i.id, i]));

describe("buildSetupChecklist", () => {
  it("is all done for a fully set-up college", () => {
    const items = buildSetupChecklist(ready);
    const { done, total } = checklistProgress(items);
    assert.equal(done, total);
    assert.ok(items.every((i) => (CHECKLIST_GROUPS as readonly string[]).includes(i.group)));
    assert.equal(new Set(items.map((i) => i.id)).size, items.length);
  });

  it("gives every step short wording for the overview", () => {
    for (const item of buildSetupChecklist(ready)) {
      assert.ok(item.task.trim().length > 0, `${item.id} task`);
      assert.ok(item.label.trim().length > 0 && item.label.length <= 20, `${item.id} label`);
    }
    // The reason sits in `why`, so the shown fact stays short.
    const inst = byId({ ...ready, institution: { ...ready.institution!, phone: "" } }).get("institution")!;
    assert.equal(inst.detail, "Missing: phone.");
    assert.match(inst.why ?? "", /certificates/);
  });

  it("treats a one-letter affiliation as missing", () => {
    const item = byId({ ...ready, institution: { ...ready.institution!, universityAffiliation: "A", phone: "" } }).get("institution")!;
    assert.equal(item.status, "todo");
    assert.match(item.detail, /phone, university affiliation/);
  });

  it("flags an academic year that does not cover today", () => {
    const item = byId({ ...ready, today: "2027-09-01" }).get("academic-year")!;
    assert.equal(item.status, "warn");
    assert.equal(byId({ ...ready, currentYear: null }).get("academic-year")!.status, "todo");
    assert.equal(
      byId({ ...ready, currentYear: { label: "x", startDate: null, endDate: null } }).get("academic-year")!.status,
      "warn",
    );
  });

  it("names programmes missing a batch, curriculum or fees", () => {
    const facts = {
      ...ready,
      programmes: [
        ...ready.programmes,
        { programmeId: 2, name: "GNM", hasActiveBatch: false, hasCurriculum: false, hasFeeStructureThisYear: false },
      ],
    };
    const m = byId(facts);
    assert.match(m.get("batches")!.detail, /GNM/);
    assert.match(m.get("curriculum")!.detail, /GNM/);
    assert.match(m.get("fees")!.detail, /2026-27 fees for GNM/);
    assert.doesNotMatch(m.get("fees")!.detail, /BSC/);
  });

  it("warns about unlinked staff logins, a single Super Admin and localhost links", () => {
    const m = byId({ ...ready, unlinkedStaffLogins: ["mir", "principal"], activeSuperAdmins: 1, appBaseUrl: "http://localhost:3000" });
    assert.equal(m.get("staff-links")!.status, "warn");
    assert.match(m.get("staff-links")!.detail, /mir, principal/);
    assert.equal(m.get("super-admins")!.status, "warn");
    assert.equal(m.get("app-url")!.status, "warn");
  });

  it("reports the email state", () => {
    assert.equal(byId({ ...ready, email: { driver: "mock", hostConfigured: false, lastStatus: null } }).get("email")!.status, "todo");
    assert.equal(byId({ ...ready, email: { driver: "smtp", hostConfigured: true, lastStatus: "failed" } }).get("email")!.status, "warn");
    assert.equal(byId({ ...ready, email: { driver: "smtp", hostConfigured: false, lastStatus: "sent" } }).get("email")!.status, "todo");
  });

  it("asks for holidays and hospitals", () => {
    const m = byId({ ...ready, holidaysThisYear: 0, activeHospitals: 0, principalName: null });
    assert.equal(m.get("holidays")!.status, "warn");
    assert.equal(m.get("hospitals")!.status, "todo");
    assert.equal(m.get("principal")!.status, "todo");
  });
});
