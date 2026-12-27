import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SEED_MASTER_TYPES, SEED_MESSAGE_TEMPLATES } from "../c1-defaults";
import {
  TEMPLATES,
  TEMPLATE_GROUPS,
  checkTemplate,
  getTemplateDef,
  templateLabel,
} from "../template-registry";

describe("template registry", () => {
  it("has unique codes, each in a known group", () => {
    const codes = TEMPLATES.map((t) => t.code);
    assert.equal(new Set(codes).size, codes.length);
    const groups = new Set(TEMPLATE_GROUPS.map((g) => g.id));
    for (const t of TEMPLATES) assert.ok(groups.has(t.group), t.code);
  });

  it("every default template is listed, and every listed one has a default", () => {
    const listed = new Set(TEMPLATES.map((t) => t.code));
    const seeded = new Set(SEED_MESSAGE_TEMPLATES.map((t) => t.code));
    assert.deepEqual([...seeded].filter((c) => !listed.has(c)), []);
    assert.deepEqual([...listed].filter((c) => !seeded.has(c)), []);
  });

  it("default wording uses only known placeholders and keeps the required ones", () => {
    for (const seed of SEED_MESSAGE_TEMPLATES) {
      const def = getTemplateDef(seed.code);
      const check = checkTemplate(def, seed.subject ?? "", seed.body);
      assert.deepEqual(check, { missing: [], unknown: [] }, seed.code);
      for (const r of def?.required ?? []) assert.ok(def?.placeholders.includes(r), `${seed.code}: ${r}`);
    }
  });

  it("channels match: SMS defaults are SMS, certificates are kept as email rows", () => {
    for (const seed of SEED_MESSAGE_TEMPLATES) {
      const def = getTemplateDef(seed.code);
      assert.equal(seed.channel === "sms", def?.kind === "sms", seed.code);
      assert.equal(seed.code.startsWith("cert_template_"), def?.kind === "certificate", seed.code);
    }
  });

  it("every certificate type has its wording", () => {
    const certTypes = SEED_MASTER_TYPES.find((m) => m.code === "cert_type")?.values ?? [];
    assert.ok(certTypes.length > 0);
    for (const v of certTypes) assert.ok(getTemplateDef(`cert_template_${v.code}`), v.code);
  });

  it("login templates are always on and need their link or password", () => {
    assert.equal(getTemplateDef("user_credentials")?.alwaysOn, true);
    assert.equal(getTemplateDef("password_reset")?.alwaysOn, true);
    assert.deepEqual(
      checkTemplate(getTemplateDef("password_reset"), "Reset", "Hello {{name}}").missing,
      ["reset_url"],
    );
  });

  it("checkTemplate flags misspelt placeholders", () => {
    const check = checkTemplate(getTemplateDef("fee_receipt_issued"), "{{institution_name}}", "Receipt {{reciept_no}}");
    assert.deepEqual(check, { missing: [], unknown: ["reciept_no"] });
    assert.deepEqual(checkTemplate(undefined, "", "{{anything}}"), { missing: [], unknown: [] });
  });

  it("plain names, with a readable fallback", () => {
    assert.equal(templateLabel("password_reset"), "Password reset link");
    assert.equal(templateLabel("some_old_code"), "Some old code");
  });
});

describe("fee reminder templates", () => {
  it("nobody is told to pay online, or sent to a page to pay", () => {
    for (const t of SEED_MESSAGE_TEMPLATES.filter((x) => x.code.startsWith("fee_reminder"))) {
      assert.doesNotMatch(t.body, /online|pay_url|action_url/i);
    }
  });
});
