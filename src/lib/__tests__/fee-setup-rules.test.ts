import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { calculateApplicableLateFine } from "../billing-math";
import { computeInstallmentDueDates } from "../fee-calc";
import { billChange, feeTotals, fineText, firstDueText, readDueSettings, readFeeLines, readFine, readPlan, sameFee, showInstalments, totalsText, type DueSettings, type FeeType } from "../fee-setup-rules";

const types: FeeType[] = [
  { headId: 1, name: "Tuition Fee", appliesTo: "all" },
  { headId: 5, name: "Hostel Fee", appliesTo: "hostellers" },
  { headId: 7, name: "Caution Deposit", appliesTo: "all" },
];
const form = (values: Record<string, string>) => (name: string) => values[name] ?? "";

describe("the amounts of a fee", () => {
  it("are read, and empty ones left out", () => {
    const r = readFeeLines(form({ "amount-1": "75,000", "amount-5": " ", "amount-7": "₹2000.50", "first-7": "1" }), types);
    assert.deepEqual(r, { lines: [{ headId: 1, amount: 75000, first: false }, { headId: 7, amount: 2000.5, first: true }] });
  });
  it("must be amounts, and somebody must have something to pay", () => {
    const wrong = (v: Record<string, string>) => {
      const r = readFeeLines(form(v), types);
      return "error" in r ? r.error : null;
    };
    assert.match(wrong({ "amount-1": "-5" })!, /Tuition Fee/);
    assert.match(wrong({ "amount-1": "abc" })!, /Tuition Fee/);
    assert.match(wrong({})!, /at least one/);
    assert.match(wrong({ "amount-1": "0", "amount-5": "0.00" })!, /at least one/);
    assert.match(wrong({ "amount-5": "20000" })!, /^Day students/);
  });
  it("add up for a day and a hostel student", () => {
    const lines = [{ headId: 1, amount: 60000.1, first: false }, { headId: 5, amount: 20000.2, first: false }];
    assert.deepEqual(feeTotals(lines, types), { day: 60000.1, hostel: 80000.3 });
    assert.equal(totalsText({ day: 100, hostel: 100 }), "₹100");
    assert.match(totalsText({ day: 100, hostel: 200 }), /Day student ₹100, hostel student ₹200/);
  });
  it("are the same in any order", () => {
    const a = [{ headId: 1, amount: 10, first: false }, { headId: 7, amount: 5, first: true }];
    assert.equal(sameFee(a, [a[1], a[0]]), true);
    assert.equal(sameFee(a, [a[0], { ...a[1], first: false }]), false);
  });
});

describe("a change for everybody", () => {
  it("shows old and new bills, and who paid more already", () => {
    const r = billChange(
      [
        { hostel: false, fees: 62000, total: 62000, paid: 10000 },
        { hostel: false, fees: 60000, total: 60500, paid: 57000 },
        { hostel: true, fees: 82000, total: 82000, paid: 82000 },
      ],
      { day: 56000, hostel: 90000 },
    );
    assert.equal(r.students, 3);
    assert.deepEqual(r.groups, [
      { label: "Day students", students: 2, from: 60000, to: 62000, next: 56000 },
      { label: "Hostel students", students: 1, from: 82000, to: 82000, next: 90000 },
    ]);
    // 57,000 paid of 56,000 + 500 for something else.
    assert.equal(r.over, 1);
  });
});

describe("last dates", () => {
  const year = { startDate: "2026-08-04", endDate: "2027-08-03" };
  const due: DueSettings = { rule: { mode: "admission_plus_days", offsetDays: 15 }, day: 10 };
  const dates = (today: string, count: number, months: number, d = due) =>
    showInstalments({ lines: [{ headId: 1, amount: 100, first: false }], types, hostel: false, plan: { name: "", count, months }, due: d, year, today }).map((x) => x.due);

  it("keep the plan's months while they fit into the year", () => {
    assert.deepEqual(dates("2026-08-10", 4, 3), ["2026-08-25", "2026-11-10", "2027-02-10", "2027-05-10"]);
  });
  it("come closer together for a bill given late", () => {
    assert.deepEqual(dates("2026-12-26", 4, 3), ["2027-01-10", "2027-03-10", "2027-05-10", "2027-07-10"]);
  });
  it("never pass the end of the year, and never repeat", () => {
    for (const [count, months] of [[1, 12], [2, 6], [4, 3], [12, 1]]) {
      for (const today of ["2026-08-04", "2026-11-30", "2027-02-28", "2027-05-20", "2027-07-10"]) {
        const list = dates(today, count, months);
        assert.equal(list.length, count);
        assert.ok(list.every((d, i) => d <= year.endDate && d > today && (i === 0 || d > list[i - 1])), `${today} ${count}: ${list}`);
      }
    }
  });
  it("still differ on the last days of the year", () => {
    const list = dates("2027-08-02", 4, 3);
    assert.equal(new Set(list).size, 4);
    assert.ok(list[0] >= "2027-08-02");
  });
  it("counted from the start of the year are not over already for who comes later", () => {
    const from: DueSettings = { rule: { mode: "academic_year_start", offsetDays: 15 }, day: 10 };
    assert.equal(dates("2026-08-06", 2, 6, from)[0], "2026-08-19");
    assert.equal(dates("2026-10-01", 2, 6, from)[0], "2026-10-16");
  });
  it("without the dates of the year stay as the plan says", () => {
    assert.equal(computeInstallmentDueDates({ startDate: "2026-12-26", firstDueRule: due.rule, dueDayOfMonth: 10, monthsPerInstallment: 3, installmentsPerYear: 4 })[3], "2027-10-10");
  });
});

describe("the rules typed in", () => {
  it("a way to pay fits into one year", () => {
    assert.deepEqual(readPlan({ name: " Two  parts ", count: "2", months: "6" }), { name: "Two parts", count: 2, months: 6 });
    assert.deepEqual(readPlan({ name: "At once", count: "1", months: "" }), { name: "At once", count: 1, months: 12 });
    assert.ok("error" in readPlan({ name: "X", count: "2", months: "6" }));
    assert.ok("error" in readPlan({ name: "Long", count: "4", months: "4" }));
    assert.ok("error" in readPlan({ name: "Long", count: "13", months: "1" }));
    assert.ok("error" in readPlan({ name: "Long", count: "2.5", months: "1" }));
  });
  it("last dates", () => {
    const r = readDueSettings({ days: "0", from: "academic_year_start", day: "31" });
    assert.ok(!("error" in r) && firstDueText(r.rule) === "On the day the academic year begins");
    assert.ok("error" in readDueSettings({ days: "", from: "academic_year_start", day: "5" }));
    assert.ok("error" in readDueSettings({ days: "5", from: "x", day: "5" }));
    assert.ok("error" in readDueSettings({ days: "5", from: "academic_year_start", day: "32" }));
  });
  it("a late fine needs all three numbers", () => {
    const r = readFine({ after: "10", perDay: "20", most: "1,000" });
    assert.deepEqual(r, { afterDays: 10, perDay: 20, most: 1000 });
    assert.match(fineText({ afterDays: 10, perDay: 20, most: 1000 }), /more than 10 days late: ₹20 a day, at most ₹1,000/);
    assert.ok("error" in readFine({ after: "", perDay: "20", most: "100" }));
    assert.ok("error" in readFine({ after: "1", perDay: "0", most: "100" }));
    assert.ok("error" in readFine({ after: "1", perDay: "20", most: "10" }));
  });
});

describe("a late fine rule entered today", () => {
  const bill = { installmentNo: 1, dueDate: "2026-10-01", amountPaise: 100000, paidPaise: 0, status: "overdue" as const };
  const fine = (asOfDateIso: string, billedFinePaise = 0) =>
    calculateApplicableLateFine({
      installments: [{ ...bill, billedFinePaise }],
      rules: [{ ruleId: 1, headId: null, afterDays: 15, finePerDayRupees: 10, maxFineRupees: 100, isActive: true, fromIso: "2026-12-26" }],
      asOfDateIso,
    }).totalFinePaise;
  it("doesn't fine the days before it", () => {
    assert.equal(fine("2026-12-26"), 0);
    assert.equal(fine("2026-12-27"), 1000);
    assert.equal(fine("2026-12-29", 1000), 2000);
    assert.equal(fine("2027-03-01"), 10000);
  });
});
