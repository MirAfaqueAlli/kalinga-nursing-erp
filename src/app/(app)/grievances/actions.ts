"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";

import { requireAnyPermission, requireAuth } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import {
  DESK_VIEW,
  ENTER_LETTER,
  enterLetter,
  getViewer,
  GrievanceError,
  GRIEVANCES_PATH,
  LIST_PATH,
  MY_PATH,
  raiseGrievance,
  raiserActOnGrievance,
  staffActOnGrievance,
  type LetterFrom,
  type StaffAction,
} from "@/lib/grievances";
import { admissionNoOf } from "@/lib/grievance-rules";
import { isUploadFile } from "@/lib/storage";

type State = { error: string } | null;

/** Windows sends line breaks as two letters. */
const text = (f: FormData, name: string) => String(f.get(name) ?? "").replace(/\r\n/g, "\n").trim();
const idOf = (f: FormData, name: string) => {
  const n = Number(f.get(name));
  return Number.isSafeInteger(n) && n > 0 ? n : 0;
};
const filesOf = (f: FormData) => f.getAll("files").filter(isUploadFile);

function problem(e: unknown): { error: string } {
  if (e instanceof GrievanceError) return { error: e.message };
  console.error("[grievances]", e);
  return { error: "It could not be saved. Please try again." };
}

function done(path: string, notice: string): never {
  revalidatePath(GRIEVANCES_PATH, "layout");
  redirect(`${path}?notice=${encodeURIComponent(notice)}`);
}

const newCase = (f: FormData) => ({
  categoryId: idOf(f, "kind"),
  about: text(f, "about"),
  subject: text(f, "subject").replace(/\s+/g, " "),
  description: text(f, "description"),
  files: filesOf(f),
});

export async function writeGrievanceAction(_: State, f: FormData): Promise<State> {
  const user = await requireAuth();
  let saved: { grievanceId: number; ticketNo: string };
  try {
    saved = await raiseGrievance({ ...newCase(f), userId: user.userId, anonymous: f.get("hideName") === "1" });
  } catch (e) {
    return problem(e);
  }
  done(`${MY_PATH}/${saved.grievanceId}`, `Sent. Its number is ${saved.ticketNo}. The answers come here and in your bell.`);
}

export async function enterLetterAction(_: State, f: FormData): Promise<State> {
  const user = await requireAnyPermission(ENTER_LETTER);
  const kind = text(f, "from");
  const from: LetterFrom | null =
    kind === "student"
      ? { kind, admissionNo: admissionNoOf(text(f, "student")) }
      : kind === "staff"
        ? { kind, staffId: idOf(f, "staff") }
        : kind === "other"
          ? { kind, name: text(f, "name").replace(/\s+/g, " ") }
          : kind === "none"
            ? { kind }
            : null;
  if (!from) return { error: "Choose who the letter is from." };
  let saved: { grievanceId: number; ticketNo: string };
  try {
    saved = await enterLetter({ ...newCase(f), userId: user.userId, receivedOn: text(f, "receivedOn"), from });
  } catch (e) {
    return problem(e);
  }
  // Whoever only types letters in can't open the case.
  done(hasAnyPermission(user, DESK_VIEW) ? LIST_PATH : MY_PATH, `Saved as ${saved.ticketNo}.`);
}

const DONE: Record<StaffAction, string> = {
  assign: "Given. They have a message in their bell.",
  start: "In progress.",
  resolve: "Resolved.",
  reject: "Rejected.",
  change: "Changed.",
  give_back: "Given back.",
  open_again: "Opened again.",
  staff_reply: "Reply sent.",
  note: "Private note saved.",
};

export async function staffGrievanceAction(_: State, f: FormData): Promise<State> {
  const user = await requireAuth();
  const grievanceId = idOf(f, "grievanceId");
  const action = text(f, "op");
  if (!Object.hasOwn(DONE, action)) return { error: "Something was missing. Please try again." };
  let stillVisible: boolean;
  try {
    ({ stillVisible } = await staffActOnGrievance({
      grievanceId,
      action: action as StaffAction,
      viewer: await getViewer(user),
      text: text(f, "text"),
      assigneeStaffId: idOf(f, "staff"),
      categoryId: idOf(f, "kind"),
      about: text(f, "about"),
    }));
  } catch (e) {
    return problem(e);
  }
  done(stillVisible ? `${GRIEVANCES_PATH}/${grievanceId}` : LIST_PATH, DONE[action as StaffAction]);
}

const MINE = { raiser_reply: "Reply sent.", accept: "Thank you. The grievance is closed.", reopen: "Opened again. The college has been told." };

export async function writerGrievanceAction(_: State, f: FormData): Promise<State> {
  const user = await requireAuth();
  const grievanceId = idOf(f, "grievanceId");
  const action = text(f, "op");
  if (!Object.hasOwn(MINE, action)) return { error: "Something was missing. Please try again." };
  try {
    await raiserActOnGrievance({ grievanceId, action: action as keyof typeof MINE, text: text(f, "text"), files: filesOf(f), userId: user.userId });
  } catch (e) {
    return problem(e);
  }
  done(`${MY_PATH}/${grievanceId}`, MINE[action as keyof typeof MINE]);
}
