import { writeTopicAction } from "@/app/(app)/attendance/topic-actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import r from "@/components/sky/rows.module.css";
import { unitText, type Taught, type UnitChoice } from "@/lib/class-topic-rules";
import type { PlannedTopic } from "@/lib/lesson-plan-rules";

import t from "./taught.module.css";
import { TopicFields } from "./topic-fields";

/** What was taught in a class, or that nobody wrote it. */
export function TaughtLine({ taught }: { taught: Taught | null }) {
  if (!taught) return <span className={t.missing}>Topic not written</span>;
  return (
    <span className={t.taught}>
      {taught.unit ? (
        <small>
          {unitText(taught.unit)}
        </small>
      ) : null}
      {taught.topic}
    </span>
  );
}

/** Opens a small window to write or change what was taught. */
export function TopicButton({
  sessionId,
  heading,
  units = [],
  planned,
  taught,
  back,
  className,
}: {
  sessionId: number;
  /** "Sociology, 24/12/2026" */
  heading: string;
  units?: readonly UnitChoice[];
  /** The lesson plan of the subject, if it has one. */
  planned?: readonly PlannedTopic[];
  taught: Taught | null;
  /** The page to come back to. */
  back: string;
  className: string;
}) {
  return (
    <SkyDialogButton label={taught ? "Change topic" : "Write topic"} className={className} title="What was taught?">
      <KeepForm action={writeTopicAction} className={r.dialogForm} submitLabel="Save" pendingLabel="Saving…">
        <p style={{ marginBottom: 16 }}>{heading}</p>
        <input type="hidden" name="sessionId" value={sessionId} />
        <input type="hidden" name="back" value={back} />
        <div className={t.fields}>
          <TopicFields id={`topic-${sessionId}`} units={units} planned={planned} saved={taught} />
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}
