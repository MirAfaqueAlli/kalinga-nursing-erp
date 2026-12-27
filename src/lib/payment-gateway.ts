import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Pluggable online payment gateway interface required by Chunk C11.
 *
 * TODO: Plug in the nursing college's chosen production payment gateway adapter
 * (e.g., Razorpay, Cashfree, Easebuzz, BillDesk, or HDFC SmartGateway) by setting
 * gateway API credentials in environment variables / SYSTEM_SETTING and returning
 * that adapter from `getPaymentGateway()`.
 */
export interface CreateGatewayOrderInput {
  enrollmentId: number;
  invoiceId: number;
  invoiceNo: string;
  amountRupees: number;
  currency?: string;
  studentName: string;
  studentEmail?: string | null;
  studentPhone?: string | null;
  idempotencyKey: string;
  callbackUrl: string;
}

export interface CreateGatewayOrderOutput {
  gatewayName: string;
  gatewayOrderRef: string;
  amountRupees: number;
  currency: string;
  checkoutUrl: string;
  metadata: Record<string, unknown>;
}

export interface VerifyGatewayCallbackInput {
  gatewayOrderRef: string;
  gatewayPaymentRef: string;
  signature: string;
  amountRupees?: number;
}

export interface VerifyGatewayCallbackOutput {
  verified: boolean;
  gatewayPaymentRef: string;
  gatewayOrderRef: string;
  status: "paid" | "failed";
  failureReason?: string;
}

export interface GatewayWebhookEvent {
  verified: boolean;
  eventType: "payment.captured" | "payment.failed" | "unknown";
  gatewayOrderRef: string;
  gatewayPaymentRef: string;
  amountRupees: number | null;
  idempotencyKey: string | null;
  rawPayload: Record<string, unknown>;
}

export interface PaymentGateway {
  readonly name: string;
  createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderOutput>;
  verifyCallback(input: VerifyGatewayCallbackInput): Promise<VerifyGatewayCallbackOutput>;
  parseWebhook(params: {
    rawBody: string;
    signatureHeader: string | null;
  }): Promise<GatewayWebhookEvent>;
}

function signStubPayload(data: string): string {
  const secret = process.env.AUTH_SECRET || "nursing-erp-stub-gateway-secret";
  return createHmac("sha256", secret).update(data).digest("hex");
}

function safeEqualHex(a: string, b: string): boolean {
  const ab = Buffer.from(a.trim());
  const bb = Buffer.from(b.trim());
  return ab.length === bb.length && timingSafeEqual(ab, bb);
}

/**
 * Deterministic stub implementation for development & QA until the college
 * connects a live merchant gateway adapter.
 */
export class StubPaymentGateway implements PaymentGateway {
  readonly name = "stub";

  async createOrder(input: CreateGatewayOrderInput): Promise<CreateGatewayOrderOutput> {
    const token = randomBytes(5).toString("hex").toUpperCase();
    const gatewayOrderRef = `STUB_ORD_${input.invoiceId}_${token}`;
    const amountRupees = Number(input.amountRupees.toFixed(2));
    const currency = input.currency ?? "INR";
    const expectedSig = signStubPayload(`${gatewayOrderRef}|${amountRupees.toFixed(2)}`);

    return {
      gatewayName: this.name,
      gatewayOrderRef,
      amountRupees,
      currency,
      checkoutUrl: `${input.callbackUrl}?orderRef=${encodeURIComponent(gatewayOrderRef)}&sig=${encodeURIComponent(expectedSig)}`,
      metadata: {
        mode: "stub_simulation",
        expectedCallbackSig: expectedSig,
        invoiceNo: input.invoiceNo,
        idempotencyKey: input.idempotencyKey,
        studentName: input.studentName,
      },
    };
  }

  async verifyCallback(
    input: VerifyGatewayCallbackInput,
  ): Promise<VerifyGatewayCallbackOutput> {
    const amtStr =
      input.amountRupees != null ? Number(input.amountRupees).toFixed(2) : null;
    const expectedWithAmt = amtStr
      ? signStubPayload(`${input.gatewayOrderRef}|${amtStr}`)
      : null;
    const expectedRefOnly = signStubPayload(`${input.gatewayOrderRef}|${input.gatewayPaymentRef}`);

    const valid =
      Boolean(input.signature) &&
      ((expectedWithAmt !== null && safeEqualHex(input.signature, expectedWithAmt)) ||
        safeEqualHex(input.signature, expectedRefOnly));

    if (!valid) {
      return {
        verified: false,
        gatewayOrderRef: input.gatewayOrderRef,
        gatewayPaymentRef: input.gatewayPaymentRef,
        status: "failed",
        failureReason: "Invalid stub gateway callback signature.",
      };
    }

    return {
      verified: true,
      gatewayOrderRef: input.gatewayOrderRef,
      gatewayPaymentRef: input.gatewayPaymentRef,
      status: "paid",
    };
  }

  async parseWebhook(params: {
    rawBody: string;
    signatureHeader: string | null;
  }): Promise<GatewayWebhookEvent> {
    let parsed: Record<string, unknown> = {};
    try {
      parsed = JSON.parse(params.rawBody) as Record<string, unknown>;
    } catch {
      return {
        verified: false,
        eventType: "unknown",
        gatewayOrderRef: "",
        gatewayPaymentRef: "",
        amountRupees: null,
        idempotencyKey: null,
        rawPayload: {},
      };
    }

    const expectedSig = signStubPayload(params.rawBody);
    const verified = Boolean(
      params.signatureHeader && safeEqualHex(params.signatureHeader, expectedSig),
    );

    const eventRaw = String(parsed.event ?? "");
    const eventType: GatewayWebhookEvent["eventType"] =
      eventRaw === "payment.captured"
        ? "payment.captured"
        : eventRaw === "payment.failed"
          ? "payment.failed"
          : "unknown";

    return {
      verified,
      eventType,
      gatewayOrderRef: String(parsed.gatewayOrderRef ?? ""),
      gatewayPaymentRef: String(parsed.gatewayPaymentRef ?? ""),
      amountRupees:
        parsed.amountRupees != null && Number.isFinite(Number(parsed.amountRupees))
          ? Number(parsed.amountRupees)
          : null,
      idempotencyKey:
        typeof parsed.idempotencyKey === "string" ? parsed.idempotencyKey : null,
      rawPayload: parsed,
    };
  }
}

export function computeStubPaymentRefSignature(
  gatewayOrderRef: string,
  gatewayPaymentRef: string,
): string {
  return signStubPayload(`${gatewayOrderRef}|${gatewayPaymentRef}`);
}

export function computeStubWebhookSignature(rawBody: string): string {
  return signStubPayload(rawBody);
}

export function getPaymentGateway(): PaymentGateway {
  // TODO: Switch by system_setting / env when the college chooses Razorpay, Cashfree, or BillDesk.
  return new StubPaymentGateway();
}

export const ONLINE_PAYMENT_OFF = "Fees are paid at the college office.";

/**
 * True only when a real payment company is connected. The stub gives real receipts for
 * money nobody paid, so it stays closed; only the check scripts may open it, never a
 * production server.
 */
export function isOnlinePaymentOn(): boolean {
  if (getPaymentGateway().name !== "stub") return true;
  return process.env.FEES_TEST_PAYMENTS === "1" && process.env.NODE_ENV !== "production";
}
