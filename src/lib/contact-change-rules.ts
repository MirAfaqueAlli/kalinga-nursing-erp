/** A student asks for another phone number, email or address; the office accepts it. Without the database. */

export const ADDRESS_FIELDS = ["line1", "village", "postOffice", "district", "state", "pin"] as const;
export type Address = Record<(typeof ADDRESS_FIELDS)[number], string | null>;
export type Contact = { phone: string | null; email: string | null };
export type ChangeKind = "contact" | "address";
export type ChangeStatus = "waiting" | "accepted" | "refused" | "withdrawn";

const MAX: Record<keyof Address, number> = { line1: 255, village: 150, postOffice: 150, district: 150, state: 100, pin: 20 };
const clean = (x: string | null | undefined) => (x ?? "").trim().replace(/\s+/g, " ") || null;

/** The ten digits of an Indian mobile number, or null. */
export function mobileNo(text: string): string | null {
  const digits = text.replace(/[\s()+-]/g, "").replace(/^(?:91|0)(?=\d{10}$)/, "");
  return /^[6-9]\d{9}$/.test(digits) ? digits : null;
}

/** What is new in a phone number and an email; an empty field asks for nothing. */
export function readContact(typed: { phone: string; email: string }, now: Contact): { error: string } | Contact {
  const phone = clean(typed.phone);
  const email = clean(typed.email);
  const no = phone === null ? null : mobileNo(phone);
  const samePhone = phone === null || phone === now.phone || no === (now.phone ? mobileNo(now.phone) : null);
  if (!samePhone && no === null) return { error: "Write the phone number with its 10 digits." };
  const sameEmail = email === null || email.toLowerCase() === (now.email ?? "").toLowerCase();
  if (!sameEmail && (email!.length > 255 || !/^[^\s@,;]+@[^\s@,;]+\.[^\s@,;]{2,}$/.test(email!))) return { error: "Write the whole email address." };
  if (samePhone && sameEmail) return { error: "Nothing is different from what the college has." };
  return { phone: samePhone ? null : no, email: sameEmail ? null : email };
}

/** The address as it should be. */
export function readAddress(typed: Record<keyof Address, string>, now: Address | null): { error: string } | Address {
  const next = Object.fromEntries(ADDRESS_FIELDS.map((f) => [f, clean(typed[f])])) as Address;
  if (!next.line1 && !next.village) return { error: "Write the house, street or village." };
  if (!next.district || !next.state) return { error: "Choose the state and the district." };
  if (!next.pin || !/^[1-9]\d{5}$/.test(next.pin)) return { error: "Write the PIN with its 6 digits." };
  if (ADDRESS_FIELDS.some((f) => (next[f]?.length ?? 0) > MAX[f])) return { error: "That is too long." };
  if (now && ADDRESS_FIELDS.every((f) => clean(now[f]) === next[f])) return { error: "Nothing is different from what the college has." };
  return next;
}

export const addressText = (x: Address): string => ADDRESS_FIELDS.map((f) => x[f]).filter(Boolean).join(", ");

/** What the office compares: how it is now and what the student sent. */
export function changeLines(x: Contact & Address & { kind: ChangeKind }, now: Contact & { address: Address | null }): Array<{ label: string; from: string | null; to: string }> {
  if (x.kind === "address") return [{ label: "Address", from: now.address ? addressText(now.address) || null : null, to: addressText(x) }];
  return [
    ...(x.phone ? [{ label: "Phone", from: now.phone, to: x.phone }] : []),
    ...(x.email ? [{ label: "Email", from: now.email, to: x.email }] : []),
  ];
}

const REFUSED = "Not accepted: ";
/** What is kept with a document the office refused, and read back from there. */
export const refusedRemark = (reason: string) => `${REFUSED}${reason}`;
export const refusedReason = (remark: string | null): string | null => (remark?.startsWith(REFUSED) ? remark.slice(REFUSED.length) : null);
