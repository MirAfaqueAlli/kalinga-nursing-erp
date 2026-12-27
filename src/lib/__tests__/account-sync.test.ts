import assert from "node:assert/strict";
import { describe, it } from "node:test";

import { loginSyncNote, STUDENT_ROLE_NAME, studentKeepsLogin } from "../users/account-sync-rules";

describe("student login follows status", () => {
  it("dropped students lose the login; others keep it", () => {
    assert.equal(studentKeepsLogin("dropped"), false);
    assert.equal(studentKeepsLogin("Dropped"), false);
    for (const s of ["active", "promoted", "detained", "passed_out", "alumni", null, undefined]) {
      assert.equal(studentKeepsLogin(s), true, String(s));
    }
  });
  it("the Student role is named as admission creates it", () => {
    assert.equal(STUDENT_ROLE_NAME, "Student");
  });
});

describe("loginSyncNote", () => {
  it("says nothing when nothing changed", () => {
    assert.equal(loginSyncNote("unchanged", "unchanged"), "");
    assert.equal(loginSyncNote("no_login", "no_login"), "");
  });
  it("explains each change", () => {
    assert.match(loginSyncNote("off", "unchanged"), /switched off/);
    assert.match(loginSyncNote("on", "updated"), /switched on again.*email updated/i);
    assert.match(loginSyncNote("kept_last_admin", "unchanged"), /last active Super Admin/);
    assert.match(loginSyncNote("unchanged", "taken"), /another login already uses/);
  });
});

describe("session cookie", () => {
  it("is tied to the password: a new password ends old sessions", async () => {
    process.env.DATABASE_URL ??= "mysql://test@localhost/test";
    process.env.AUTH_SECRET ??= "test-secret-at-least-16-chars";
    const { decodeSession, encodeSession, passwordFingerprint } = await import("../auth/session");

    const token = encodeSession(7, "$2a$10$oldhash", "long");
    const decoded = decodeSession(token);
    assert.deepEqual(decoded, { userId: 7, pw: passwordFingerprint("$2a$10$oldhash"), remember: "long" });
    assert.notEqual(decoded?.pw, passwordFingerprint("$2a$10$newhash"));
    // The fingerprint doesn't reveal the hash.
    assert.ok(!token.includes("oldhash"));
    assert.ok(!Buffer.from(token.split(".")[0], "base64url").toString().includes("oldhash"));
  });

  it("rejects tampered and old-style cookies", async () => {
    const { decodeSession, encodeSession } = await import("../auth/session");
    const [payload, sig] = encodeSession(7, "h").split(".");
    const forged = Buffer.from(JSON.stringify({ userId: 1, pw: "x", r: "long" })).toString("base64url");
    assert.equal(decodeSession(`${forged}.${sig}`), null);
    assert.equal(decodeSession(`${payload}.bad`), null);
    assert.equal(decodeSession("nonsense"), null);
  });
});
