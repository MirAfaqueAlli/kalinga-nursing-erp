import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { formatApaarId, parseApaarId } from "../apaar-rules";

describe("APAAR ID", () => {
  it("is optional and 12 digits, ignoring spaces and dashes", () => {
    assert.deepEqual(parseApaarId(""), { value: null });
    assert.deepEqual(parseApaarId("  "), { value: null });
    assert.deepEqual(parseApaarId("1234 5678-9012"), { value: "123456789012" });
    assert.ok("error" in parseApaarId("12345"));
    assert.ok("error" in parseApaarId("12345678901A"));
  });
  it("shows in groups of four", () => {
    assert.equal(formatApaarId("123456789012"), "1234 5678 9012");
    assert.equal(formatApaarId(null), "");
  });
});
