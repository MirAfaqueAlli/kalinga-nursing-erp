"use server";

import { revalidatePath } from "next/cache";

import { requireAuth } from "@/lib/auth";
import { markAllNoticesReadFor } from "@/lib/notices";
import { markAllUpdatesRead, markUpdatesRead } from "@/lib/user-updates";

/** "Mark all read" in the bell: notices and personal updates. No redirect, the bell updates itself. */
export async function markAllReadFromBell(): Promise<void> {
  const session = await requireAuth();
  await Promise.all([markAllNoticesReadFor(session.userId), markAllUpdatesRead(session.userId)]);
  // The sidebar's unread badge and the notice pages.
  revalidatePath("/", "layout");
}

/** Opening a personal update in the bell marks it read. */
export async function markUpdateReadFromBell(updateId: number): Promise<void> {
  const session = await requireAuth();
  await markUpdatesRead(session.userId, [Number(updateId)]);
}
