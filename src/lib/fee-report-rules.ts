/**
 * Which fees a payment paid for (pure). The split is saved with the payment (`payment_head`),
 * so the report of an old month does not change when a bill changes later. Amounts are paise.
 */

export type ReportLine = { headId: number | null; source: string | null; amountPaise: number };
/** Paise per bucket: "head:<id>", "late_fine" or "other". */
export type Buckets = ReadonlyMap<string, number>;
export type HeadPart = { bucket: string; paise: number };

/** The bucket of one line of a bill; null for a discount, which is no fee. */
export function bucketOfLine(line: Pick<ReportLine, "headId" | "source">): string | null {
  if (line.source === "concession" || line.source === "scholarship") return null;
  if (line.source === "late_fine") return "late_fine";
  return line.headId ? `head:${line.headId}` : "other";
}

/** What a bill charges for each fee. */
export function chargedPerBucket(lines: readonly ReportLine[]): Map<string, number> {
  const out = new Map<string, number>();
  for (const l of lines) {
    const b = bucketOfLine(l);
    if (b) out.set(b, (out.get(b) ?? 0) + l.amountPaise);
  }
  return out;
}

/**
 * Splits an amount over the weights so the parts add up exactly (largest remainder, ties to the
 * earlier bucket). Without weights all of it is "other".
 */
export function splitByWeights(amountPaise: number, weights: Buckets): HeadPart[] {
  if (amountPaise === 0) return [];
  const list = [...weights].filter(([, w]) => w > 0);
  const total = list.reduce((n, [, w]) => n + w, 0);
  if (total === 0) return [{ bucket: "other", paise: amountPaise }];
  const sign = amountPaise < 0 ? -1 : 1;
  const parts = list.map(([bucket, w], i) => {
    const exact = (Math.abs(amountPaise) * w) / total;
    return { i, bucket, paise: Math.floor(exact), rest: exact - Math.floor(exact) };
  });
  let left = Math.abs(amountPaise) - parts.reduce((n, p) => n + p.paise, 0);
  for (const p of [...parts].sort((a, b) => b.rest - a.rest || a.i - b.i)) {
    if (left <= 0) break;
    p.paise += 1;
    left -= 1;
  }
  return parts.filter((p) => p.paise > 0).map((p) => ({ bucket: p.bucket, paise: sign * p.paise }));
}

const sum = (m: Buckets) => [...m.values()].reduce((n, x) => n + Math.max(0, x), 0);
const less = (a: Buckets, b: Buckets) => new Map([...a].map(([k, v]) => [k, Math.max(0, v - (b.get(k) ?? 0))]));

/** Fills one group of buckets after the other, each up to its limit; what no group takes comes back. */
function fill(amountPaise: number, groups: readonly Buckets[], out: Map<string, number>): number {
  let left = amountPaise;
  for (const g of groups) {
    const take = Math.min(left, sum(g));
    if (take <= 0) continue;
    for (const p of splitByWeights(take, g)) out.set(p.bucket, (out.get(p.bucket) ?? 0) + p.paise);
    left -= take;
  }
  return left;
}
const asParts = (m: Map<string, number>, sign: 1 | -1): HeadPart[] =>
  [...m].filter(([, p]) => p > 0).map(([bucket, p]) => ({ bucket, paise: sign * p }));

/**
 * Money that came in. What paid a charge with its own last date (`charges`) goes to that charge,
 * the rest is shared over what is still unpaid of the other fees.
 */
export function splitPayment(x: {
  amountPaise: number;
  charged: Buckets;
  /** Paid before this payment. */
  paid: Buckets;
  /** Charges with a last date of their own: what this payment paid of each, and what is left of it. */
  charges?: ReadonlyArray<{ bucket: string; paidPaise: number; leftPaise: number }>;
}): HeadPart[] {
  const out = new Map<string, number>();
  const unpaid = less(x.charged, x.paid);
  let left = x.amountPaise;
  for (const c of x.charges ?? []) {
    const take = Math.min(left, c.paidPaise, unpaid.get(c.bucket) ?? 0);
    if (take <= 0) continue;
    out.set(c.bucket, (out.get(c.bucket) ?? 0) + take);
    unpaid.set(c.bucket, unpaid.get(c.bucket)! - take);
    left -= take;
  }
  const waiting = new Map<string, number>();
  for (const c of x.charges ?? []) waiting.set(c.bucket, (waiting.get(c.bucket) ?? 0) + c.leftPaise);
  const others = less(unpaid, waiting);
  left = fill(left, [others, less(unpaid, others)], out);
  for (const p of splitByWeights(left, x.charged)) out.set(p.bucket, (out.get(p.bucket) ?? 0) + p.paise);
  return asParts(out, 1);
}

/**
 * Money that goes back: first from fees paid above what they cost now (a caution deposit that was
 * taken off the bill, a charge that was cancelled), then from the paid fees, deposits last.
 */
export function splitRefund(x: { amountPaise: number; charged: Buckets; paid: Buckets; deposits: ReadonlySet<string> }): HeadPart[] {
  const out = new Map<string, number>();
  const paid = new Map([...x.paid].filter(([, p]) => p > 0));
  const over = new Map([...paid].map(([b, p]) => [b, Math.max(0, p - Math.max(0, x.charged.get(b) ?? 0))]));
  const rest = less(paid, over);
  const of = (deposit: boolean) => new Map([...rest].filter(([b]) => x.deposits.has(b) === deposit));
  const left = fill(x.amountPaise, [over, of(false), of(true)], out);
  for (const p of splitByWeights(left, x.charged)) out.set(p.bucket, (out.get(p.bucket) ?? 0) + p.paise);
  return asParts(out, -1);
}
