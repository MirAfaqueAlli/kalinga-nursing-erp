"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth";
import { LibraryError } from "@/lib/library";
import { checkPath, dropUnknown, finishCheck, keepUnknown, type NumberResult, putBack, saveTicks, setClassDone, startCheck, STOCK_PATH, stopCheck, tickCopy, tickNumber } from "@/lib/stock-check";

type State = { error: string } | null;

const RIGHT = "library.catalog.manage";
const num = (f: FormData, key: string) => Number(f.get(key)) || 0;
const isId = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) > 0;

/** What the action gives, or why it was refused. */
async function attempt<T>(run: () => Promise<T>): Promise<{ value: T } | { error: string }> {
  try {
    return { value: await run() };
  } catch (e) {
    if (e instanceof LibraryError) return { error: e.message };
    throw e;
  }
}

function done(path: string, notice: string): never {
  revalidatePath("/library", "layout");
  redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice)}`);
}

export async function startCheckAction(_prev: State, f: FormData): Promise<State> {
  const { userId } = await requirePermission(RIGHT);
  const some = f.get("scope") === "some";
  const classIds = some ? f.getAll("classId").map(Number).filter(isId) : [];
  if (some && classIds.length === 0) return { error: "Choose the classes." };
  const r = await attempt(() => startCheck(classIds, userId));
  if ("error" in r) return r;
  done(checkPath(r.value), "The stock check has begun. Open a class and tick each book you find.");
}

export async function stopCheckAction(_prev: State, f: FormData): Promise<State> {
  const { userId } = await requirePermission(RIGHT);
  const r = await attempt(() => stopCheck(num(f, "checkId"), userId));
  if ("error" in r) return r;
  done(STOCK_PATH, "The stock check is stopped. Nothing was changed.");
}

/** Called while somebody ticks; the page comes back with the ticks of everybody. */
export async function saveTicksAction(checkId: number, ticks: Array<{ copyId: number; on: boolean }>): Promise<State> {
  const { userId } = await requirePermission(RIGHT);
  if (!isId(checkId) || !Array.isArray(ticks) || !ticks.every((t) => isId(t?.copyId) && typeof t.on === "boolean")) return { error: "Load the page again." };
  const r = await attempt(() => saveTicks(checkId, ticks, userId));
  revalidatePath(checkPath(checkId));
  return "error" in r ? r : null;
}

export type NumberState = NumberResult | { kind: "error"; text: string } | { kind: "kept"; no: string } | null;

/** The number typed on top: ticks the book, or asks which one is meant. */
export async function numberAction(_prev: NumberState, f: FormData): Promise<NumberState> {
  const { userId } = await requirePermission(RIGHT);
  const checkId = num(f, "checkId");
  const no = String(f.get("no") ?? "");
  const keep = f.get("keep") === "1";
  const copyId = num(f, "copyId");
  const r = await attempt<NumberState>(async () => {
    if (keep) {
      await keepUnknown(checkId, no, userId);
      return { kind: "kept", no };
    }
    return copyId ? tickCopy(checkId, copyId, userId) : tickNumber(checkId, no, userId);
  });
  revalidatePath(checkPath(checkId));
  return "error" in r ? { kind: "error", text: r.error } : r.value;
}

/** One step in “To look at” or on a class; comes back to the same page. */
async function step(f: FormData, run: (checkId: number, userId: number) => Promise<string | void>): Promise<never> {
  const { userId } = await requirePermission(RIGHT);
  const checkId = num(f, "checkId");
  const show = f.get("show") === "look" ? "?show=look" : "";
  const r = await attempt(() => run(checkId, userId));
  if ("error" in r) redirect(`${checkPath(checkId)}${show ? `${show}&` : "?"}error=${encodeURIComponent(r.error)}`);
  done(`${checkPath(checkId)}${show}`, r.value || "Saved.");
}

export async function putBackAction(f: FormData): Promise<void> {
  await step(f, (checkId, userId) => putBack(checkId, num(f, "copyId"), userId));
}

export async function untickAction(f: FormData): Promise<void> {
  await step(f, async (checkId, userId) => {
    await saveTicks(checkId, [{ copyId: num(f, "copyId"), on: false }], userId);
    return "The tick is taken away.";
  });
}

export async function dropUnknownAction(f: FormData): Promise<void> {
  await step(f, async (checkId) => {
    await dropUnknown(checkId, num(f, "scanId"));
    return "The number is taken off the list.";
  });
}

export async function classDoneAction(f: FormData): Promise<void> {
  const on = f.get("done") === "1";
  await step(f, async (checkId, userId) => {
    await setClassDone(checkId, num(f, "categoryId"), on, userId);
    return on ? "The class is done." : "The class is open again.";
  });
}

export async function finishCheckAction(_prev: State, f: FormData): Promise<State> {
  const { userId } = await requirePermission(RIGHT);
  const checkId = num(f, "checkId");
  const r = await attempt(() => finishCheck({ checkId, lost: f.getAll("lost").map(Number).filter(isId), sign: String(f.get("sign") ?? ""), note: String(f.get("note") ?? ""), actorUserId: userId }));
  if ("error" in r) return r;
  const { missing, lost } = r.value;
  revalidatePath("/dashboard");
  done(checkPath(checkId), missing === 0 ? "Finished. Every book was found." : `Finished. ${missing} not found, ${lost} marked lost.`);
}
