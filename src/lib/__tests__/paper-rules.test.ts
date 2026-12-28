import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { A4_PAPER, largestThatFits, ownText, pageOf, paperCss, readOwnSize, readPaper, type Paper } from "../paper-rules";

const own = (width: number, height: number, unit: "mm" | "in" = "mm"): Paper => ({ id: "own", own: { width, height, unit } });

describe("readOwnSize", () => {
  const read = (width: string, height: string, unit = "mm") => readOwnSize({ width, height, unit });
  it("takes millimetres and inches", () => {
    assert.deepEqual(read("250", " 380 "), { size: { width: 250, height: 380, unit: "mm" } });
    assert.deepEqual(read("10,5", "14.25", "in"), { size: { width: 10.5, height: 14.25, unit: "in" } });
  });
  it("refuses what is no size", () => {
    for (const [w, h] of [["", "300"], ["abc", "300"], ["-5", "300"], ["1e3", "300"]]) assert.match((read(w, h) as { error: string }).error, /as numbers/);
    assert.match((read("50", "300") as { error: string }).error, /between 90 and 1200 mm/);
    assert.match((read("250", "1300") as { error: string }).error, /between/);
    // Millimetres typed as inches.
    assert.match((read("250", "380", "in") as { error: string }).error, /inches/);
  });
});

describe("readPaper", () => {
  it("is A4 when nothing usable was kept", () => {
    for (const x of [null, "", "null", "5", "{", '{"id":"a9"}', '{"id":"toString"}', '{"id":"own"}', '{"id":"own","own":{"width":"x","height":3}}']) assert.equal(readPaper(x).id, "a4", String(x));
  });
  it("reads what was kept, also the own size behind another choice", () => {
    const kept: Paper = { id: "a3", own: { width: 10, height: 14, unit: "in" } };
    assert.deepEqual(readPaper(JSON.stringify(kept)), kept);
    assert.deepEqual(readPaper(JSON.stringify(own(250, 380))), own(250, 380));
  });
});

describe("the page", () => {
  it("lies across for wide documents, but never turns an own size", () => {
    assert.deepEqual(pageOf("docbook", { id: "a3", own: null }), { width: 297, height: 420 });
    assert.deepEqual(pageOf("timetable", { id: "a3", own: null }), { width: 420, height: 297 });
    assert.deepEqual(pageOf("timetable", own(10, 14, "in")), { width: 254, height: 355.6 });
  });
  it("writes a style only when it isn't A4", () => {
    assert.equal(paperCss("docbook", A4_PAPER), null);
    assert.match(paperCss("timetable", { id: "legal", own: null })!, /size: legal landscape !important/);
    assert.match(paperCss("docbook", own(250, 380))!, /--paper-w: 250mm; --paper-h: 380mm.*size: 250mm 380mm !important/);
  });
  it("shows an own size as typed", () => assert.equal(ownText({ width: 10.5, height: 14, unit: "in" }), "10.5 × 14 in"));
});

describe("largestThatFits", () => {
  it("comes close from below", () => {
    const n = largestThatFits(0.4, 3, 0.01, (x) => x <= 1.37);
    assert.ok(n <= 1.37 && n > 1.35);
  });
  it("knows both ends", () => {
    assert.equal(largestThatFits(1, 3, 0.01, () => true), 3);
    assert.equal(largestThatFits(1, 3, 0.01, () => false), 1);
  });
});
