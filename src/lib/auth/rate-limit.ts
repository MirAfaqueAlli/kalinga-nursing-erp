import { headers } from "next/headers";

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
};

type Bucket = {
  timestamps: number[];
};

const WINDOW_MS = 15 * 60 * 1000; // 15 minutes
const MAX_ATTEMPTS_PER_ACCOUNT = 5;
const MAX_ATTEMPTS_PER_IP = 20;

type GlobalWithRateLimiter = typeof globalThis & {
  __erpLoginBuckets?: Map<string, Bucket>;
};

const globalRef = globalThis as GlobalWithRateLimiter;
const buckets = globalRef.__erpLoginBuckets ?? new Map<string, Bucket>();
if (process.env.NODE_ENV !== "production") {
  globalRef.__erpLoginBuckets = buckets;
}

function prune(bucket: Bucket, now: number, windowMs: number): number[] {
  const cutoff = now - windowMs;
  bucket.timestamps = bucket.timestamps.filter((t) => t > cutoff);
  return bucket.timestamps;
}

export function createLoginRateLimiter(
  store: Map<string, Bucket> = buckets,
  options?: {
    windowMs?: number;
    maxPerAccount?: number;
    maxPerIp?: number;
  },
) {
  const windowMs = options?.windowMs ?? WINDOW_MS;
  const maxPerAccount = options?.maxPerAccount ?? MAX_ATTEMPTS_PER_ACCOUNT;
  const maxPerIp = options?.maxPerIp ?? MAX_ATTEMPTS_PER_IP;

  function checkKey(key: string, max: number, now: number): RateLimitResult {
    const bucket = store.get(key);
    if (!bucket) {
      return { allowed: true, retryAfterSeconds: 0, remaining: max };
    }
    const valid = prune(bucket, now, windowMs);
    if (valid.length === 0) {
      store.delete(key);
      return { allowed: true, retryAfterSeconds: 0, remaining: max };
    }
    if (valid.length >= max) {
      const oldest = valid[0];
      const retryAfterSeconds = Math.max(1, Math.ceil((oldest + windowMs - now) / 1000));
      return { allowed: false, retryAfterSeconds, remaining: 0 };
    }
    return {
      allowed: true,
      retryAfterSeconds: 0,
      remaining: Math.max(0, max - valid.length),
    };
  }

  function recordKey(key: string, now: number): void {
    const bucket = store.get(key) ?? { timestamps: [] };
    prune(bucket, now, windowMs);
    bucket.timestamps.push(now);
    store.set(key, bucket);
  }

  return {
    check(ip: string, identifier: string, now = Date.now()): RateLimitResult {
      const normId = identifier.trim().toLowerCase();
      const ipRes = checkKey(`ip:${ip}`, maxPerIp, now);
      if (!ipRes.allowed) return ipRes;
      const acctRes = checkKey(`acct:${ip}:${normId}`, maxPerAccount, now);
      if (!acctRes.allowed) return acctRes;
      return {
        allowed: true,
        retryAfterSeconds: 0,
        remaining: Math.min(ipRes.remaining, acctRes.remaining),
      };
    },
    recordFailure(ip: string, identifier: string, now = Date.now()): void {
      const normId = identifier.trim().toLowerCase();
      recordKey(`ip:${ip}`, now);
      recordKey(`acct:${ip}:${normId}`, now);
    },
    clearSuccess(ip: string, identifier: string): void {
      const normId = identifier.trim().toLowerCase();
      store.delete(`acct:${ip}:${normId}`);
    },
    resetAll(): void {
      store.clear();
    },
  };
}

export const loginRateLimiter = createLoginRateLimiter();

export async function getRequestIp(): Promise<string> {
  try {
    const hdrs = await headers();
    const xff = hdrs.get("x-forwarded-for");
    if (xff) {
      const first = xff.split(",")[0]?.trim();
      if (first) return first.slice(0, 45);
    }
    const realIp = hdrs.get("x-real-ip")?.trim();
    if (realIp) return realIp.slice(0, 45);
    return "127.0.0.1";
  } catch {
    return "local";
  }
}
