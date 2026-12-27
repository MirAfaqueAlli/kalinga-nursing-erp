"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requireAuth, requirePermission } from "@/lib/auth";
import { isIsoDate } from "@/lib/clinical-rules";
import {
  LibraryError,
  addCopies,
  billPendingFine,
  cancelReservation,
  createBook,
  issueBook,
  markLoanLost,
  renewLoan,
  reserveBook,
  returnBook,
  saveCategory,
  setBookActive,
  updateBook,
  updateCopy,
  updateMember,
  waiveFine,
  type BookInput,
} from "@/lib/library";
import { isDamageChargeKind } from "@/lib/library-ops-rules";
import { formatRupees } from "@/lib/library-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

function redirectWith(path: string, kind: "error" | "notice", message: string): never {
  const clean = path
    .replace(/[?&](error|notice)=[^&]*/g, "")
    .replace(/\?&/, "?")
    .replace(/\?$/, "");
  const sep = clean.includes("?") ? "&" : "?";
  redirect(`${clean}${sep}${kind}=${encodeURIComponent(message)}`);
}
function err(path: string, message: string): never {
  redirectWith(path, "error", message);
}
function ok(path: string, message: string): never {
  redirectWith(path, "notice", message);
}

function back(formData: FormData, fallback: string): string {
  const raw = formData.get("returnTo");
  if (typeof raw === "string" && raw.startsWith("/library") && !raw.startsWith("//")) return raw;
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

const text = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .transform((v) => (v ? v : null));

const optionalNumber = z
  .union([z.literal(""), z.coerce.number()])
  .optional()
  .transform((v) => (typeof v === "number" ? v : null));

function revalidateLibrary(bookId?: number | null) {
  for (const p of ["/library", "/library/catalog", "/library/circulation", "/library/overdue", "/library/my", "/dashboard"]) {
    revalidatePath(p);
  }
  if (bookId) revalidatePath(`/library/catalog/${bookId}`);
}

// ---- Catalog -----------------------------------------------------------------

const bookSchema = z.object({
  title: z.string().trim().min(2, "Title is required").max(255),
  author: text(255),
  publisher: text(255),
  edition: text(50),
  isbn: text(30),
  callNo: text(50),
  publicationYear: optionalNumber,
  categoryId: z.coerce.number().int().positive("Choose a category"),
  courseId: optionalNumber,
});

function readBook(formData: FormData): { data: BookInput } | { error: string } {
  const parsed = bookSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Check the form." };
  return { data: { ...parsed.data, courseId: parsed.data.courseId || null } };
}

export async function createBookAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const path = "/library/catalog";
  const input = readBook(formData);
  if ("error" in input) err(path, input.error);
  const result = await attempt(() => createBook(input.data, session.userId));
  if ("error" in result) err(path, result.error);
  revalidateLibrary(result.value);
  ok(`/library/catalog/${result.value}`, "Book added. Now add its copies with accession numbers.");
}

export async function updateBookAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const bookId = Number(formData.get("bookId"));
  const path = `/library/catalog/${bookId}`;
  const input = readBook(formData);
  if ("error" in input) err(path, input.error);
  const result = await attempt(() => updateBook(bookId, input.data, session.userId));
  if ("error" in result) err(path, result.error);
  revalidateLibrary(bookId);
  ok(path, "Book details saved.");
}

export async function toggleBookAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const bookId = Number(formData.get("bookId"));
  const active = formData.get("active") === "1";
  const path = `/library/catalog/${bookId}`;
  const result = await attempt(() => setBookActive(bookId, active, session.userId));
  if ("error" in result) err(path, result.error);
  revalidateLibrary(bookId);
  ok(path, active ? "Book restored to the catalog." : "Book withdrawn from the catalog. Waiting reservations were cancelled.");
}

export async function saveCategoryAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const path = back(formData, "/library/catalog");
  const categoryId = Number(formData.get("categoryId")) || null;
  const name = String(formData.get("name") ?? "");
  const isActive = formData.get("isActive") !== "0";
  const result = await attempt(() => saveCategory({ categoryId, name, isActive, actorUserId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateLibrary();
  ok(path, categoryId ? "Category saved." : "Category added.");
}

const copiesSchema = z.object({
  bookId: z.coerce.number().int().positive(),
  startAccession: z.string().trim().min(1, "Enter the accession number"),
  count: z.coerce.number().int().min(1, "Add at least one copy").max(200, "At most 200 copies at once"),
  rackLocation: text(100),
  price: optionalNumber,
  acquiredOn: text(10),
  isReference: z.string().optional(),
});

export async function addCopiesAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const bookId = Number(formData.get("bookId"));
  const path = `/library/catalog/${bookId}`;
  const parsed = copiesSchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) err(path, parsed.error.issues[0]?.message ?? "Check the form.");
  const d = parsed.data;
  if (d.acquiredOn && !isIsoDate(d.acquiredOn)) err(path, "Enter a valid acquisition date.");
  const result = await attempt(() =>
    addCopies({
      bookId: d.bookId,
      startAccession: d.startAccession,
      count: d.count,
      rackLocation: d.rackLocation,
      price: d.price,
      isReference: d.isReference === "on",
      acquiredOn: d.acquiredOn,
      actorUserId: session.userId,
    }),
  );
  if ("error" in result) err(path, result.error);
  const nums = result.value;
  revalidateLibrary(bookId);
  ok(path, `${nums.length} cop${nums.length === 1 ? "y" : "ies"} added: ${nums.length > 3 ? `${nums[0]} – ${nums[nums.length - 1]}` : nums.join(", ")}.`);
}

const copySchema = z.object({
  copyId: z.coerce.number().int().positive(),
  rackLocation: text(100),
  price: optionalNumber,
  remarks: text(255),
  status: z.string().trim().min(1),
  isReference: z.string().optional(),
});

export async function updateCopyAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.catalog.manage");
  const path = back(formData, "/library/catalog");
  const parsed = copySchema.safeParse(Object.fromEntries(formData));
  if (!parsed.success) err(path, parsed.error.issues[0]?.message ?? "Check the form.");
  const d = parsed.data;
  const result = await attempt(() =>
    updateCopy({ ...d, isReference: d.isReference === "on", actorUserId: session.userId }),
  );
  if ("error" in result) err(path, result.error);
  revalidateLibrary(result.value);
  ok(path, "Copy saved.");
}

// ---- Circulation (library staff) ---------------------------------------------

export async function issueBookAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.circulation.manage");
  const memberUserId = Number(formData.get("memberUserId"));
  const accessionNo = String(formData.get("accessionNo") ?? "").trim();
  const path = `/library/circulation?user=${memberUserId}`;
  if (!memberUserId) err("/library/circulation", "Find the member first.");
  if (!accessionNo) err(path, "Enter or scan the accession number.");
  const result = await attempt(() => issueBook({ memberUserId, accessionNo, actorUserId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateLibrary();
  ok(path, `Issued “${result.value.title}” (${accessionNo}). Due back ${formatIndiaDate(result.value.dueOn)}.`);
}

export async function returnBookAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.circulation.manage");
  const accessionNo = String(formData.get("accessionNo") ?? "").trim();
  const path = back(formData, "/library/circulation");
  if (!accessionNo) err(path, "Enter or scan the accession number.");
  const damaged = formData.get("damaged") === "on";
  const kindRaw = String(formData.get("damageCharge") ?? "none");
  const damageKind = isDamageChargeKind(kindRaw) ? kindRaw : "none";
  const repairRaw = String(formData.get("damageAmount") ?? "").trim();
  if (damaged && damageKind === "amount" && !/^\d+(\.\d{1,2})?$/.test(repairRaw)) err(path, "Enter the repair charge in rupees.");
  const result = await attempt(() =>
    returnBook({
      accessionNo,
      damaged,
      damageCharge: damaged ? { kind: damageKind, amountRupees: repairRaw ? Number(repairRaw) : null } : undefined,
      actorUserId: session.userId,
    }),
  );
  if ("error" in result) err(path, result.error);
  const r = result.value;
  const parts = [`Returned “${r.title}” from ${r.memberName}.`];
  if (r.daysLate > 0) parts.push(`${r.daysLate} day${r.daysLate === 1 ? "" : "s"} late.`);
  if (r.fine) {
    parts.push(
      r.fine.invoiced
        ? `Fine ${formatRupees(r.fine.amount)} added to the fee invoice.`
        : `Fine ${formatRupees(r.fine.amount)} recorded; it could not be billed yet (see Overdue & fines).`,
    );
  }
  if (r.damage) {
    parts.push(
      r.damage.invoiced
        ? `Damage charge ${formatRupees(r.damage.amount)} added to the fee invoice.`
        : `Damage charge ${formatRupees(r.damage.amount)} recorded; it could not be billed yet (see Overdue & fines).`,
    );
  } else if (damaged) {
    parts.push("Copy set aside as damaged.");
  }
  if (r.heldFor) parts.push(`Keep this copy aside: it is now held for ${r.heldFor}.`);
  revalidateLibrary();
  ok(path, parts.join(" "));
}

export async function renewLoanAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.circulation.manage");
  const issueId = Number(formData.get("issueId"));
  const path = back(formData, "/library/circulation");
  const result = await attempt(() => renewLoan({ issueId, actorUserId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateLibrary();
  ok(path, `Renewed. New due date ${formatIndiaDate(result.value)}.`);
}

export async function markLostAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.circulation.manage");
  const issueId = Number(formData.get("issueId"));
  const path = back(formData, "/library/circulation");
  if (formData.get("confirm") !== "on") err(path, "Tick the box to confirm the book is lost.");
  const result = await attempt(() => markLoanLost({ issueId, actorUserId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateLibrary();
  const { total, invoiced } = result.value;
  ok(
    path,
    total > 0
      ? `Marked lost. Charges ${formatRupees(total)} ${invoiced ? "added to the fee invoice" : "recorded (not yet billed)"}.`
      : "Marked lost.",
  );
}

export async function staffCancelReservationAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.circulation.manage");
  const reservationId = Number(formData.get("reservationId"));
  const path = back(formData, "/library/circulation");
  const result = await attempt(() => cancelReservation({ reservationId, actorUserId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateLibrary();
  ok(path, "Reservation cancelled.");
}

export async function updateMemberAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.member.manage");
  const userId = Number(formData.get("memberUserId"));
  const path = `/library/circulation?user=${userId}`;
  const status = formData.get("status") === "blocked" ? "blocked" : "active";
  const maxBooks = Number(formData.get("maxBooks") || 0);
  const validTill = String(formData.get("validTill") ?? "").trim() || null;
  if (validTill && !isIsoDate(validTill)) err(path, "Enter a valid date.");
  const result = await attempt(() => updateMember({ userId, status, maxBooks, validTill, actorUserId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateLibrary();
  ok(path, "Membership saved.");
}

// ---- Fines -------------------------------------------------------------------

export async function waiveFineAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.fine.waive");
  const path = back(formData, "/library/overdue");
  const result = await attempt(() =>
    waiveFine({ fineId: Number(formData.get("fineId")), reason: String(formData.get("reason") ?? ""), actorUserId: session.userId }),
  );
  if ("error" in result) err(path, result.error);
  revalidateLibrary();
  ok(path, "Fine waived.");
}

export async function billFineAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.circulation.manage");
  const path = back(formData, "/library/overdue");
  const result = await attempt(() => billPendingFine({ fineId: Number(formData.get("fineId")), actorUserId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateLibrary();
  ok(path, "Fine added to the fee invoice.");
}

// ---- Self-service (students and staff) ----------------------------------------

export async function reserveBookAction(formData: FormData): Promise<void> {
  const session = await requireAuth();
  const path = back(formData, "/library/my");
  const bookId = Number(formData.get("bookId"));
  const result = await attempt(() => reserveBook({ userId: session.userId, bookId, actorUserId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateLibrary(bookId);
  ok(path, "Reserved. You will see it under “Ready to collect” when a copy is held for you.");
}

export async function cancelMyReservationAction(formData: FormData): Promise<void> {
  const session = await requireAuth();
  const result = await attempt(() =>
    cancelReservation({
      reservationId: Number(formData.get("reservationId")),
      actorUserId: session.userId,
      selfUserId: session.userId,
    }),
  );
  if ("error" in result) err("/library/my", result.error);
  revalidateLibrary();
  ok("/library/my", "Reservation cancelled.");
}

export async function renewMyLoanAction(formData: FormData): Promise<void> {
  const session = await requireAuth();
  const result = await attempt(() =>
    renewLoan({ issueId: Number(formData.get("issueId")), actorUserId: session.userId, selfUserId: session.userId }),
  );
  if ("error" in result) err("/library/my", result.error);
  revalidateLibrary();
  ok("/library/my", `Renewed. New due date ${formatIndiaDate(result.value)}.`);
}
