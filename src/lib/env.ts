import { z } from "zod";

const envSchema = z.object({
  DATABASE_URL: z.string().min(1, "DATABASE_URL is required"),
  AUTH_SECRET: z.string().min(16, "AUTH_SECRET must be at least 16 chars"),
  APP_NAME: z.string().default("Nursing College ERP"),
  APP_BASE_URL: z.string().url().default("http://localhost:3000"),
  APP_TIMEZONE: z.string().default("Asia/Kolkata"),
  UPLOAD_DIR: z.string().default("./uploads"),
  STORAGE_DRIVER: z.enum(["local", "s3"]).default("local"),
  DEFAULT_CURRENCY: z.string().default("INR"),
  SMTP_DRIVER: z.enum(["smtp", "mock"]).default("smtp"),
  SMTP_HOST: z.string().optional().default(""),
  SMTP_PORT: z.coerce.number().int().positive().default(587),
  SMTP_SECURE: z
    .enum(["true", "false", "1", "0", ""])
    .optional()
    .default("false")
    .transform((v) => v === "true" || v === "1"),
  SMTP_USER: z.string().optional().default(""),
  SMTP_PASS: z.string().optional().default(""),
  SMTP_FROM: z.string().default("Nursing College ERP <no-reply@college.local>"),
  OUTBOX_CRON_SECRET: z.string().optional().default(""),
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
});

const parsed = envSchema.safeParse(process.env);

if (!parsed.success) {
  console.error(
    "Invalid environment variables:",
    JSON.stringify(parsed.error.issues, null, 2),
  );
  throw new Error("Invalid environment variables");
}

export const env = parsed.data;
