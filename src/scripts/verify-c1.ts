import { config } from "dotenv";

config({ path: ".env.local" });

import assert from "node:assert/strict";
import { createHash, randomBytes } from "node:crypto";

import bcrypt from "bcryptjs";
import { eq } from "drizzle-orm";

async function main() {
  const { db, pool } = await import("../db");
  const {
    auditLog,
    masterType,
    masterValue,
    messageOutbox,
    messageTemplate,
    permission,
    role,
    systemSetting,
    userAccount,
    userRole,
  } = await import("../db/schema");
  const { recordAudit } = await import("../lib/audit");
  const { hasPermission } = await import("../lib/auth/can");
  const { getMaster, getMasterValue } = await import("../lib/masters");
  const { queueMessage } = await import("../lib/messaging/outbox");
  const { syncPermissionsToDb } = await import("../lib/permission-sync");
  const { getSetting, setSetting } = await import("../lib/settings");
  const { createUserAccount } = await import("../lib/users/create-user-account");

  const suffix = randomBytes(3).toString("hex");
  let createdUserId: number | null = null;
  let createdOutboxId: number | null = null;
  let createdRoleId: number | null = null;
  let createdTypeId: number | null = null;
  const testSettingKey = `test.c1_audit_${suffix}`;

  try {
    // 1. Verify tables & columns exist
    for (const tbl of [
      masterType,
      masterValue,
      systemSetting,
      messageTemplate,
      messageOutbox,
    ]) {
      await db.select().from(tbl).limit(1);
    }

    // 2. Verify startup permission sync
    const syncedCount = await syncPermissionsToDb({ force: true });
    assert.ok(syncedCount >= 55, `Expected >=55 registered permissions, got ${syncedCount}`);
    const permRows = await db
      .select()
      .from(permission)
      .where(eq(permission.code, "core.master.view"))
      .limit(1);
    assert.equal(permRows.length, 1);
    assert.ok(permRows[0].description);

    // 3. Verify Super Admin is_super=1 & implicit permission check
    const superRows = await db
      .select()
      .from(role)
      .where(eq(role.name, "Super Admin"))
      .limit(1);
    assert.equal(superRows[0]?.isSuper, 1);
    assert.equal(hasPermission({ isSuper: true, permissions: [] }, "core.master.view"), true);

    // 4. Verify seeded masters & getMaster/getMasterValue
    const docTypes = await getMaster("document_type");
    assert.ok(docTypes.length >= 5, "Expected seeded document_type values");
    const aadhaar = await getMasterValue("document_type", "aadhaar");
    assert.ok(aadhaar, "Expected aadhaar master value");

    // Verify dynamic master type + hide/deactivate
    const mtRes = await db.insert(masterType).values({
      code: `c1_test_${suffix}`,
      name: `Test Type ${suffix}`,
      isSystem: 0,
    });
    createdTypeId = Number(mtRes[0].insertId);
    const mvRes = await db.insert(masterValue).values({
      masterTypeId: createdTypeId,
      code: "item_a",
      label: "Item A",
      sortOrder: 10,
      isActive: 1,
    });
    const mvId = Number(mvRes[0].insertId);
    assert.equal((await getMaster(`c1_test_${suffix}`)).length, 1);
    await db.update(masterValue).set({ isActive: 0 }).where(eq(masterValue.valueId, mvId));
    assert.equal((await getMaster(`c1_test_${suffix}`)).length, 0);
    assert.equal((await getMaster(`c1_test_${suffix}`, { includeInactive: true })).length, 1);

    // 5. Verify seeded settings & getSetting/setSetting
    const minTheory = await getSetting<number>("attendance.min_percentage_theory", -1);
    assert.ok(minTheory > 0, "Expected seeded attendance.min_percentage_theory");
    await setSetting({ key: testSettingKey, value: 42, module: "test" });
    assert.equal(await getSetting<number>(testSettingKey, -1), 42);

    // 6. Verify custom role + createUserAccount + outbox queueing + reset token + audit IP
    const roleRes = await db.insert(role).values({
      name: `C1 Audit Role ${suffix}`,
      description: "Temporary audit test role",
      isSuper: 0,
      isActive: 1,
    });
    createdRoleId = Number(roleRes[0].insertId);

    const created = await createUserAccount({
      name: `Audit Nurse ${suffix}`,
      email: `audit.${suffix}@example.com`,
      phone: "9876543210",
      roleIds: [createdRoleId],
    });
    createdUserId = created.userId;
    createdOutboxId = created.outboxId;
    assert.ok(created.outboxId, "Expected credentials email to be queued in message_outbox");

    const userRows = await db
      .select()
      .from(userAccount)
      .where(eq(userAccount.userId, createdUserId))
      .limit(1);
    assert.equal(userRows[0].mustChangePassword, 1);
    assert.ok(await bcrypt.compare(created.tempPassword, userRows[0].passwordHash));

    const outboxRows = await db
      .select()
      .from(messageOutbox)
      .where(eq(messageOutbox.id, created.outboxId!))
      .limit(1);
    assert.equal(outboxRows[0].status, "queued");
    assert.ok(outboxRows[0].body.includes(created.username));

    // Verify reset token storage + audit ip
    const tokenHash = createHash("sha256").update(`tok-${suffix}`).digest("hex");
    await db
      .update(userAccount)
      .set({
        passwordResetToken: tokenHash,
        resetExpiresAt: "2099-01-01 00:00:00",
      })
      .where(eq(userAccount.userId, createdUserId));

    await recordAudit({
      userId: createdUserId,
      action: "c1.verify",
      entityName: "user_account",
      entityId: createdUserId,
      ip: "127.0.0.1",
      newValue: { verified: true },
    });

    const auditRows = await db
      .select()
      .from(auditLog)
      .where(eq(auditLog.action, "c1.verify"))
      .limit(1);
    assert.equal(auditRows[0]?.ip, "127.0.0.1");

    // Verify template queueing
    const qId = await queueMessage({
      channel: "email",
      toAddress: `audit.${suffix}@example.com`,
      templateCode: "password_reset",
      variables: {
        name: "Audit",
        username: created.username,
        reset_url: "http://localhost:3000/reset-password?token=x",
        expires_minutes: 60,
        institution_name: "Test College",
      },
      relatedEntity: "c1_verify",
      relatedId: suffix,
    });
    await db.delete(messageOutbox).where(eq(messageOutbox.id, qId));

    console.log("C1 LIVE DB AUDIT PASSED SUCCESSFULLY!");
  } finally {
    // Clean up test rows created during audit
    if (createdOutboxId) {
      await db.delete(messageOutbox).where(eq(messageOutbox.id, createdOutboxId));
    }
    if (createdUserId) {
      await db.delete(auditLog).where(eq(auditLog.userId, createdUserId));
      await db.delete(userRole).where(eq(userRole.userId, createdUserId));
      await db.delete(userAccount).where(eq(userAccount.userId, createdUserId));
    }
    if (createdRoleId) {
      await db.delete(role).where(eq(role.roleId, createdRoleId));
    }
    if (createdTypeId) {
      await db.delete(masterValue).where(eq(masterValue.masterTypeId, createdTypeId));
      await db.delete(masterType).where(eq(masterType.masterTypeId, createdTypeId));
    }
    await db.delete(systemSetting).where(eq(systemSetting.key, testSettingKey));
    await db.delete(auditLog).where(eq(auditLog.entityId, testSettingKey));
    await pool.end();
  }
}

main().catch((err) => {
  console.error("C1 LIVE DB AUDIT FAILED:", err);
  process.exit(1);
});
