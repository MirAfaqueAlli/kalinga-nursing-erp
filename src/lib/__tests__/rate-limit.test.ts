import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { createTryCounter, loginLimits, resetLimits, tryName } from "../auth/rate-limit";

const WIFI = "10.0.0.1";
const MIN = 60_000;
const T0 = 1_000_000_000;

describe("wrong passwords", () => {
  it("block only the login that was tried", () => {
    const c = createTryCounter();
    for (let i = 0; i < 5; i++) assert.equal(c.take(loginLimits(WIFI, "user:1"), T0 + i).allowed, true);
    const r = c.take(loginLimits(WIFI, "user:1"), T0 + 5 * MIN);
    assert.deepEqual(r, { allowed: false, retryAfterSeconds: 10 * 60 });
    assert.equal(c.take(loginLimits(WIFI, "user:2"), T0 + 5 * MIN).allowed, true);
  });

  it("never block a whole Wi-Fi", () => {
    const c = createTryCounter();
    for (let u = 1; u <= 300; u++) for (let i = 0; i < 5; i++) c.take(loginLimits(WIFI, `user:${u}`), T0 + u);
    assert.equal(c.take(loginLimits(WIFI, "user:1"), T0 + MIN).allowed, false);
    assert.equal(c.take(loginLimits(WIFI, "user:301"), T0 + MIN).allowed, true);
  });

  it("are allowed again after 15 minutes, one by one", () => {
    const c = createTryCounter();
    for (let i = 0; i < 5; i++) c.take(loginLimits(WIFI, "user:1"), T0 + i * MIN);
    assert.equal(c.take(loginLimits(WIFI, "user:1"), T0 + 15 * MIN - 1).allowed, false);
    assert.equal(c.take(loginLimits(WIFI, "user:1"), T0 + 15 * MIN).allowed, true);
    assert.equal(c.take(loginLimits(WIFI, "user:1"), T0 + 15 * MIN + 1).allowed, false);
  });

  it("a blocked try doesn't make the wait longer", () => {
    const c = createTryCounter();
    for (let i = 0; i < 5; i++) c.take(loginLimits(WIFI, "user:1"), T0);
    for (let i = 0; i < 50; i++) c.take(loginLimits(WIFI, "user:1"), T0 + 14 * MIN);
    assert.equal(c.take(loginLimits(WIFI, "user:1"), T0 + 15 * MIN).allowed, true);
  });

  it("stop at 20 when the address changes every time", () => {
    const c = createTryCounter();
    let allowed = 0;
    for (let i = 0; i < 100; i++) if (c.take(loginLimits(`1.1.1.${i}`, "user:1"), T0 + i).allowed) allowed++;
    assert.equal(allowed, 20);
  });

  it("are forgotten after the right password, but not those from elsewhere", () => {
    const c = createTryCounter();
    for (let i = 0; i < 4; i++) for (let k = 0; k < 4; k++) c.take(loginLimits(`9.9.9.${i}`, "user:1"), T0 + i * 10 + k);
    for (let i = 0; i < 4; i++) c.take(loginLimits(WIFI, "user:1"), T0 + 100 + i); // 20 in all, the last one right
    c.forgive(loginLimits(WIFI, "user:1"));
    let allowed = 0;
    for (let i = 0; i < 10; i++) if (c.take(loginLimits(`2.2.2.${i}`, "user:1"), T0 + 200 + i).allowed) allowed++;
    assert.equal(allowed, 4);
  });

  it("signing in again and again is never blocked", () => {
    const c = createTryCounter();
    for (let i = 0; i < 100; i++) {
      assert.equal(c.take(loginLimits(WIFI, "user:1"), T0 + i).allowed, true);
      c.forgive(loginLimits(WIFI, "user:1"));
    }
  });
});

describe("forgot password", () => {
  it("three for one account, sixty from one address", () => {
    const c = createTryCounter();
    for (let i = 0; i < 3; i++) assert.equal(c.take(resetLimits(`1.1.1.${i}`, "user:1"), T0).allowed, true);
    assert.equal(c.take(resetLimits(WIFI, "user:1"), T0).allowed, false);
    for (let u = 2; u < 62; u++) assert.equal(c.take(resetLimits(WIFI, `user:${u}`), T0).allowed, true);
    assert.equal(c.take(resetLimits(WIFI, "user:99"), T0).allowed, false);
  });
});

it("username and email of one person count together, unknown names by what was typed", () => {
  assert.equal(tryName(7, "mira"), tryName(7, "mira@example.com"));
  assert.equal(tryName(null, " Nobody "), "typed:nobody");
});

it("old names don't stay in memory", () => {
  const store = new Map<string, number[]>();
  const c = createTryCounter(store);
  for (let i = 0; i < 1000; i++) c.take(loginLimits(WIFI, `typed:${i}`), T0);
  c.take(loginLimits(WIFI, "user:1"), T0 + 20 * MIN);
  assert.equal(store.size, 2);
});
