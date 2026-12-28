"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { z } from "zod";

import { requirePermission } from "@/lib/auth";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import { issueBook, LibraryError, markLoanLost, renewLoan, returnBook, updateMember } from "@/lib/library";
import { DESK_PATH, findCopies, type FoundCopy, personPath, undoGiven, undoReturned } from "@/lib/library-desk";
import { COPY_STATUS_LABELS, type CopyStatus, formatRupees } from "@/lib/library-rules";
import { setSetting } from "@/lib/settings";
import { getSettingDef, parseSettingInput } from "@/lib/settings-registry";

type State = { error: string } | null;
const desk = () => requirePermission("library.circulation.manage");
const manage = () => requirePermission("library.member.manage");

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
  revalidatePath("/dashboard");
  redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice)}`);
}

const id = z.coerce.number().int().positive();
const first = (e: z.ZodError) => ({ error: e.issues[0]?.message ?? "Check the form." });
/** The person whose page it was done on; without one it goes back to the start. */
const from = (form: FormData) => {
  const person = id.safeParse(form.get("person"));
  return person.success ? personPath(person.data) : DESK_PATH;
};
/** An amount to pay; empty: nothing. */
const amount = z
  .string()
  .default("")
  .transform((v) => v.replace(/[₹,\s]/g, ""))
  .refine((v) => /^(\d{1,6}(\.\d{1,2})?)?$/.test(v), "Enter the amount in rupees, for example 350.")
  .transform((v) => Number(v) || null);

// ---- Giving ----------------------------------------------------------------------------

export type CopyChoice = { copyId: number; accessionNo: string; title: string; detail: string; problem: string | null };

function whyNot(c: FoundCopy, userId: number): string | null {
  if (c.loan) return `${c.loan.userId === userId ? "This person has it" : `With ${c.loan.name}`} since ${formatIndiaDate(c.loan.issuedOn)}.`;
  if (c.isReference) return "Reference only, it stays in the library.";
  if (c.bookActive !== 1) return "This book is switched off.";
  if (c.status === "on_hold") return c.hold && c.hold.userId !== userId && (c.hold.until ?? "9") >= todayKolkataIso() ? `Kept for ${c.hold.name} until ${formatIndiaDate(c.hold.until)}.` : null;
  return c.status === "available" ? null : `${COPY_STATUS_LABELS[c.status as CopyStatus] ?? c.status}, not on the shelf.`;
}

/** The copies with this number, and why one can't be given. */
export async function lookUpCopiesAction(userId: number, text: string): Promise<CopyChoice[]> {
  await desk();
  const copies = await findCopies(String(text ?? ""));
  return copies.map((c) => ({
    copyId: c.copyId,
    accessionNo: c.accessionNo,
    title: c.title,
    detail: [c.author, c.edition ? `edition ${c.edition}` : null].filter(Boolean).join(", "),
    problem: whyNot(c, Number(userId)),
  }));
}

export async function giveAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId } = await desk();
  const read = z.object({ person: id, copyId: id, issuedOn: z.string() }).safeParse(Object.fromEntries(form));
  if (!read.success) return first(read.error);
  const r = await attempt(() => issueBook({ memberUserId: read.data.person, copyId: read.data.copyId, issuedOn: read.data.issuedOn, actorUserId }));
  if ("error" in r) return r;
  done(from(form), `${r.value.title} (${r.value.accessionNo}) is given to ${r.value.memberName}.${r.value.dueOn ? ` Due on ${formatIndiaDate(r.value.dueOn)}.` : ""}`);
}

// ---- Coming back -----------------------------------------------------------------------

const money = (x: { amount: number; invoiced: boolean } | null, what: string) =>
  x ? ` ${formatRupees(x.amount)}${what}${x.invoiced ? " is on the student's fees" : ", not on the fees yet"}.` : "";

export async function returnAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId } = await desk();
  const read = z.object({ issueId: id, returnedOn: z.string(), damaged: z.string().optional(), charge: amount }).safeParse(Object.fromEntries(form));
  if (!read.success) return first(read.error);
  const damaged = read.data.damaged === "on";
  const r = await attempt(() => returnBook({ issueId: read.data.issueId, returnedOn: read.data.returnedOn, damaged, chargeRupees: damaged ? read.data.charge : null, actorUserId }));
  if ("error" in r) return r;
  const v = r.value;
  done(
    from(form),
    `${v.title} (${v.accessionNo}) is back from ${v.memberName}.${v.daysLate > 0 ? ` ${v.daysLate} ${v.daysLate === 1 ? "day" : "days"} late.` : ""}${money(v.fine, " late fine")}${money(v.damage, " for the damage")}${v.heldFor ? ` Keep it aside for ${v.heldFor}.` : ""}`,
  );
}

export async function renewAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId } = await desk();
  const issueId = id.safeParse(form.get("issueId"));
  if (!issueId.success) return first(issueId.error);
  const r = await attempt(() => renewLoan({ issueId: issueId.data, actorUserId }));
  if ("error" in r) return r;
  done(from(form), `Renewed. New due date ${formatIndiaDate(r.value)}.`);
}

export async function lostAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId } = await desk();
  const read = z.object({ issueId: id, charge: amount }).safeParse(Object.fromEntries(form));
  if (!read.success) return first(read.error);
  const r = await attempt(() => markLoanLost({ issueId: read.data.issueId, chargeRupees: read.data.charge, actorUserId }));
  if ("error" in r) return r;
  done(from(form), `${r.value.title} is marked lost.${money(r.value.total > 0 ? { amount: r.value.total, invoiced: r.value.invoiced } : null, "")}`);
}

export async function undoAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId } = await desk();
  const read = z.object({ issueId: id, what: z.enum(["given", "returned", "lost"]) }).safeParse(Object.fromEntries(form));
  if (!read.success) return first(read.error);
  const { issueId, what } = read.data;
  const r = await attempt(() => (what === "given" ? undoGiven(issueId, actorUserId) : undoReturned(issueId, actorUserId)));
  if ("error" in r) return r;
  done(from(form), what === "given" ? `Undone. ${r.value} is not given any more.` : `Undone. ${r.value} is with the person again.`);
}

// ---- Who may borrow, and how much ------------------------------------------------------

export async function saveMemberAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId } = await manage();
  const read = z
    .object({ person: id, blocked: z.string().optional(), maxBooks: z.string().trim().regex(/^\d{0,2}$/, "The own limit must be a number from 1 to 50, or empty.").transform(Number) })
    .safeParse(Object.fromEntries(form));
  if (!read.success) return first(read.error);
  const { person, blocked, maxBooks } = read.data;
  const r = await attempt(() => updateMember({ userId: person, status: blocked === "on" ? "blocked" : "active", maxBooks, actorUserId }));
  if ("error" in r) return r;
  done(personPath(person), "Saved.");
}

export async function saveRulesAction(_prev: State, form: FormData): Promise<State> {
  const { userId: actorUserId } = await manage();
  const def = getSettingDef("library.loan_rules")!;
  const read = parseSettingInput(def, (name) => {
    const v = form.get(name);
    return typeof v === "string" ? v : null;
  });
  if (!read.ok) return { error: read.error };
  await setSetting({ key: def.key, value: read.value, module: def.module, actorUserId });
  done(DESK_PATH, "The rules are saved.");
}
