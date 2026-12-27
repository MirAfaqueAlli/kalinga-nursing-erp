import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { bucketOfLine, chargedPerBucket, splitByWeights, splitPayment, splitRefund } from "../fee-report-rules";

const m = (x: Record<string, number>) => new Map(Object.entries(x));
const o = (parts: Array<{ bucket: string; paise: number }>) => Object.fromEntries(parts.map((p) => [p.bucket, p.paise]));
const DEP = new Set(["head:7"]);

describe("which fee a line of a bill is", () => {
  it("knows heads, fines and other charges, and skips discounts", () => {
    assert.equal(bucketOfLine({ headId: 1, source: "structure" }), "head:1");
    assert.equal(bucketOfLine({ headId: 7, source: "adjustment" }), "head:7");
    assert.equal(bucketOfLine({ headId: 1, source: "late_fine" }), "late_fine");
    assert.equal(bucketOfLine({ headId: null, source: "adjustment" }), "other");
    assert.equal(bucketOfLine({ headId: 1, source: "concession" }), null);
    assert.equal(bucketOfLine({ headId: null, source: "scholarship" }), null);
  });
  it("adds up the lines of each", () => {
    const lines = [
      { headId: 1, source: "structure", amountPaise: 500 },
      { headId: 7, source: "structure", amountPaise: 200 },
      { headId: 7, source: "adjustment", amountPaise: -200 },
      { headId: null, source: "concession", amountPaise: -100 },
    ];
    assert.deepEqual(chargedPerBucket(lines), m({ "head:1": 500, "head:7": 0 }));
  });
});

describe("splitting an amount", () => {
  it("adds up exactly, also with odd paise and below zero", () => {
    assert.deepEqual(splitByWeights(100, m({ a: 1, b: 1, c: 1 })).map((p) => p.paise), [34, 33, 33]);
    assert.deepEqual(splitByWeights(-100, m({ a: 1, b: 1, c: 1 })).map((p) => p.paise), [-34, -33, -33]);
    assert.deepEqual(splitByWeights(0, m({ a: 1 })), []);
  });
  it("is 'other' when the bill has no fees", () => {
    assert.deepEqual(o(splitByWeights(100, m({ a: 0, b: -5 }))), { other: 100 });
  });
});

describe("a payment", () => {
  it("is shared over what is still unpaid", () => {
    const charged = m({ "head:1": 60000, "head:5": 40000 });
    assert.deepEqual(o(splitPayment({ amountPaise: 10000, charged, paid: m({}) })), { "head:1": 6000, "head:5": 4000 });
    assert.deepEqual(o(splitPayment({ amountPaise: 10000, charged, paid: m({ "head:1": 60000 }) })), { "head:5": 10000 });
  });
  it("pays off every fee exactly over several payments", () => {
    const charged = m({ "head:1": 33333, "head:2": 10001, late_fine: 77 });
    const paid = m({});
    let left = 33333 + 10001 + 77;
    while (left > 0) {
      const amountPaise = Math.min(left, 7919);
      for (const p of splitPayment({ amountPaise, charged, paid })) paid.set(p.bucket, (paid.get(p.bucket) ?? 0) + p.paise);
      left -= amountPaise;
    }
    assert.deepEqual(Object.fromEntries(paid), Object.fromEntries(charged));
  });
  it("of a charge with its own last date goes to that charge", () => {
    const charged = m({ "head:1": 100000, "head:2": 500 });
    const x = { charged, paid: m({}) };
    assert.deepEqual(o(splitPayment({ ...x, amountPaise: 500, charges: [{ bucket: "head:2", paidPaise: 500, leftPaise: 0 }] })), { "head:2": 500 });
    assert.deepEqual(o(splitPayment({ ...x, amountPaise: 1000, charges: [{ bucket: "head:2", paidPaise: 0, leftPaise: 500 }] })), { "head:1": 1000 });
    assert.deepEqual(o(splitPayment({ ...x, amountPaise: 700, charges: [{ bucket: "head:2", paidPaise: 500, leftPaise: 0 }] })), { "head:2": 500, "head:1": 200 });
  });
  it("above everything unpaid still adds up", () => {
    const parts = splitPayment({ amountPaise: 1000, charged: m({ "head:1": 300 }), paid: m({}) });
    assert.equal(parts.reduce((n, p) => n + p.paise, 0), 1000);
  });
});

describe("money that goes back", () => {
  it("comes off the caution deposit once the deposit is off the bill", () => {
    const paid = m({ "head:1": 73000, "head:7": 2000 });
    assert.deepEqual(o(splitRefund({ amountPaise: 2000, charged: m({ "head:1": 73000, "head:7": 0 }), paid, deposits: DEP })), { "head:7": -2000 });
  });
  it("comes off the paid fees otherwise, and off a deposit last", () => {
    const x = { charged: m({ "head:1": 100, "head:2": 100, "head:7": 50 }), paid: m({ "head:1": 100, "head:2": 100, "head:7": 50 }), deposits: DEP };
    assert.deepEqual(o(splitRefund({ ...x, amountPaise: 100 })), { "head:1": -50, "head:2": -50 });
    assert.deepEqual(o(splitRefund({ ...x, amountPaise: 230 })), { "head:1": -100, "head:2": -100, "head:7": -30 });
  });
  it("comes off a cancelled charge first", () => {
    assert.deepEqual(o(splitRefund({ amountPaise: 500, charged: m({ "head:1": 9000 }), paid: m({ "head:1": 9000, other: 500 }), deposits: DEP })), { other: -500 });
  });
  it("adds up even when nothing is known to be paid", () => {
    assert.deepEqual(o(splitRefund({ amountPaise: 100, charged: m({ "head:1": 10 }), paid: m({}), deposits: DEP })), { "head:1": -100 });
  });
});
