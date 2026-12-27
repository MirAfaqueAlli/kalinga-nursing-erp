"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth";
import { isIsoDate } from "@/lib/clinical-rules";
import { LibraryError } from "@/lib/library";
import {
  bulkRenewMemberships,
  closeVerification,
  recordScans,
  removeReadingListEntry,
  saveReadingListEntry,
  startVerification,
} from "@/lib/library-ops";
import { formatIndiaDate } from "@/lib/leave-rules";

function go(path: string, kind: "error" | "notice", message: string): never {
  const sep = path.includes("?") ? "&" : "?";
  redirect(`${path}${sep}${kind}=${encodeURIComponent(message)}`);
}

function back(formData: FormData, fallback: string): string {
  const raw = formData.get("returnTo");
  if (typeof raw === "string" && raw.startsWith("/library") && !raw.startsWith("//")) {
    return raw.replace(/[?&](error|notice)=[^&]*/g, "").replace(/\?&/, "?").replace(/\?$/, "");
  }
  return fallback;
}

async function attempt<T>(fn: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await fn() };
  } catch (e) {
    if (e instanceof LibraryError) return { error: e.message };
    throw e;
  }
}

const str = (formData: FormData, key: string) => String(formData.get(key) ?? "").trim();

// ---- Reading lists -----------------------------------------------------------

export async function saveReadingListAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const courseId = Number(formData.get("courseId"));
  const bookId = Number(formData.get("bookId"));
  const path = back(formData, `/library/reading-lists?course=${courseId}`);
  if (!courseId) go(path, "error", "Choose a course.");
  const result = await attempt(() =>
    saveReadingListEntry({ courseId, bookId, kind: str(formData, "kind"), note: str(formData, "note") || null, actorUserId: session.userId }),
  );
  if ("error" in result) go(path, "error", result.error);
  revalidatePath("/library/reading-lists");
  revalidatePath(`/library/catalog/${bookId}`);
  revalidatePath("/library/my");
  go(path, "notice", "Reading list saved.");
}

export async function removeReadingListAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const path = back(formData, "/library/reading-lists");
  const result = await attempt(() => removeReadingListEntry({ entryId: Number(formData.get("entryId")), actorUserId: session.userId }));
  if ("error" in result) go(path, "error", result.error);
  revalidatePath("/library/reading-lists");
  revalidatePath(`/library/catalog/${result.value.bookId}`);
  revalidatePath("/library/my");
  go(path, "notice", "Removed from the reading list.");
}

// ---- Membership --------------------------------------------------------------

const SKIP_LABELS: Record<string, string> = {
  blocked: "blocked",
  left: "no longer enrolled / not active staff",
  no_expiry: "no expiry date",
  already_valid: "already valid till then or later",
};

export async function bulkRenewAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.member.manage");
  const path = "/library/members";
  const validTill = str(formData, "validTill");
  if (!isIsoDate(validTill)) go(path, "error", "Choose the date memberships should run to.");
  const typeRaw = str(formData, "memberType");
  const memberType = typeRaw === "student" || typeRaw === "staff" ? typeRaw : "all";
  if (formData.get("confirm") !== "on") go(path, "error", "Tick the box to confirm the bulk renewal.");
  const result = await attempt(() => bulkRenewMemberships({ memberType, validTill, actorUserId: session.userId }));
  if ("error" in result) go(path, "error", result.error);
  const { renewed, skipped } = result.value;
  const skippedText = Object.entries(skipped)
    .map(([k, n]) => `${n} ${SKIP_LABELS[k] ?? k}`)
    .join(", ");
  revalidatePath("/library/members");
  revalidatePath("/library/circulation");
  go(path, "notice", `Renewed ${renewed} membership${renewed === 1 ? "" : "s"} to ${formatIndiaDate(validTill)}.${skippedText ? ` Left out: ${skippedText}.` : ""}`);
}

// ---- Stock verification ------------------------------------------------------

export async function startVerificationAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const categoryId = Number(formData.get("categoryId")) || null;
  const result = await attempt(() =>
    startVerification({ title: str(formData, "title"), categoryId, rack: str(formData, "rack") || null, actorUserId: session.userId }),
  );
  if ("error" in result) go("/library/stock", "error", result.error);
  revalidatePath("/library/stock");
  go(`/library/stock?id=${result.value}`, "notice", "Stock verification started. Scan the books on the shelves.");
}

export async function recordScansAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const verificationId = Number(formData.get("verificationId"));
  const path = `/library/stock?id=${verificationId}`;
  const result = await attempt(() => recordScans({ verificationId, text: str(formData, "accessions"), actorUserId: session.userId }));
  if ("error" in result) go(path, "error", result.error);
  const r = result.value;
  const known = r.added - r.unknown.length;
  const parts = [`${known} cop${known === 1 ? "y" : "ies"} scanned.`];
  if (r.repeated > 0) parts.push(`${r.repeated} already scanned.`);
  if (r.unknown.length > 0) parts.push(`Unknown: ${r.unknown.slice(0, 10).join(", ")}${r.unknown.length > 10 ? "…" : ""}.`);
  if (r.onLoan.length > 0) parts.push(`On loan in the system: ${r.onLoan.slice(0, 10).join(", ")}${r.onLoan.length > 10 ? "…" : ""}.`);
  if (r.invalid.length > 0) parts.push(`Not accession numbers: ${r.invalid.slice(0, 5).join(", ")}.`);
  revalidatePath("/library/stock");
  go(path, r.unknown.length > 0 || r.invalid.length > 0 ? "error" : "notice", parts.join(" "));
}

export async function closeVerificationAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const verificationId = Number(formData.get("verificationId"));
  const path = `/library/stock?id=${verificationId}`;
  if (formData.get("confirm") !== "on") go(path, "error", "Tick the box to confirm closing the verification.");
  const result = await attempt(() =>
    closeVerification({
      verificationId,
      markMissingLost: formData.get("markLost") === "on",
      note: str(formData, "note") || null,
      actorUserId: session.userId,
    }),
  );
  if ("error" in result) go(path, "error", result.error);
  const r = result.value;
  for (const p of ["/library/stock", "/library", "/library/catalog"]) revalidatePath(p);
  go(
    path,
    "notice",
    `Closed: ${r.found} of ${r.expected} found, ${r.missing} missing${r.markedLost > 0 ? `, ${r.markedLost} marked lost` : ""}.`,
  );
}
