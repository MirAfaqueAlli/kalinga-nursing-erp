import { headers } from "next/headers";

/**
 * Counts tries in memory. A try is counted when it starts, so that many at the same
 * moment can't all slip through; a right password takes the wrong ones back.
 *
 * Signing in is counted per login, never per address: a whole college shares the address
 * of its Wi-Fi, and wrong passwords of some must not keep everybody else out.
 */

const WINDOW_MS = 15 * 60 * 1000;
/** Wrong passwords for one login from one address. */
const LOGIN_HERE = 5;
/** Wrong passwords for one login from all addresses together: changing the address doesn't help. */
const LOGIN_ANYWHERE = 20;
const RESETS_PER_ACCOUNT = 3;
/** "Forgot password" from one address: a whole class may need it on the first day, and every one is an email. */
const RESETS_PER_ADDRESS = 60;

export type TryResult = { allowed: true } | { allowed: false; retryAfterSeconds: number };
type Limit = readonly [key: string, most: number];

export function createTryCounter(store: Map<string, number[]> = new Map(), windowMs = WINDOW_MS) {
  let sweptAt = 0;

  function recent(key: string, now: number): number[] {
    const times = (store.get(key) ?? []).filter((t) => t > now - windowMs);
    if (times.length > 0) store.set(key, times);
    else store.delete(key);
    return times;
  }

  /** Names nobody asks for again would otherwise stay in memory. */
  function sweep(now: number) {
    if (now - sweptAt < 60_000) return;
    sweptAt = now;
    for (const key of [...store.keys()]) recent(key, now);
  }

  return {
    /** Counts one try under every key, or refuses it when one of them is full. */
    take(limits: readonly Limit[], now = Date.now()): TryResult {
      sweep(now);
      let waitMs = 0;
      for (const [key, most] of limits) {
        const times = recent(key, now);
        // Free again when so many have run out that there is room for one.
        if (times.length >= most) waitMs = Math.max(waitMs, times[times.length - most] + windowMs - now);
      }
      if (waitMs > 0) return { allowed: false, retryAfterSeconds: Math.ceil(waitMs / 1000) };
      for (const [key] of limits) store.set(key, [...recent(key, now), now]);
      return { allowed: true };
    },
    /** Forgets the tries of the first key, under the other keys too. */
    forgive([first, ...others]: readonly Limit[]): void {
      const gone = store.get(first[0]) ?? [];
      store.delete(first[0]);
      for (const [key] of others) {
        const left = [...(store.get(key) ?? [])];
        for (const t of gone) {
          const at = left.indexOf(t);
          if (at >= 0) left.splice(at, 1);
        }
        if (left.length > 0) store.set(key, left);
        else store.delete(key);
      }
    },
  };
}

/** One name for a login, whether the username or the email was typed. */
export const tryName = (userId: number | null | undefined, typed: string): string =>
  userId ? `user:${userId}` : `typed:${typed.trim().toLowerCase().slice(0, 100)}`;

export const loginLimits = (ip: string, name: string): Limit[] => [
  [`here:${ip}|${name}`, LOGIN_HERE],
  [`anywhere:${name}`, LOGIN_ANYWHERE],
];

export const resetLimits = (ip: string, name: string): Limit[] => [
  [`account:${name}`, RESETS_PER_ACCOUNT],
  [`address:${ip}`, RESETS_PER_ADDRESS],
];

// Kept over a reload of the code while developing.
const kept = globalThis as typeof globalThis & { __erpTries?: { login: Map<string, number[]>; reset: Map<string, number[]> } };
const stores = (kept.__erpTries ??= { login: new Map(), reset: new Map() });

export const loginTries = createTryCounter(stores.login);
export const resetTries = createTryCounter(stores.reset);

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
