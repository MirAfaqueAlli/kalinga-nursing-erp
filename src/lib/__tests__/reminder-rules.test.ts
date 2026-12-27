import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { SEED_MESSAGE_TEMPLATES } from "../c1-defaults";
import { renderTemplate } from "../messaging/template";
import {
  isOverdueNow,
  itemsToName,
  reminderSince,
  reminderTargets,
  reminderVariables,
  ruleDue,
  ruleWords,
  whenText,
  whoWords,
  type DueItem,
} from "../reminder-rules";

const RULES = [-7, -3, 0, 3, 15].map((daysOffset) => ({ daysOffset }));
const fires = (due: string, since: string, today: string) => ruleDue(RULES, due, since, today)?.daysOffset ?? null;

describe("automatic reminders", () => {
  it("go on their day", () => {
    assert.equal(fires("2026-12-22", "2026-12-24", "2026-12-25"), 3);
    assert.equal(fires("2026-12-22", "2026-12-25", "2026-12-26"), null);
    assert.equal(fires("2026-12-28", "2026-12-24", "2026-12-25"), -3);
    assert.equal(fires("2026-12-25", "2026-12-24", "2026-12-25"), 0);
  });
  it("catch up a missed day, with one reminder only", () => {
    // Off on the 25th and 26th: "3 days late" of the 25th goes on the 27th.
    assert.equal(fires("2026-12-22", "2026-12-24", "2026-12-27"), 3);
    // Off for ten days: "3 days before", "on the day" and "3 days after" were all missed.
    assert.equal(fires("2026-12-20", "2026-12-15", "2026-12-25"), 3);
  });
  it("on the first day only that day counts, and very old days are left out", () => {
    assert.equal(reminderSince(null, "2026-12-25"), "2026-12-24");
    assert.equal(reminderSince("2026-12-20", "2026-12-25"), "2026-12-20");
    assert.equal(reminderSince("2026-06-01", "2026-12-25"), "2026-12-11");
  });
  it("no rule, no reminder", () => {
    assert.equal(ruleDue([], "2026-12-25", "2026-12-24", "2026-12-25"), null);
  });
  it("are named in plain words", () => {
    assert.deepEqual([-1, 0, 15].map(ruleWords), ["1 day before the last date", "On the last date", "15 days after the last date"]);
    assert.equal(whoWords(["student", "guardian_primary"]), "Student and main guardian");
    assert.equal(whoWords(["guardian_all"]), "All guardians");
    assert.deepEqual(["2026-12-24", "2026-12-25", "2027-01-01"].map((d) => whenText(d, "2026-12-25")), ["1 day late", "today", "in 7 days"]);
  });
});

const item = (installmentId: number, dueDate: string, amountPaise: number, label = `GNM, 1st year, instalment ${installmentId}`): DueItem => ({
  installmentId,
  enrollmentId: 1,
  label,
  dueDate,
  amountPaise,
});

describe("what a reminder names", () => {
  const items = [item(3, "2027-03-01", 100), item(1, "2026-10-01", 100), item(2, "2026-12-28", 100)];
  const ids = (list: DueItem[]) => list.map((x) => x.installmentId);
  it("everything overdue, and what the reminder is for", () => {
    assert.deepEqual(ids(itemsToName(items, "2026-12-25", new Set([2]))), [1, 2]);
    assert.deepEqual(ids(itemsToName(items, "2026-12-25")), [1]);
  });
  it("by hand with nothing overdue: what comes next", () => {
    assert.deepEqual(ids(itemsToName(items.slice(0, 1).concat(items.slice(2)), "2026-12-25")), [2]);
    assert.deepEqual(itemsToName([], "2026-12-25"), []);
    assert.equal(isOverdueNow([items[2]], "2026-12-25"), false);
    assert.equal(isOverdueNow([items[2]], "2026-12-28"), false);
    assert.equal(isOverdueNow([items[2]], "2026-12-29"), true);
  });
});

describe("who gets a reminder", () => {
  const student = { name: "Asha", email: "asha@x.in", phone: null };
  const mother = { name: "Mina", relation: "Mother", phone: "99", email: "mina@x.in", isPrimary: false };
  const father = { name: "Ravi", relation: "Father", phone: "98", email: "ASHA@x.in ", isPrimary: true };
  const names = (p: Partial<Parameters<typeof reminderTargets>[0]>) =>
    reminderTargets({ student, guardians: [mother, father], channels: ["email"], types: ["student", "guardian_primary"], ...p }).map((x) => x.name);
  it("sends to each address once", () => {
    assert.deepEqual(names({}), ["Asha"]);
    assert.deepEqual(names({ types: ["student", "guardian_all"] }), ["Asha", "Mina"]);
  });
  it("without a main guardian takes the first", () => {
    assert.deepEqual(names({ guardians: [mother] }), ["Asha", "Mina"]);
    assert.deepEqual(names({ guardians: [] }), ["Asha"]);
  });
  it("leaves out who has no address", () => {
    assert.deepEqual(names({ student: { ...student, email: " " }, guardians: [] }), []);
    assert.deepEqual(names({ channels: ["sms"] }), ["Ravi"]);
  });
});

describe("the text", () => {
  it("names each thing to pay, with every placeholder filled", () => {
    const vars = reminderVariables({
      institutionName: "KNC",
      recipientName: "Ravi",
      student: { name: "Asha", admissionNo: "A-1", rollNo: null, programmeName: "GNM", yearNo: 1 },
      items: [item(2, "2026-12-22", 350000), item(9, "2026-12-26", 50050, "Uniform")],
      totalDuePaise: 4100000,
      today: "2026-12-25",
      appBaseUrl: "http://localhost:3000",
    });
    for (const t of SEED_MESSAGE_TEMPLATES.filter((x) => x.code.startsWith("fee_reminder"))) {
      const text = `${renderTemplate(t.subject ?? "", vars)}\n${renderTemplate(t.body, vars)}`;
      assert.doesNotMatch(text, /\{\{|undefined|localhost/);
      if (t.channel === "email") {
        assert.match(text, /- GNM, 1st year, instalment 2: ₹3,500, last date 22\/12\/2026 \(3 days late\)\n- Uniform: ₹500\.50, last date 26\/12\/2026 \(in 1 day\)/);
        assert.match(text, /To pay: ₹4,000\.50/);
      }
    }
  });
});
