import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  countProblem,
  daysSheet,
  dayStatusText,
  denominationTotalPaise,
  differenceText,
  filterDays,
  filterQuery,
  matchSettlementLines,
  mostToBankPaise,
  parseSettlementCsv,
  readBankFilter,
  readDayFilter,
  runCashBook,
  settlementTotals,
  summariseCounterDay,
  type DayRow,
} from "../day-close-rules";

describe("day close: counter summary", () => {
  it("nets collections and refund pay-outs per mode; leaves out online and transfers", () => {
    const res = summariseCounterDay([
      { mode: "cash", modeLabel: "Cash", amountPaise: 1000000, gatewayStatus: null },
      { mode: "cash", modeLabel: "Cash", amountPaise: 250000, gatewayStatus: null },
      { mode: "cash", modeLabel: "Cash", amountPaise: -50000, gatewayStatus: "refund_reversal" },
      { mode: "upi", modeLabel: "UPI", amountPaise: 300000, gatewayStatus: null },
      { mode: "upi", modeLabel: "UPI", amountPaise: 900000, gatewayStatus: "paid_online" },
      { mode: "credit_transfer", modeLabel: "Credit transfer (internal)", amountPaise: 400000, gatewayStatus: null },
    ]);
    assert.equal(res.expectedCashPaise, 1200000);
    assert.equal(res.paymentCount, 4);
    assert.deepEqual(
      res.modes.map((m) => [m.mode, m.count, m.collectedPaise, m.refundedPaise, m.netPaise]),
      [
        ["cash", 3, 1250000, 50000, 1200000],
        ["upi", 1, 300000, 0, 300000],
      ],
    );
  });

  it("counts notes and coins", () => {
    assert.deepEqual(denominationTotalPaise({ "500": 20, "100": 3, "10": 2, "1": 5 }), { totalPaise: 1032500, error: null });
    assert.ok(denominationTotalPaise({ "2000": 1 }).error);
    assert.ok(denominationTotalPaise({ "500": -1 }).error);
    assert.ok(denominationTotalPaise({ "500": 1.5 }).error);
  });

  it("needs a reason when the count is not right", () => {
    assert.equal(countProblem({ shouldBePaise: 1200000, countedPaise: 1200000, reason: "" }), null);
    assert.equal(countProblem({ shouldBePaise: 1200000, countedPaise: 1190000, reason: " no " }), "The cash is ₹100 short. Write why.");
    assert.equal(countProblem({ shouldBePaise: 1200000, countedPaise: 1210050, reason: "" }), "The cash is ₹100.50 extra. Write why.");
    assert.equal(countProblem({ shouldBePaise: 1200000, countedPaise: 1190000, reason: "One note torn" }), null);
    assert.equal(differenceText(0), null);
  });
});

const cash = (day: string, rupeesIn: number) => ({ day, mode: "cash", modeLabel: "Cash", amountPaise: rupeesIn * 100, gatewayStatus: null });
const bank = (day: string, r: number, afterCount = false) => ({ day, amountPaise: r * 100, afterCount });

describe("cash book of a person", () => {
  it("carries the cash from day to day, less what went to the bank", () => {
    const b = runCashBook({
      last: null,
      rows: [cash("2026-12-20", 5000), { ...cash("2026-12-20", 900), mode: "upi", modeLabel: "UPI" }, cash("2026-12-22", 1000), cash("2026-12-22", -300)],
      deposits: [bank("2026-12-21", 4000), bank("2026-12-22", 200)],
    });
    // The 21st had only a bank deposit: nothing to close.
    assert.deepEqual(b.open, [
      { day: "2026-12-20", beforePaise: 0, takenPaise: 500000, givenBackPaise: 0, bankedPaise: 0, expectedPaise: 500000, count: 2, otherPaise: 90000 },
      { day: "2026-12-22", beforePaise: 100000, takenPaise: 100000, givenBackPaise: 30000, bankedPaise: 20000, expectedPaise: 150000, count: 2, otherPaise: 0 },
    ]);
    assert.equal(b.inHandPaise, 150000);
  });

  it("goes on from the last count, not from what should have been there", () => {
    const last = { day: "2026-12-20", countedPaise: 490000 };
    const b = runCashBook({ last, rows: [cash("2026-12-20", 5000), cash("2026-12-21", 100)], deposits: [bank("2026-12-20", 1000), bank("2026-12-20", 900, true)] });
    assert.equal(b.open.length, 1);
    assert.equal(b.open[0].beforePaise, 400000);
    assert.equal(b.inHandPaise, 410000);
    assert.deepEqual(runCashBook({ last, rows: [], deposits: [] }).open, []);
  });

  it("keeps a day that was opened again, even with nothing left on it", () => {
    const b = runCashBook({ last: null, rows: [], deposits: [], reopened: ["2026-12-20"] });
    assert.deepEqual(b.open.map((d) => [d.day, d.expectedPaise, d.count]), [["2026-12-20", 0, 0]]);
  });

  it("lets nobody put more in the bank than was there on that day or is there now", () => {
    const { steps } = runCashBook({ last: null, rows: [cash("2026-12-20", 5000), cash("2026-12-22", 3000)], deposits: [bank("2026-12-21", 4500)] });
    assert.equal(mostToBankPaise(steps, "2026-12-19"), 0);
    assert.equal(mostToBankPaise(steps, "2026-12-20"), 50000);
    assert.equal(mostToBankPaise(steps, "2026-12-23"), 350000);
  });
});

describe("list of cash days", () => {
  const row = (x: Partial<DayRow>): DayRow => ({
    userId: 7, name: "Mir", day: "2026-12-20", status: "closed", count: 3, before: 0, taken: 5000, givenBack: 0, banked: 0, expected: 5000,
    counted: 4900, difference: -100, reason: "One note torn", other: 900, closedBy: "Mir", closedAt: "2026-12-20 12:30:00", ...x,
  });
  const rows = [row({}), row({ day: "2026-12-21", difference: 0, counted: 5000, reason: null }), row({ day: "2026-12-22", status: "reopened", counted: null, difference: null }), row({ userId: 8, day: "2026-12-22", status: "open", counted: null, difference: null })];
  const days = (sp: Record<string, string>) => filterDays(rows, readDayFilter(sp)).map((r) => `${r.userId}:${r.day.slice(8)}`);

  it("finds by person, status and date", () => {
    assert.deepEqual(days({}), ["7:20", "7:21", "7:22", "8:22"]);
    assert.deepEqual(days({ show: "open" }), ["7:22", "8:22"]);
    assert.deepEqual(days({ show: "difference" }), ["7:20"]);
    assert.deepEqual(days({ show: "closed", person: "7", from: "2026-12-21" }), ["7:21"]);
    assert.deepEqual(days({ from: "2026-12-22", to: "2026-12-21" }), ["7:21", "7:22", "8:22"]);
    assert.deepEqual(readDayFilter({ person: "x", show: "y", from: "z" }), { person: null, show: null, from: "", to: "" });
    assert.equal(filterQuery(readDayFilter({ person: "7", show: "open" })), "person=7&show=open");
    assert.deepEqual(readBankFilter({ mode: "a'b", show: "seen", q: " 51 " }), { q: "51", show: "seen", mode: "", from: "", to: "" });
  });

  it("says how a day stands, and writes the sheet in Indian time", () => {
    assert.deepEqual(rows.map((r) => dayStatusText(r, "2026-12-22")), ["Closed", "Closed", "Opened again", "Today"]);
    const sheet = daysSheet({ college: "College", filter: readDayFilter({}), today: "2026-12-23", list: rows });
    assert.equal(sheet.rows[1][0], "All cash days");
    assert.ok(sheet.rows.slice(3).every((r) => r.length === sheet.rows[2].length));
    assert.deepEqual(sheet.rows[3].slice(7, 11), [5000, 4900, -100, "One note torn"]);
    assert.match(String(sheet.rows[3][14]), /^20\/12\/2026, 18:00$/);
  });
});

describe("online settlement", () => {
  const csv = [
    "order_id,amount,fee,tax",
    "order_A,1000.00,20.00,3.60",
    '"order_B","2,500.00",50,9',
    "order_C,300,6,1.08",
    "order_X,100,2,0.36",
  ].join("\n");

  it("parses a pasted settlement report", () => {
    const { rows, errors } = parseSettlementCsv(csv);
    assert.deepEqual(errors, []);
    assert.deepEqual(rows[1], { reference: "order_B", amountPaise: 250000, feePaise: 5000, taxPaise: 900 });
    assert.equal(rows.length, 4);
  });

  it("reports bad lines and a missing header", () => {
    assert.ok(parseSettlementCsv("foo,bar\n1,2").errors[0].includes("header"));
    const { errors } = parseSettlementCsv("reference\tamount\nA\tabc\nA\t10\nA\t10\n\tx");
    assert.deepEqual(errors, ["Line 2: amount must be a positive number.", "Line 4: A appears twice.", "Line 5: no reference."]);
  });

  it("matches by either reference, flags amount differences, unknown and already-settled lines", () => {
    const { rows } = parseSettlementCsv(csv);
    const matches = matchSettlementLines(rows, [
      { paymentId: 1, refs: ["ORDER_A", "pay_1"], amountPaise: 100000, alreadySettled: false },
      { paymentId: 2, refs: ["order_B", "pay_2"], amountPaise: 240000, alreadySettled: false },
      { paymentId: 3, refs: ["order_C", "pay_3"], amountPaise: 30000, alreadySettled: true },
    ]);
    assert.deepEqual(
      matches.map((m) => [m.reference, m.paymentId, m.status]),
      [
        ["order_A", 1, "matched"],
        ["order_B", 2, "amount_mismatch"],
        ["order_C", null, "duplicate"],
        ["order_X", null, "unmatched"],
      ],
    );
    const t = settlementTotals(rows, 390000 - 7800 - 1404 - 100, matches); // bank credit ₹1 short
    assert.equal(t.grossPaise, 390000);
    assert.equal(t.computedNetPaise, 390000 - 7800 - 1404);
    assert.equal(t.differencePaise, -100);
    assert.equal(t.reconciled, false);
  });

  it("is reconciled only when every line matches and the net ties to the bank credit", () => {
    const rows = [{ reference: "a", amountPaise: 1000, feePaise: 20, taxPaise: 4 }];
    const m = [{ reference: "a", paymentId: 1, status: "matched" as const }];
    assert.equal(settlementTotals(rows, 976, m).reconciled, true);
    assert.equal(settlementTotals(rows, 975, m).reconciled, false);
    assert.equal(settlementTotals([], 0, []).reconciled, false);
  });
});
