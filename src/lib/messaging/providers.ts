import nodemailer, { type Transporter } from "nodemailer";

import { env } from "@/lib/env";

export type SendResult =
  | { ok: true; messageId?: string }
  | { ok: false; error: string };

export interface EmailProvider {
  send(params: {
    to: string;
    subject: string;
    text: string;
    html?: string;
  }): Promise<SendResult>;
  close?(): Promise<void> | void;
}

export interface SmsProvider {
  send(params: {
    to: string;
    body: string;
  }): Promise<SendResult>;
}

export class SmtpEmailProvider implements EmailProvider {
  private transporter: Transporter | null = null;
  private pooled = false;

  constructor(options?: { pooled?: boolean }) {
    this.pooled = Boolean(options?.pooled);
  }

  private getTransporter(): Transporter {
    if (!this.transporter) {
      this.transporter = nodemailer.createTransport({
        host: env.SMTP_HOST,
        port: env.SMTP_PORT,
        secure: env.SMTP_SECURE,
        pool: this.pooled,
        // Somebody may be waiting for the page: the usual 2 minutes are too long.
        connectionTimeout: 15_000,
        greetingTimeout: 15_000,
        socketTimeout: 60_000,
        auth: env.SMTP_USER
          ? { user: env.SMTP_USER, pass: env.SMTP_PASS }
          : undefined,
      });
    }
    return this.transporter;
  }

  async send(params: {
    to: string;
    subject: string;
    text: string;
    html?: string;
  }): Promise<SendResult> {
    if (env.SMTP_DRIVER === "mock") {
      console.info(
        `[outbox:mock-email] to=${params.to} subject=${JSON.stringify(params.subject)}`,
      );
      return { ok: true, messageId: `mock-${Date.now()}` };
    }

    if (!env.SMTP_HOST) {
      return {
        ok: false,
        error: "SMTP_HOST is not configured (set SMTP_HOST or SMTP_DRIVER=mock).",
      };
    }

    try {
      const transporter = this.getTransporter();
      const info = await transporter.sendMail({
        from: env.SMTP_FROM,
        to: params.to,
        subject: params.subject,
        text: params.text,
        html: params.html,
      });

      return { ok: true, messageId: info.messageId };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : "SMTP send error",
      };
    }
  }

  close(): void {
    if (this.transporter) {
      this.transporter.close();
      this.transporter = null;
    }
  }
}

export class StubSmsProvider implements SmsProvider {
  async send(params: { to: string; body: string }): Promise<SendResult> {
    void params;
    return {
      ok: false,
      error: "SMS provider not configured (plug in an SmsProvider adapter).",
    };
  }
}

export function getEmailProvider(options?: { pooled?: boolean }): EmailProvider {
  return new SmtpEmailProvider(options);
}

export function getSmsProvider(): SmsProvider {
  return new StubSmsProvider();
}

export { isSmsProviderConfigured } from "./sms-config";
