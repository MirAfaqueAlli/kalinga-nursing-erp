import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { byRunningNumber, canMarkLost, countStates, finishSign, missingAgain, scopeText, type StockCopy, stockState, timesText } from "../stock-check-rules";

const START = "2026-12-28 05:00:00";
const state = (c: Partial<StockCopy>) => stockState({ status: "available", createdAt: "2026-01-01 00:00:00", tickedAt: null, givenAt: null, returnedAt: null, ...c }, START);

describe("a copy in a stock check", () => {
  it("is found when ticked, else missing", () => {
    assert.equal(state({ tickedAt: "2026-12-28 06:00:00" }), "found");
    assert.equal(state({}), "missing");
    assert.equal(state({ status: "damaged" }), "missing");
    assert.equal(state({ status: "on_hold" }), "missing");
  });
  it("is with somebody, or stands on the shelf although it should not", () => {
    assert.equal(state({ status: "issued", givenAt: "2026-12-01 05:00:00" }), "out");
    assert.equal(state({ status: "issued", givenAt: "2026-12-01 05:00:00", tickedAt: "2026-12-28 06:00:00" }), "here_out");
    assert.equal(state({ status: "issued", tickedAt: "2026-12-28 06:00:00" }), "here_out");
  });
  it("counts what the desk does meanwhile", () => {
    assert.equal(state({ status: "issued", tickedAt: "2026-12-28 06:00:00", givenAt: "2026-12-28 07:00:00" }), "found");
    assert.equal(state({ returnedAt: "2026-12-28 07:00:00" }), "found");
    assert.equal(state({ returnedAt: "2026-12-27 07:00:00" }), "missing");
  });
  it("asks for a lost one only when it is there again", () => {
    for (const status of ["lost", "withdrawn"]) {
      assert.equal(state({ status }), "none");
      assert.equal(state({ status, tickedAt: "2026-12-28 06:00:00" }), "here_lost");
    }
  });
  it("leaves out what was bought meanwhile, unless it is ticked", () => {
    assert.equal(state({ createdAt: "2026-12-28 05:00:01" }), "none");
    assert.equal(state({ createdAt: "2026-12-28 05:00:01", tickedAt: "2026-12-28 06:00:00" }), "found");
  });
  it("counts the books to look at as found", () => {
    assert.deepEqual(countStates(["found", "here_out", "here_lost", "out", "missing", "missing", "none"]), { found: 3, out: 1, missing: 2, look: 2 });
  });
});

describe("finishing a stock check", () => {
  it("marks no reserved copy lost", () => {
    assert.deepEqual(["available", "damaged", "on_hold", "issued", "lost"].map(canMarkLost), [true, true, false, false, false]);
  });
  it("knows whether the list is still the one that was shown", () => {
    assert.equal(finishSign([2, 1], [9, 8]), finishSign([1, 2], [8, 9]));
    assert.notEqual(finishSign([1, 2], [8, 9]), finishSign([1, 2], [8, 10]));
    assert.notEqual(finishSign([1, 2], [8]), finishSign([1], [2, 8]));
  });
  it("counts how often a book was not found", () => {
    assert.equal(missingAgain(undefined), 1);
    assert.equal(missingAgain({ state: "found", times: 0 }), 1);
    assert.equal(missingAgain({ state: "missing", times: 2 }), 3);
    assert.deepEqual([1, 2, 3].map(timesText), [null, "Also not found last time", "Not found 3 times in a row"]);
  });
});

describe("the list of a class", () => {
  it("goes by the last number", () => {
    const sorted = ["105/I/105", "91/46/1419", "9/II/20", "C.103", "LLB"].map((accessionNo) => ({ accessionNo })).sort(byRunningNumber);
    assert.deepEqual(sorted.map((x) => x.accessionNo), ["9/II/20", "C.103", "105/I/105", "91/46/1419", "LLB"]);
  });
  it("says what the check is about", () => {
    assert.equal(scopeText(["I · Anatomy"], true), "Whole library");
    assert.equal(scopeText(["I · Anatomy", "V · Fundamentals"], false), "I · Anatomy, V · Fundamentals");
    assert.equal(scopeText(Array(12).fill("II · Community Health"), false), "12 classes");
  });
});
