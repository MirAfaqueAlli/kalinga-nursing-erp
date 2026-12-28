"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAuth, requirePermission } from "@/lib/auth";
import {
  LibraryError,
  cancelReservation,
  renewLoan,
  reserveBook,
} from "@/lib/library";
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

function revalidateLibrary() {
  revalidatePath("/library", "layout");
  revalidatePath("/dashboard");
}

// ---- Reservations at the desk ------------------------------------------------

export async function staffCancelReservationAction(formData: FormData): Promise<void> {
  const session = await requirePermission("library.circulation.manage");
  const reservationId = Number(formData.get("reservationId"));
  const path = back(formData, "/library/circulation");
  const result = await attempt(() => cancelReservation({ reservationId, actorUserId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateLibrary();
  ok(path, "Reservation cancelled.");
}

// ---- Self-service (students and staff) ----------------------------------------

export async function reserveBookAction(formData: FormData): Promise<void> {
  const session = await requireAuth();
  const path = back(formData, "/library/my");
  const bookId = Number(formData.get("bookId"));
  const result = await attempt(() => reserveBook({ userId: session.userId, bookId, actorUserId: session.userId }));
  if ("error" in result) err(path, result.error);
  revalidateLibrary();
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
