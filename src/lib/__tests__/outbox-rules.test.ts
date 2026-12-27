import assert from "node:assert/strict";
import { describe, it } from "node:test";

import {
  describeEmailSetup,
  formatDbTimeIst,
  friendlyOutboxError,
  hasSecrets,
  redactSecrets,
  relatedLabel,
  SECRET_MASK,
} from "../messaging/outbox-rules";

describe("hiding secrets in messages", () => {
  it("hides a temporary password but keeps the rest", () => {
    const body = "Hello Me,\n\nUsername: mira9\nTemporary password: Xy7#pQ2!aB9z\nSign in at: http://x/login";
    const out = redactSecrets(body);
    assert.match(out, new RegExp(`Temporary password: ${SECRET_MASK}$`, "m"));
    assert.match(out, /Username: mira9/);
    assert.match(out, /Sign in at: http:\/\/x\/login/);
    assert.doesNotMatch(out, /Xy7/);
  });
  it("hides the token in a reset link", () => {
    const out = redactSecrets("Reset here:\nhttp://localhost:3000/reset-password?token=abc123DEF&x=1\nBye");
    assert.match(out, new RegExp(`token=${SECRET_MASK}&x=1`));
    assert.doesNotMatch(out, /abc123/);
  });
  it("leaves ordinary text alone", () => {
    const body = "We received a request to reset your password for username: mira.\nThanks";
    assert.equal(redactSecrets(body), body);
    assert.equal(hasSecrets(body), false);
    assert.equal(hasSecrets("OTP: 123456"), true);
  });
});

describe("message times", () => {
  it("shows a database time in India time, dd/mm/yyyy", () => {
    assert.equal(formatDbTimeIst("2026-12-16 09:22:59", 330), "16/12/2026, 09:22");
    assert.equal(formatDbTimeIst("2026-12-16 03:53:03", 0), "16/12/2026, 09:23");
    assert.equal(formatDbTimeIst("2026-12-31 20:00:00", 0), "01/01/2027, 01:30");
    assert.equal(formatDbTimeIst(null, 330), "—");
  });
});

describe("what a message was about", () => {
  it("names it and links where a page exists", () => {
    assert.deepEqual(relatedLabel("receipt", "12"), { label: "Fee receipt #12", href: "/fees/receipts/12" });
    assert.deepEqual(relatedLabel("user_account", 5), { label: "Login account #5", href: null });
    assert.deepEqual(relatedLabel("test_email", null), { label: "Test email", href: null });
    assert.deepEqual(relatedLabel("hostel_room", "3"), { label: "Hostel room #3", href: null });
    assert.equal(relatedLabel(null, 1), null);
  });
});

describe("email setup and errors in words", () => {
  it("describes the setup", () => {
    assert.equal(describeEmailSetup({ driver: "mock", host: "x", from: "" }).ok, false);
    assert.equal(describeEmailSetup({ driver: "smtp", host: "", from: "" }).ok, false);
    const ok = describeEmailSetup({ driver: "smtp", host: "smtp.gmail.com", from: "College <a@b.c>" });
    assert.equal(ok.ok, true);
    assert.match(ok.text, /smtp\.gmail\.com from College <a@b\.c>/);
  });
  it("explains common failures", () => {
    assert.match(friendlyOutboxError("SMTP_HOST is not configured (set ...)") ?? "", /not set up/);
    assert.match(friendlyOutboxError("Invalid login: 535-5.7.8 Username and Password not accepted") ?? "", /refused the email account/);
    assert.match(friendlyOutboxError("connect ETIMEDOUT 1.2.3.4:587") ?? "", /Couldn't reach/);
    assert.equal(friendlyOutboxError("weird"), "weird");
    assert.equal(friendlyOutboxError(null), null);
  });
});
