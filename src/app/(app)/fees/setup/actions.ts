"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requirePermission } from "@/lib/auth";
import { yearLabel } from "@/lib/counter-rules";
import {
  chooseDefaultPlan,
  copyFees,
  feeHref,
  listCopy,
  listCourses,
  listFees,
  listSessions,
  listTypes,
  removeFee,
  RULES_PATH,
  saveDueSettings,
  saveFee,
  saveLateFine,
  savePlan,
  saveType,
  SETUP_PATH,
  stopLateFine,
  switchPlan,
  switchType,
  TYPES_PATH,
} from "@/lib/fee-setup";
import { fineText, isWhoPays, readDueSettings, readFeeLines, readFine, readPlan, totalsText } from "@/lib/fee-setup-rules";
import { listWatchers } from "@/lib/receipts";
import { sendUpdate, type UpdateInput } from "@/lib/user-updates";

type State = { error: string } | null;

const text = (f: FormData, name: string) => String(f.get(name) ?? "").trim();
const OPEN_AGAIN = { error: "Open the page again." };
const idOf = (f: FormData, name: string) => {
  const n = Number(f.get(name));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};

/** What went wrong in words; a database fault says nothing the office could use. */
function problem(e: unknown): { error: string } {
  if (e instanceof Error && !("sqlMessage" in e) && !("cause" in e && e.cause)) return { error: e.message };
  console.error("[fees] setup:", e);
  return { error: "It could not be saved. Please try again." };
}

function done(path: string, notice: string): never {
  revalidatePath("/fees", "layout");
  revalidatePath("/dashboard");
  redirect(`${path}${path.includes("?") ? "&" : "?"}notice=${encodeURIComponent(notice)}`);
}

/** The Principal hears about every change of money. Saved already: a message that can't go must not look like a failure. */
async function tellPrincipal(actorUserId: number, update: Omit<UpdateInput, "kind">) {
  try {
    await sendUpdate(await listWatchers(actorUserId), { kind: "fees.setup", ...update });
  } catch (e) {
    console.error("[fees] telling about the setup:", e);
  }
}

const students = (n: number) => `${n} ${n === 1 ? "student" : "students"}`;

async function slotOf(f: FormData) {
  const slot = { programmeId: idOf(f, "course"), yearNo: idOf(f, "study"), ayId: idOf(f, "year") };
  const [courses, sessions] = await Promise.all([listCourses(), listSessions()]);
  const course = courses.find((c) => c.programmeId === slot.programmeId);
  const session = sessions.find((s) => s.ayId === slot.ayId);
  if (!course || !session || slot.yearNo < 1 || slot.yearNo > course.years) return null;
  return { slot, name: `${course.name}, ${yearLabel(slot.yearNo)}, ${session.label}` };
}

export async function saveFeeAction(_prev: State, f: FormData): Promise<State> {
  const was = idOf(f, "was") || null;
  const session = await requirePermission(was ? "fees.structure.edit" : "fees.structure.add");
  const x = await slotOf(f);
  if (!x) return OPEN_AGAIN;
  const types = await listTypes();
  const now = (await listFees(x.slot.ayId)).get(`${x.slot.programmeId}:${x.slot.yearNo}`);
  const usable = types.filter((t) => t.isActive || now?.lines.some((l) => l.headId === t.headId));
  const read = readFeeLines((name) => text(f, name), usable);
  if ("error" in read) return read;
  const who = text(f, "who");
  let r: Awaited<ReturnType<typeof saveFee>>;
  try {
    r = await saveFee({ ...x.slot, was, lines: read.lines, forAll: who === "all" ? true : who === "new" ? false : null, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  await tellPrincipal(session.userId, {
    title: r.before ? `Fee changed: ${x.name}` : `Fee set: ${x.name}`,
    body: [
      r.before ? `Before: ${totalsText(r.before)}. Now: ${totalsText(r.after)}.` : `${totalsText(r.after)}.`,
      r.changedBills > 0 ? `Changed for ${students(r.changedBills)} who had the bill.` : r.keptBills > 0 ? `Only new students; ${students(r.keptBills)} keep the old amounts.` : "",
      `By ${session.username}.`,
    ]
      .filter(Boolean)
      .join(" "),
    link: feeHref(x.slot),
  });
  done(
    `${SETUP_PATH}?year=${x.slot.ayId}`,
    `${x.name} is saved.${r.changedBills > 0 ? ` The bills of ${students(r.changedBills)} were changed.` : r.keptBills > 0 ? ` ${r.keptBills === 1 ? "1 student keeps" : `${r.keptBills} students keep`} the old amounts.` : ""}`,
  );
}

export async function removeFeeAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.structure.deactivate");
  const x = await slotOf(f);
  const was = idOf(f, "was");
  if (!x || !was) return OPEN_AGAIN;
  try {
    await removeFee({ ...x.slot, was, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  await tellPrincipal(session.userId, { title: `Fee taken away: ${x.name}`, body: `No student had it. By ${session.username}.`, link: feeHref(x.slot) });
  done(`${SETUP_PATH}?year=${x.slot.ayId}`, `The fee of ${x.name} is taken away.`);
}

export async function copyFeesAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.structure.add");
  const [fromAyId, toAyId] = [idOf(f, "from"), idOf(f, "to")];
  const to = (await listSessions()).find((s) => s.ayId === toAyId);
  if (!fromAyId || !to) return OPEN_AGAIN;
  const list = await listCopy(fromAyId, toAyId);
  const fees: Array<{ programmeId: number; yearNo: number; lines: Extract<ReturnType<typeof readFeeLines>, { lines: unknown }>["lines"] }> = [];
  const said: string[] = [];
  for (const { course, fees: of } of list) {
    for (const fee of of) {
      if (text(f, `has-${fee.structureId}`) !== "1") return { error: "These fees were changed a moment ago. Load the page again." };
      const read = readFeeLines((name) => text(f, name), fee.types, `${fee.structureId}-`);
      if ("error" in read) return { error: `${course.name}, ${yearLabel(fee.yearNo)}: ${read.error}` };
      fees.push({ programmeId: course.programmeId, yearNo: fee.yearNo, lines: read.lines });
      said.push(`${course.name}, ${yearLabel(fee.yearNo)}`);
    }
  }
  if (fees.length === 0) return { error: `All these fees are set for ${to.label} already.` };
  try {
    await copyFees({ fromAyId, toAyId, fees, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  await tellPrincipal(session.userId, { title: `Fees set for ${to.label}`, body: `${said.join("; ")}. By ${session.username}.`, link: `${SETUP_PATH}?year=${toAyId}` });
  done(`${SETUP_PATH}?year=${toAyId}`, `${fees.length === 1 ? "1 fee is" : `${fees.length} fees are`} set for ${to.label}.`);
}

// ---- Fee types ----------------------------------------------------------------------

export async function saveTypeAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.head.edit");
  const [name, who] = [text(f, "name"), text(f, "who")];
  if (!isWhoPays(who)) return { error: "Choose who pays it." };
  try {
    const { whoChanged } = await saveType({ headId: idOf(f, "headId") || null, name, appliesTo: who, back: text(f, "back") === "1", actorUserId: session.userId });
    if (whoChanged) {
      await tellPrincipal(session.userId, {
        title: `${name} is now paid by: ${whoChanged.to}`,
        body: `Before: ${whoChanged.from}. It is part of ${whoChanged.fees === 1 ? "1 fee" : `${whoChanged.fees} fees`}. By ${session.username}.`,
        link: TYPES_PATH,
      });
    }
  } catch (e) {
    return problem(e);
  }
  done(TYPES_PATH, `${name} is saved.`);
}

export async function switchTypeAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.head.edit");
  const on = text(f, "on") === "1";
  let name: string;
  try {
    name = await switchType({ headId: idOf(f, "headId"), on, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  done(TYPES_PATH, `${name} is switched ${on ? "on" : "off"}.`);
}

// ---- Payment rules --------------------------------------------------------------------

export async function savePlanAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.plan.edit");
  const read = readPlan({ name: text(f, "name"), count: text(f, "count"), months: text(f, "months") });
  if ("error" in read) return read;
  try {
    await savePlan({ planId: idOf(f, "planId") || null, ...read, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  done(RULES_PATH, `${read.name} is saved.`);
}

export async function switchPlanAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.plan.edit");
  const on = text(f, "on") === "1";
  let name: string;
  try {
    name = await switchPlan({ planId: idOf(f, "planId"), on, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  done(RULES_PATH, `${name} is switched ${on ? "on" : "off"}.`);
}

export async function defaultPlanAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.plan.edit");
  let name: string;
  try {
    name = await chooseDefaultPlan({ planId: idOf(f, "planId"), actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  done(RULES_PATH, `New students get: ${name}.`);
}

export async function saveDueAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.late_rule.edit");
  const read = readDueSettings({ days: text(f, "days"), from: text(f, "from"), day: text(f, "day") });
  if ("error" in read) return read;
  try {
    await saveDueSettings({ ...read, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  done(RULES_PATH, "The last dates are saved. They are used for bills given from now on.");
}

export async function saveFineAction(_prev: State, f: FormData): Promise<State> {
  const session = await requirePermission("fees.late_rule.edit");
  const read = readFine({ after: text(f, "after"), perDay: text(f, "perDay"), most: text(f, "most") });
  if ("error" in read) return read;
  try {
    await saveLateFine({ ...read, actorUserId: session.userId });
  } catch (e) {
    return problem(e);
  }
  await tellPrincipal(session.userId, { title: "Late fine rule entered", body: `${fineText(read)}. By ${session.username}.`, link: RULES_PATH });
  done(RULES_PATH, "The late fine is saved.");
}

export async function stopFineAction(): Promise<State> {
  const session = await requirePermission("fees.late_rule.edit");
  try {
    await stopLateFine(session.userId);
  } catch (e) {
    return problem(e);
  }
  await tellPrincipal(session.userId, { title: "Late fine switched off", body: `By ${session.username}.`, link: RULES_PATH });
  done(RULES_PATH, "The late fine is switched off.");
}
