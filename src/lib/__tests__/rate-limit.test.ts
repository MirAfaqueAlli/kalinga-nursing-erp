import assert from "node:assert/strict";
import test from "node:test";

import { createLoginRateLimiter } from "../auth/rate-limit";

test("loginRateLimiter blocks after maxPerAccount failed attempts and resets on success", () => {
  const store = new Map();
  const limiter = createLoginRateLimiter(store, {
    windowMs: 60_000,
    maxPerAccount: 5,
    maxPerIp: 20,
  });

  const t0 = 1_000_000;
  for (let i = 0; i < 5; i++) {
    assert.equal(limiter.check("10.0.0.1", "nurse1", t0 + i * 100).allowed, true);
    limiter.recordFailure("10.0.0.1", "nurse1", t0 + i * 100);
  }

  const blocked = limiter.check("10.0.0.1", "nurse1", t0 + 1000);
  assert.equal(blocked.allowed, false);
  assert.ok(blocked.retryAfterSeconds > 0);

  // Different account on same IP is still allowed while below maxPerIp
  assert.equal(limiter.check("10.0.0.1", "nurse2", t0 + 1000).allowed, true);

  // Success clears the account bucket
  limiter.clearSuccess("10.0.0.1", "nurse1");
  assert.equal(limiter.check("10.0.0.1", "nurse1", t0 + 1000).allowed, true);
});

test("loginRateLimiter expires window and enforces maxPerIp", () => {
  const store = new Map();
  const limiter = createLoginRateLimiter(store, {
    windowMs: 10_000,
    maxPerAccount: 5,
    maxPerIp: 3,
  });

  const t0 = 1_000_000;
  limiter.recordFailure("192.168.1.5", "a", t0);
  limiter.recordFailure("192.168.1.5", "b", t0 + 100);
  limiter.recordFailure("192.168.1.5", "c", t0 + 200);

  assert.equal(limiter.check("192.168.1.5", "d", t0 + 500).allowed, false);
  // After window passes, allowed again
  assert.equal(limiter.check("192.168.1.5", "d", t0 + 10_500).allowed, true);
});
