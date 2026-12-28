"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { withTransaction } from "@/db";
import { requirePermission } from "@/lib/auth";
import { billPendingFine, LibraryError, waiveFine } from "@/lib/library";
import { OUT_PATH, takeOffFees } from "@/lib/library-out";
import { type SettingChange, setSettingIn } from "@/lib/settings";
import { getSettingDef, LATE_FINE_KEYS, parseSettingInput } from "@/lib/settings-registry";

type State = { error: string } | null;

function done(path: string, notice: string): never {
  revalidatePath("/library", "layout");
  revalidatePath("/dashboard");
  redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice)}`);
}

/** `run` may give a message of its own. */
async function save(run: () => Promise<string | void>, saved: string): Promise<State> {
  let notice = saved;
  try {
    notice = (await run()) || saved;
  } catch (e) {
    if (e instanceof LibraryError) return { error: e.message };
    throw e;
  }
  done(`${OUT_PATH}?tab=amounts`, notice);
}

export async function putOnFeesAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId } = await requirePermission("library.circulation.manage");
  return save(() => billPendingFine({ fineId: Number(form.get("fineId")) || 0, actorUserId }), "It is on the student's fees now.");
}

export async function takeOffAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId } = await requirePermission("library.fine.waive");
  return save(() => waiveFine({ fineId: Number(form.get("fineId")) || 0, reason: String(form.get("reason") ?? ""), actorUserId }), "The amount is taken off.");
}

export async function takeOffFeesAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId, username } = await requirePermission("library.fine.unbill");
  return save(() => takeOffFees({ fineId: Number(form.get("fineId")) || 0, reason: String(form.get("reason") ?? ""), actorUserId, username }), "The amount is taken off.");
}

/** The late fine, and from when a book counts as out for long. */
export async function saveFineRulesAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId } = await requirePermission("library.member.manage");
  const changes: SettingChange[] = [];
  for (const key of LATE_FINE_KEYS) {
    const def = getSettingDef(key)!;
    const read = parseSettingInput(def, () => String(form.get(key) ?? ""));
    if (!read.ok) return { error: read.error };
    changes.push({ key, value: read.value, module: def.module, actorUserId });
  }
  await withTransaction(async (tx) => {
    for (const x of changes) await setSettingIn(tx, x);
  });
  done(OUT_PATH, "The rules are saved.");
}
