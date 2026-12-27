import { BellRing } from "lucide-react";

import { remindMarksAction } from "@/app/(app)/exams/actions";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import type { MissingMarks } from "@/lib/exam-tell";

import x from "./exams.module.css";

/** Which subjects still have no marks, and a bell message to their teachers. */
export function RemindMarks({ examId, missing, returnTo }: { examId: number; missing: MissingMarks[]; returnTo: string }) {
  if (missing.length === 0) return null;
  return (
    <SkyDialogButton label="Remind teachers" icon={<BellRing size={15} aria-hidden />} className={`${sky.button} ${sky.ghost}`} title="Remind the teachers?">
      <form action={remindMarksAction}>
        <input type="hidden" name="examId" value={examId} />
        <input type="hidden" name="returnTo" value={returnTo} />
        <p>The teachers of these subjects get a message that their marks are missing.</p>
        <ul className={x.missing}>
          {missing.map((m) => (
            <li key={m.scheduleId}>
              <strong>{m.label}</strong>
              <span className={m.teachers.length ? undefined : x.look}>{m.teachers.join(", ") || "No teacher yet"}</span>
            </li>
          ))}
        </ul>
        <div className={sky.dialogActions}>
          <SkyCancel label="Back" />
          <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Sending…">
            Remind
          </SkySubmit>
        </div>
      </form>
    </SkyDialogButton>
  );
}
