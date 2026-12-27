import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { failureKind, isDueAgain, MOST_TRIES, triesAgain, type TriedEmail } from "../messaging/retry-rules";

const mail = (x: Partial<TriedEmail>): TriedEmail => ({ status: "failed", attempts: 1, templateCode: null, error: "connect ECONNREFUSED 1.2.3.4:587", age: 10, ...x });

describe("what went wrong with an email", () => {
  for (const [error, kind] of [
    ["connect ETIMEDOUT 1.2.3.4:587", "server"],
    ["getaddrinfo ENOTFOUND smtp.gmail.com", "server"],
    ["getaddrinfo EAI_AGAIN smtp.gmail.com", "server"],
    ["Greeting never received", "server"],
    ["SMTP_HOST is not configured (set SMTP_HOST or SMTP_DRIVER=mock).", "server"],
    ["Invalid login: 535-5.7.8 Username and Password not accepted.", "server"],
    ["Data command failed: 550-5.4.5 Daily user sending limit exceeded.", "server"],
    ["Can't send mail - all recipients were rejected: 421 4.7.0 Try again later", "server"],
    ["Can't send mail - all recipients were rejected: 550 5.1.1 No such user", "address"],
    ["Can't send mail - all recipients were rejected: 553 5.1.3 not a valid address", "address"],
    ["No recipients defined", "address"],
    ["Can't send mail - all recipients were rejected: 450 4.2.1 mailbox busy", "other"],
    ["Message failed: 452 4.2.2 The recipient's inbox is out of storage", "other"],
    ["Unexpected transport error", "other"],
    [null, "other"],
  ] as const) {
    it(`${error} → ${kind}`, () => assert.equal(failureKind(error), kind));
  }
});

describe("trying again", () => {
  it("waits longer each time and then stops", () => {
    const at = (attempts: number) => [...Array(3000).keys()].find((age) => isDueAgain(mail({ attempts, age })));
    assert.deepEqual([1, 2, 3, 4, 5].map(at), [10, 60, 240, 720, 1800]);
    assert.equal(at(MOST_TRIES), undefined);
  });
  it("sends one that never went out because the ERP was stopped", () => {
    assert.equal(isDueAgain(mail({ status: "queued", attempts: 0, error: null, age: 9 })), false);
    assert.equal(isDueAgain(mail({ status: "queued", attempts: 0, error: null, age: 10 })), true);
  });
  it("leaves emails older than two days, sent and cancelled ones", () => {
    assert.equal(triesAgain(mail({ age: 2 * 24 * 60 })), false);
    assert.equal(triesAgain(mail({ status: "sent" })), false);
    assert.equal(triesAgain(mail({ status: "cancelled" })), false);
  });
  it("doesn't try an address that was refused", () => {
    assert.equal(triesAgain(mail({ error: "550 5.1.1 No such user" })), false);
  });
  it("never sends a password link that no longer works", () => {
    assert.equal(isDueAgain(mail({ templateCode: "password_reset", age: 10 })), true);
    assert.equal(triesAgain(mail({ templateCode: "password_reset", age: 45 })), false);
    assert.equal(triesAgain(mail({ templateCode: "password_reset", attempts: 2, age: 12 })), false);
  });
});
