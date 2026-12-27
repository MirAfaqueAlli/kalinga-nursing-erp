import assert from "node:assert/strict";
import { describe, it } from "node:test";

import type { FeeRow } from "../fees-overview-rules";
import {
  buildCashPart,
  buildMoneyReport,
  moneyColumns,
  moneyQuery,
  moneySheet,
  moneyTables,
  ofYear,
  quickPeriods,
  readMoneyFilter,
  readYearFilter,
  yearBatches,
  yearSheet,
  type MoneyRow,
} from "../money-report-rules";

const T = "2026-12-26";
const HEADS = [
  { headId: 1, name: "Tuition Fee", isDeposit: false },
  { headId: 7, name: "Caution Deposit", isDeposit: true },
];
let n = 0;
const pay = (amount: number, day: string, x: Partial<MoneyRow> = {}): MoneyRow => ({
  paymentId: ++n,
  reversedPaymentId: null,
  gatewayStatus: amount > 0 ? "counter" : "refund_reversal",
  mode: "cash",
  modeLabel: "Cash",
  day,
  amountPaise: amount * 100,
  programmeName: "GNM",
  yearNo: 1,
  parts: [{ bucket: "head:1", paise: amount * 100 }],
  ...x,
});
const FULL = { from: "2026-12-01", to: "2026-12-31" };

describe("the period", () => {
  const read = (sp: Record<string, string>) => readMoneyFilter(sp, T);
  it("is this month without dates", () => {
    assert.deepEqual(read({}), { from: "2026-12-01", to: T, course: null, year: null });
  });
  it("ignores what is no date, turns wrong ones round, and never goes past today", () => {
    assert.equal(read({ from: "abc", to: "2026-13-45" }).from, "2026-12-01");
    assert.deepEqual([read({ from: "2026-12-10", to: "2026-12-02" }).from, read({ from: "2026-12-10", to: "2026-12-02" }).to], ["2026-12-02", "2026-12-10"]);
    assert.equal(read({ to: "2030-01-01" }).to, T);
    assert.equal(read({ to: "2026-10-15" }).from, "2026-10-01");
    assert.deepEqual([read({ course: "x", year: "-1" }).course, read({ year: "99" }).year], [null, null]);
  });
  it("offers today, months and the academic year", () => {
    const q = quickPeriods("2027-01-05", { startDate: "2026-08-01", endDate: "2027-07-31" });
    assert.deepEqual(q.map((p) => [p.label, p.from, p.to]), [
      ["Today", "2027-01-05", "2027-01-05"],
      ["This month", "2027-01-01", "2027-01-05"],
      ["Last month", "2026-12-01", "2026-12-31"],
      ["This academic year", "2026-08-01", "2027-01-05"],
    ]);
    assert.equal(quickPeriods(T, { startDate: "2027-06-01", endDate: null }).length, 3);
    assert.equal(moneyQuery(read({ course: "3", year: "2" })), "from=2026-12-01&to=2026-12-26&course=3&year=2");
  });
});

describe("money received", () => {
  it("leaves out moved money and a receipt cancelled the same day", () => {
    const a = pay(500, "2026-12-02");
    const r = buildMoneyReport(
      [
        a,
        pay(-500, "2026-12-02", { reversedPaymentId: a.paymentId, gatewayStatus: "receipt_cancelled" }),
        pay(-300, "2026-12-03", { mode: "credit_transfer", gatewayStatus: "credit_transfer" }),
        pay(300, "2026-12-03", { mode: "credit_transfer" }),
        pay(1000, "2026-12-04"),
      ],
      HEADS,
      FULL,
    );
    assert.deepEqual([r.total.received, r.total.givenBack, r.total.voided, r.total.remains], [1000, 0, 0, 1000]);
    assert.equal(r.days.length, 1);
    assert.deepEqual(moneyColumns(r.total).map((c) => c.label), ["Received"]);
  });
  it("keeps the day of a receipt cancelled later, and shows a cheque that came back by itself", () => {
    const a = pay(500, "2026-12-02");
    const b = pay(700, "2026-12-02", { mode: "cheque", modeLabel: "Cheque" });
    const r = buildMoneyReport(
      [
        a,
        b,
        pay(-500, "2026-12-05", { reversedPaymentId: a.paymentId, gatewayStatus: "receipt_cancelled" }),
        pay(-700, "2026-12-08", { mode: "cheque", modeLabel: "Cheque", reversedPaymentId: b.paymentId, gatewayStatus: "cheque_returned" }),
      ],
      HEADS,
      FULL,
    );
    assert.deepEqual([r.total.received, r.total.givenBack, r.total.voided, r.total.remains], [1200, 0, 1200, 0]);
    assert.deepEqual(r.days.map((d) => [d.key, d.received, d.voided]), [["2026-12-02", 1200, 0], ["2026-12-05", 0, 500], ["2026-12-08", 0, 700]]);
    assert.deepEqual(moneyColumns(r.total).map((c) => c.label), ["Received", "Returned or cancelled", "Remains"]);
  });
  it("shows caution deposits by themselves, and every table has the same total", () => {
    const r = buildMoneyReport(
      [
        pay(1000, "2026-12-02", { parts: [{ bucket: "head:1", paise: 80000 }, { bucket: "head:7", paise: 15000 }, { bucket: "late_fine", paise: 5000 }] }),
        pay(-100, "2026-12-09", { parts: [{ bucket: "head:7", paise: -10000 }], yearNo: 2 }),
        pay(250, "2026-12-09", { parts: [{ bucket: "other", paise: 25000 }], programmeName: "B.Sc Nursing", mode: "upi", modeLabel: "UPI" }),
      ],
      HEADS,
      FULL,
    );
    assert.deepEqual(r.fees.map((f) => [f.label, f.received]), [["Tuition Fee", 800], ["Other charges", 250], ["Late fine", 50]]);
    assert.deepEqual([r.feesTotal.remains, r.deposits[0].received, r.deposits[0].givenBack, r.deposits[0].remains], [1100, 150, 100, 50]);
    assert.deepEqual(r.courses.map((c) => c.label), ["B.Sc Nursing, 1st Year", "GNM, 1st Year", "GNM, 2nd Year"]);
    for (const t of moneyTables(r)) {
      for (const k of ["received", "givenBack", "remains"] as const) {
        assert.equal(t.groups.flatMap((g) => g.lines).reduce((s, l) => s + Math.round(l[k] * 100), 0) / 100, r.total[k], `${t.id} ${k}`);
      }
    }
    const sheet = moneySheet({ college: "K", filter: { ...FULL, course: null, year: null }, only: null, report: r, cash: null });
    assert.ok(sheet.rows.some((x) => x[0] === "Fees of the college" && x[1] === 1100));
    assert.ok(sheet.bold!.every((i) => sheet.rows[i].length > 0));
  });
  it("goes by month when the period is long", () => {
    const r = buildMoneyReport([pay(10, "2026-08-31"), pay(20, "2026-08-01"), pay(5, "2026-12-26")], HEADS, { from: "2026-08-01", to: T });
    assert.deepEqual(r.days.map((d) => [d.label, d.received]), [["August 2026", 30], ["December 2026", 5]]);
    assert.equal(buildMoneyReport([], HEADS, { from: "2026-08-01", to: "2026-10-01" }).byMonth, false);
    assert.equal(buildMoneyReport([], HEADS, { from: "2026-08-01", to: "2026-10-02" }).byMonth, true);
  });
});

describe("the cash part", () => {
  it("adds up each person inside the period, and what they hold today", () => {
    const d = (userId: number, day: string, x: object) => ({ userId, name: `P${userId}`, day, status: "closed" as const, taken: 0, givenBack: 0, difference: 0, ...x });
    const c = buildCashPart({
      days: [d(1, "2026-12-02", { taken: 100.1, difference: -10 }), d(1, "2026-11-30", { taken: 999 }), d(2, "2026-12-03", { status: "open", taken: 50.2, difference: null }), d(2, T, { status: "open" })],
      holders: [{ userId: 2, name: "P2", inHand: 50.2 }, { userId: 3, name: "P3", inHand: 0 }],
      deposits: [{ userId: 1, name: "P1", amount: 90 }],
      ...FULL,
      today: T,
    });
    assert.deepEqual(c.people.map((p) => [p.name, p.taken, p.banked, p.difference, p.inHand]), [["P1", 100.1, 90, -10, 0], ["P2", 50.2, 0, 0, 50.2]]);
    assert.deepEqual([c.total.taken, c.total.difference, c.notClosed], [150.3, -10, 1]);
  });
});

describe("fees of the year", () => {
  const row = (x: Partial<FeeRow>) =>
    ({ enrollmentId: 1, name: "A", admissionNo: "1", programmeId: 1, programmeName: "GNM", batchId: 1, batchName: "G1", ayId: 4, yearNo: 1, current: true, hasFeePlan: true, netTotal: 100, totalPaid: 40, totalDue: 60, overdue: 10, ...x }) as FeeRow;
  const rows = [row({}), row({ enrollmentId: 2, hasFeePlan: false, netTotal: 0, totalPaid: 0, totalDue: 0, overdue: 0 }), row({ enrollmentId: 3, ayId: 3 }), row({ enrollmentId: 4, batchId: 2, batchName: "B1", programmeId: 2, programmeName: "B.Sc" })];
  it("opens on the current year and ignores one that does not exist", () => {
    const s = [{ ayId: 5, isCurrent: 0 }, { ayId: 4, isCurrent: 1 }];
    assert.equal(readYearFilter({}, s).ay, 4);
    assert.equal(readYearFilter({ ay: "77" }, s).ay, 4);
    assert.equal(readYearFilter({ ay: "5", batch: "2" }, s).batch, 2);
    assert.equal(readYearFilter({}, []).ay, null);
  });
  it("sums each batch of that year only", () => {
    const of = ofYear(rows, { ay: 4, course: null, batch: null });
    assert.deepEqual(yearBatches(of).map((b) => [b.name, b.students, b.noBill, b.total, b.paid, b.due, b.overdue]), [["B1", 1, 0, 100, 40, 60, 10], ["G1", 2, 1, 100, 40, 60, 10]]);
    assert.equal(ofYear(rows, { ay: 4, course: 2, batch: null }).length, 1);
    assert.ok(yearSheet({ college: "K", title: "T", rows: of }).rows.some((r) => r[0] === "Total" && r[3] === 3 && r[4] === 200));
  });
});
