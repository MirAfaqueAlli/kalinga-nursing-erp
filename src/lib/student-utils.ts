import {
  createCipheriv,
  createDecipheriv,
  createHash,
  randomBytes,
} from "node:crypto";

const ENC_PREFIX = "enc:v1:";

export function deriveEncryptionKey(secret: string): Buffer {
  return createHash("sha256").update(secret, "utf8").digest();
}

export function maskSensitiveNumber(
  raw: string | null | undefined,
): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  const compact = trimmed.replace(/[\s-]+/g, "");
  if (compact.length <= 4) {
    return "X".repeat(compact.length);
  }
  const last4 = compact.slice(-4);
  if (/^\d{12}$/.test(compact)) {
    return `XXXX-XXXX-${last4}`;
  }
  return `${"X".repeat(compact.length - 4)}${last4}`;
}

export function encryptSensitiveValue(
  plaintext: string,
  secret: string,
): string {
  const clean = plaintext.trim();
  if (!clean) return "";
  if (clean.startsWith(ENC_PREFIX)) return clean;

  const key = deriveEncryptionKey(secret);
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const encrypted = Buffer.concat([
    cipher.update(clean, "utf8"),
    cipher.final(),
  ]);
  const tag = cipher.getAuthTag();

  return `${ENC_PREFIX}${iv.toString("base64")}:${tag.toString("base64")}:${encrypted.toString("base64")}`;
}

export function decryptSensitiveValue(
  stored: string | null | undefined,
  secret: string,
): string | null {
  if (!stored) return null;
  const trimmed = stored.trim();
  if (!trimmed) return null;
  if (!trimmed.startsWith(ENC_PREFIX)) {
    return trimmed;
  }

  const parts = trimmed.slice(ENC_PREFIX.length).split(":");
  if (parts.length !== 3) return null;

  try {
    const iv = Buffer.from(parts[0], "base64");
    const tag = Buffer.from(parts[1], "base64");
    const data = Buffer.from(parts[2], "base64");
    const key = deriveEncryptionKey(secret);
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(data), decipher.final()]);
    return decrypted.toString("utf8");
  } catch {
    return null;
  }
}

export {
  formatAdmissionNumber,
  formatRollNumber,
  programmeShortCode,
  toShortCode,
} from "./number-formats";

export function computeEducationPercentage(
  obtained: number | null,
  total: number | null,
  explicitPct?: number | null,
): number | null {
  if (obtained != null && total != null && total > 0) {
    if (obtained < 0 || obtained > total) {
      throw new Error(
        "Marks obtained cannot exceed total marks or be negative.",
      );
    }
    return Number(((obtained / total) * 100).toFixed(2));
  }
  if (explicitPct != null) {
    if (!Number.isFinite(explicitPct) || explicitPct < 0 || explicitPct > 100) {
      throw new Error("Percentage must be between 0 and 100.");
    }
    return Number(explicitPct.toFixed(2));
  }
  return null;
}
