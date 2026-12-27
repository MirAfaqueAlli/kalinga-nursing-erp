import { Undo2 } from "lucide-react";

import { unlockPaperAction } from "@/app/(app)/exams/actions";
import { SkyCancel, SkyDialogButton } from "@/components/sky/dialog-button";
import { sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";

/** Submitted marks go back to the teacher, with what has to be corrected. */
export function ReturnMarks({ scheduleId, subject, returnTo, byTeachers, small = false }: { scheduleId: number; subject: string; returnTo: string; byTeachers: boolean; small?: boolean }) {
  return (
    <SkyDialogButton
      label="Send back"
      icon={small ? undefined : <Undo2 size={15} aria-hidden />}
      className={`${sky.button} ${sky.ghost} ${small ? sky.small : ""}`}
      title={`Send back the marks of ${subject}?`}
    >
      <form action={unlockPaperAction}>
        <input type="hidden" name="scheduleId" value={scheduleId} />
        <input type="hidden" name="returnTo" value={returnTo} />
        <p>The marks can be changed again.{byTeachers ? " The subject teachers get a message with your reason." : ""}</p>
        <label style={{ display: "block", marginTop: 14 }}>
          <span className={sky.label}>What has to be corrected</span>
          <input name="reason" className={sky.input} required minLength={5} maxLength={255} />
        </label>
        <div className={sky.dialogActions}>
          <SkyCancel label="Back" />
          <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Sending back…">
            Send back
          </SkySubmit>
        </div>
      </form>
    </SkyDialogButton>
  );
}
