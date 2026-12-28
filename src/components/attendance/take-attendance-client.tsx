"use client";

import { useMemo, useState, useTransition } from "react";

import { Ellipsis } from "lucide-react";
import { useRouter } from "next/navigation";

import { saveAttendanceAction } from "@/app/(app)/attendance/actions";
import { saveTopicOnlyAction } from "@/app/(app)/attendance/topic-actions";
import { SheetScanPhotos } from "@/components/attendance/sheet-scan-photos";
import { SheetScanUploader } from "@/components/attendance/sheet-scan-uploader";
import { TopicFields } from "@/components/attendance/topic-fields";
import { closeDialog, SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { useLeaveWarning } from "@/components/sky/use-leave-warning";
import st from "@/components/students/students.module.css";
import type { TakeRosterStudentDTO, TakeSessionContextDTO } from "@/lib/attendance";
import { countText, type Mark } from "@/lib/attendance-day-rules";
import { sheetQuestion, type PrefillFlag } from "@/lib/attendance-sheet-rules";
import type { SheetReviewDTO } from "@/lib/attendance-sheets";
import { asInput, EMPTY_TOPIC, sameTopic, taughtText, type Taught, type UnitChoice } from "@/lib/class-topic-rules";
import { formatIndiaDate } from "@/lib/leave-rules";
import { nextTopic, type PlanKind, type PlannedTopic } from "@/lib/lesson-plan-rules";

import t from "./take.module.css";
import w from "./taught.module.css";

/** A mark the college uses; `mark` is what it comes down to. */
export type StatusChoice = { code: string; label: string; mark: Mark; isActive: boolean };

type Entry = { code: string; remark: string };
type Student = TakeRosterStudentDTO;

/** What the photo of the paper sheet says about a student the teacher must look at. */
const FLAG_TEXT: Partial<Record<PrefillFlag, string>> = {
  unclear: "Box not clear on the sheet",
  not_on_sheet: "Not on the sheet",
  page_missing: "Page not photographed yet",
};

const students = (n: number) => `${n} student${n === 1 ? "" : "s"}`;

/** Marks the students of one class: everybody starts present, the teacher taps who is not. */
export function TakeAttendanceClient({
  context,
  statuses,
  sessionTypes,
  readOnly,
  needsReason,
  savedLine,
  sheetReview = null,
  topic = null,
  backPath = null,
}: {
  context: TakeSessionContextDTO;
  statuses: StatusChoice[];
  /** For an extra class; a timetable class has its own type and time. */
  sessionTypes: { code: string; label: string }[];
  /** The time for corrections is over and this person may not change it. */
  readOnly: boolean;
  /** The time for corrections is over, but this person may change it with a reason. */
  needsReason: boolean;
  /** Who saved it and when. */
  savedLine: React.ReactNode;
  /** Marks read from a photographed paper sheet, to check before saving. */
  sheetReview?: SheetReviewDTO | null;
  /** What was taught; null while it can't be kept yet. */
  topic?: {
    units: UnitChoice[];
    /** The lesson plan of the subject; empty without one. */
    planned: PlannedTopic[];
    kind: PlanKind | null;
    saved: Taught | null;
    mayWrite: boolean;
  } | null;
  /** The page it was opened from, when that is not Class Attendance. */
  backPath?: string | null;
}) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const roster = context.roster;
  const isExtra = context.slotId === null;
  const isNew = context.sessionId === null;

  /**
   * What the teacher marked by hand, and what the paper sheet said then. Kept apart from the
   * sheet, so a photo of the next page never takes it away.
   */
  const [byHand, setByHand] = useState<ReadonlyMap<number, Entry & { saw: PrefillFlag | null }>>(new Map());
  const marks: Record<number, Entry> = Object.fromEntries(
    roster.map((x) => [
      x.enrollmentId,
      byHand.get(x.enrollmentId) ?? {
        code: sheetReview?.entries[x.enrollmentId]?.statusCode ?? x.statusCode,
        remark: x.remark ?? "",
      },
    ]),
  );
  const [times, setTimes] = useState({
    type: context.sessionTypeCode,
    start: context.startTime?.slice(0, 5) ?? "",
    end: context.endTime?.slice(0, 5) ?? "",
  });
  const savedTopic = asInput(topic?.saved ?? null);
  // A new class starts with the next topic of the plan ticked.
  const [firstTopic] = useState(() => {
    const next = isNew && topic?.mayWrite && !topic.saved ? nextTopic(topic.planned, topic.kind) : null;
    return next ? { ...EMPTY_TOPIC, planIds: [next.planId] } : savedTopic;
  });
  const [taught, setTaught] = useState(firstTopic);
  const [find, setFind] = useState("");
  const [onlyToCheck, setOnlyToCheck] = useState(false);
  const [pickedId, setPickedId] = useState<number | null>(null);
  const [moreFor, setMoreFor] = useState<Student | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [asking, setAsking] = useState(false);
  const [saved, setSaved] = useState(false);
  const [error, setError] = useState<{ text: string; stale: boolean } | null>(null);

  const byCode = useMemo(() => new Map(statuses.map((x) => [x.code, x])), [statuses]);
  const markOf = (code: string): Mark => byCode.get(code)?.mark ?? "absent";
  const labelOf = (code: string) => byCode.get(code)?.label ?? code;

  const topicChanged = !sameTopic(taught, savedTopic);
  /** Not the suggested one alone: nobody chose that yet. */
  const topicTouched = !sameTopic(taught, firstTopic);
  const marksChanged =
    sheetReview !== null ||
    roster.some((x) => {
      const now = marks[x.enrollmentId];
      return now.code !== x.statusCode || now.remark.trim() !== (x.remark ?? "");
    }) ||
    (isExtra &&
      (times.type !== context.sessionTypeCode ||
        times.start !== (context.startTime?.slice(0, 5) ?? "") ||
        times.end !== (context.endTime?.slice(0, 5) ?? "")));
  const changed = marksChanged || topicTouched;
  useLeaveWarning(changed && !saved && (!readOnly || topicTouched), "Your changes are not saved yet. Leave without saving?");

  const codes = roster.map((x) => marks[x.enrollmentId].code);
  const n = (mark: Mark) => codes.filter((c) => markOf(c) === mark).length;
  const count = countText({
    there: n("present") + n("on_duty"),
    onDuty: n("on_duty"),
    late: codes.filter((c) => c === "late").length,
    absent: n("absent"),
    onLeave: n("leave"),
    atHospital: n("hospital_duty"),
  });

  const flagOf = (id: number) => sheetReview?.entries[id]?.flag ?? null;
  /** Why the teacher must still look at a student; null when there is no question. */
  const questionOf = (id: number) => {
    const hand = byHand.get(id);
    return sheetQuestion(flagOf(id), hand ? { mark: markOf(hand.code), saw: hand.saw } : null);
  };
  const needsCheck = (id: number) => questionOf(id) !== null;
  const flagged = (id: number) => needsCheck(id) || sheetQuestion(flagOf(id), null) !== null;
  const anyFlagged = sheetReview !== null && roster.some((x) => flagged(x.enrollmentId));
  const toCheck = sheetReview ? roster.filter((x) => needsCheck(x.enrollmentId)).length : 0;
  /** A class not saved before can't be saved with guesses for a page nobody has read. */
  const noPage = isNew ? roster.filter((x) => questionOf(x.enrollmentId) === "page_missing").length : 0;
  const missingText = sheetReview ? `Page ${sheetReview.missingPages.map((p) => p + 1).join(", ")} of ${sheetReview.pageCount}` : "";
  /** A sheet without one cross is more likely a wrong or unfinished one than a full class. */
  const noCross = sheetReview !== null && sheetReview.crossed === 0 && n("absent") === 0;
  const wanted = find.trim().toLowerCase();
  const shown = roster.filter(
    (x) =>
      // With nothing flagged any more, the tick is gone and everybody shows again.
      (!onlyToCheck || !anyFlagged || flagged(x.enrollmentId)) &&
      (!wanted || [x.fullName, x.admissionNo, x.rollNo ?? ""].some((v) => v.toLowerCase().includes(wanted))),
  );

  const set = (id: number, entry: Partial<Entry>) => {
    setByHand((m) => new Map(m).set(id, { ...marks[id], ...entry, saw: flagOf(id) }));
  };
  const askOrSave = () => (needsReason ? setAsking(true) : save(null));
  /** The marks stay as they are, so nothing about them is asked. */
  const onlyTopic = !isNew && topicChanged && !marksChanged;

  /** From the photo of the sheet to the student's row. */
  function pick(id: number) {
    setFind("");
    setOnlyToCheck(false);
    setPickedId(id);
    requestAnimationFrame(() =>
      document.getElementById(`student-${id}`)?.scrollIntoView({ behavior: "smooth", block: "center" }),
    );
  }

  function save(reason: string | null) {
    setError(null);
    startTransition(async () => {
      const request = onlyTopic
        ? saveTopicOnlyAction({ sessionId: context.sessionId!, ...taught })
        : saveAttendanceAction({
            sessionId: context.sessionId,
            slotId: context.slotId,
            offeringId: context.offeringId,
            sectionId: context.sectionId,
            sessionDate: context.sessionDate,
            startTime: isExtra && times.start ? `${times.start}:00` : null,
            endTime: isExtra && times.end ? `${times.end}:00` : null,
            sessionTypeCode: times.type,
            reason,
            version: context.version,
            taught: topicChanged ? taught : null,
            sheetScanIds: sheetReview?.scanIds ?? [],
            records: roster.map((x) => ({
              enrollmentId: x.enrollmentId,
              statusCode: marks[x.enrollmentId].code,
              remark: marks[x.enrollmentId].remark.trim() || null,
            })),
          });
      const res = await request.catch(() => ({ ok: false as const, error: "Not saved. Check the connection and try again.", stale: false }));
      setAsking(false);
      if (!res.ok) {
        setError({ text: res.error, stale: "stale" in res && res.stale === true });
        return;
      }
      setSaved(true);
      const said = new URLSearchParams(res.href.split("?")[1]);
      said.delete("batchId");
      router.push(backPath ? `${backPath}?${said}` : res.href);
    });
  }

  /**
   * The two buttons of a row. Someone on approved leave is on leave or there, never absent; someone
   * on hospital duty is there or at the hospital ("absent" stays under More, for who had time to come).
   */
  const buttons = (x: Student): { code: string; label: string }[] => [
    { code: "present", label: "Present" },
    x.approvedLeave
      ? { code: x.approvedLeave.preMarkedCode, label: x.approvedLeave.preMarkedCode === "leave" ? "Leave" : "On duty" }
      : x.onHospitalDuty && context.hospitalCode === "hospital_duty"
        ? { code: context.hospitalCode, label: "Hospital" }
        : { code: "absent", label: "Absent" },
  ];
  /** Everything a student can be marked as. Leave and hospital duty only for who has it, or was saved so before. */
  const choices = (x: Student) =>
    statuses.filter((c) => {
      if (c.code === marks[x.enrollmentId].code || c.code === x.statusCode) return true;
      if (c.mark === "leave") return x.approvedLeave?.preMarkedCode === c.code;
      if (c.mark === "hospital_duty") return x.onHospitalDuty;
      if (c.code === "absent") return !x.approvedLeave;
      return c.isActive;
    });

  const row = (x: Student) => {
    const entry = marks[x.enrollmentId];
    const pair = buttons(x);
    const flag = flagOf(x.enrollmentId);
    const differs = questionOf(x.enrollmentId) === "differs";
    const flagText = differs ? `The sheet says ${flag === "absent" ? "Absent" : "Present"}` : flag ? FLAG_TEXT[flag] : undefined;
    const own = byCode.get(entry.code);
    return (
      <li
        key={x.enrollmentId}
        id={`student-${x.enrollmentId}`}
        className={t.row}
        data-mark={markOf(entry.code)}
        data-check={needsCheck(x.enrollmentId) || undefined}
        data-picked={pickedId === x.enrollmentId || undefined}
      >
        <span className={t.roll}>{x.rollNo ?? x.admissionNo}</span>
        <div className={t.who}>
          <span className={t.name}>{x.fullName}</span>
          <div className={t.about}>
            {!readOnly && !pair.some((b) => b.code === entry.code) ? (
              <span className={`${s.pill} ${own?.mark === "absent" ? s.pillRed : own?.mark === "present" ? s.pillAmber : s.pillSky}`}>
                {labelOf(entry.code)}
              </span>
            ) : null}
            {x.approvedLeave ? (
              <span>
                {x.approvedLeave.preMarkedCode === "leave" ? "On leave" : "On duty"}
                {x.approvedLeave.toDate > context.sessionDate ? ` till ${formatIndiaDate(x.approvedLeave.toDate)}` : ""}
              </span>
            ) : x.onHospitalDuty ? (
              <span>Hospital duty</span>
            ) : null}
            {x.suspendedTo ? <span className={`${s.pill} ${s.pillRed}`}>Suspended till {formatIndiaDate(x.suspendedTo)}</span> : null}
            {x.sectionName ? <span>Section {x.sectionName}</span> : null}
            {entry.remark ? <span>{entry.remark}</span> : null}
            {flagText ? <span className={t.check}>{flagText}</span> : null}
          </div>
        </div>
        {readOnly ? (
          <span
            className={`${t.state} ${s.pill} ${own?.mark === "absent" ? s.pillRed : own?.mark === "present" ? s.pillGreen : s.pillSky}`}
          >
            {labelOf(entry.code)}
          </span>
        ) : (
          <>
            <div className={t.marks} role="group" aria-label={x.fullName}>
              {pair.map((b) => (
                <button
                  key={b.code}
                  type="button"
                  data-mark={b.code}
                  aria-pressed={entry.code === b.code}
                  onClick={() => set(x.enrollmentId, { code: b.code })}
                >
                  {b.label}
                </button>
              ))}
            </div>
            <button type="button" className={t.more} aria-label={`More for ${x.fullName}`} onClick={() => setMoreFor(x)}>
              <Ellipsis size={18} aria-hidden />
            </button>
          </>
        )}
      </li>
    );
  };

  return (
    <>
      {sheetReview ? (
        <section className={`${s.card} ${t.sheet}`}>
          <div>
            <h2>Read from the paper sheet</h2>
            <p>
              {toCheck > 0
                ? `${students(toCheck)} to check, shown in yellow. Tap Present or Absent for each.`
                : anyFlagged || byHand.size > 0
                  ? "All checked."
                  : "Every box was clear."}
            </p>
            {sheetReview.crossed === 0 ? <p>No cross was found. Is this the right sheet?</p> : null}
            {sheetReview.missingPages.length > 0 ? (
              <p>
                {missingText} is still missing.
              </p>
            ) : null}
            <SheetScanUploader
              forClass={{
                sessionId: context.sessionId,
                slotId: context.slotId,
                offeringId: context.offeringId,
                sectionId: context.sectionId,
                date: context.sessionDate,
              }}
              current={sheetReview}
              label={sheetReview.missingPages.length > 0 ? "Photograph the next page" : "Photograph again"}
            />
            {anyFlagged ? (
              <label>
                <input type="checkbox" checked={onlyToCheck} onChange={(e) => setOnlyToCheck(e.target.checked)} /> Only those to check
              </label>
            ) : null}
          </div>
          <SheetScanPhotos pages={sheetReview.pages} onPick={pick} />
        </section>
      ) : null}

      {topic && (topic.mayWrite || topic.saved) ? (
        <section className={`${s.card} ${s.rise} ${w.box}`}>
          <h2>What was taught</h2>
          {topic.mayWrite ? (
            <div className={topic.planned.length > 0 ? undefined : w.boxFields}>
              <TopicFields
                id="taught"
                units={topic.units}
                planned={topic.planned}
                kind={topic.kind}
                saved={topic.saved}
                value={taught}
                onChange={setTaught}
              />
            </div>
          ) : (
            <span className={w.taught}>{taughtText(topic.saved!)}</span>
          )}
        </section>
      ) : null}

      <section className={`${s.card} ${s.rise}`}>
        <div className={`${st.head} ${t.head}`}>
          <div>
            <h2>{students(roster.length)}</h2>
            {savedLine}
          </div>
          {roster.length > 10 ? (
            <input
              type="search"
              value={find}
              onChange={(e) => setFind(e.target.value)}
              placeholder="Find a student"
              aria-label="Find a student"
              className={`${s.input} ${t.search}`}
            />
          ) : null}
        </div>
        {isExtra && !readOnly ? (
          <div className={t.extra}>
            <div>
              <label className={s.label} htmlFor="take-type">
                Type
              </label>
              <select
                id="take-type"
                className={s.select}
                value={times.type}
                onChange={(e) => setTimes((v) => ({ ...v, type: e.target.value }))}
              >
                {sessionTypes.map((x) => (
                  <option key={x.code} value={x.code}>
                    {x.label}
                  </option>
                ))}
              </select>
            </div>
            {(["start", "end"] as const).map((k) => (
              <div key={k}>
                <label className={s.label} htmlFor={`take-${k}`}>
                  {k === "start" ? "Starts" : "Ends"}
                </label>
                <input
                  id={`take-${k}`}
                  type="time"
                  className={s.input}
                  value={times[k]}
                  onChange={(e) => setTimes((v) => ({ ...v, [k]: e.target.value }))}
                />
              </div>
            ))}
          </div>
        ) : null}
        <ul className={t.list}>
          {shown.map(row)}
          {shown.length === 0 ? <li className={t.row}>No student found</li> : null}
        </ul>
      </section>

      <div className={t.bar}>
        {error ? (
          <div className={`${s.banner} ${s.bannerError} ${t.barError}`} role="alert">
            <span>
              {error.text}{" "}
              {error.stale ? (
                <button
                  type="button"
                  onClick={() => {
                    setSaved(true);
                    // After the warning for unsaved marks is off.
                    setTimeout(() => window.location.reload(), 0);
                  }}
                >
                  Open again
                </button>
              ) : null}
            </span>
          </div>
        ) : null}
        <strong aria-live="polite">{count}</strong>
        {readOnly && !topic?.mayWrite ? null : (
          <button
            type="button"
            className={`${s.button} ${s.primary}`}
            disabled={pending || saved || (!isNew && !changed)}
            aria-busy={pending}
            onClick={() => (onlyTopic ? save(null) : toCheck > 0 || noCross ? setConfirming(true) : askOrSave())}
          >
            {pending ? (
              <>
                <span className={s.spinner} aria-hidden /> Saving…
              </>
            ) : (
              "Save"
            )}
          </button>
        )}
      </div>

      {moreFor ? (
        <SkyDialog title={moreFor.fullName} onClose={() => setMoreFor(null)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const data = new FormData(e.currentTarget);
              set(moreFor.enrollmentId, { code: String(data.get("mark")), remark: String(data.get("remark")).trim() });
              setMoreFor(null);
            }}
          >
            <div className={t.choices}>
              {choices(moreFor).map((c) => (
                <label key={c.code} className={s.option}>
                  <input type="radio" name="mark" value={c.code} defaultChecked={c.code === marks[moreFor.enrollmentId].code} />
                  <span className={s.optionTitle}>{c.label}</span>
                </label>
              ))}
            </div>
            <label className={s.label} htmlFor="mark-remark">
              Remark <span className={s.optional}>optional</span>
            </label>
            <input
              id="mark-remark"
              name="remark"
              maxLength={255}
              defaultValue={marks[moreFor.enrollmentId].remark}
              className={s.input}
            />
            <div className={s.dialogActions}>
              <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
                Cancel
              </button>
              <button type="submit" className={`${s.button} ${s.primary}`}>
                Done
              </button>
            </div>
          </form>
        </SkyDialog>
      ) : null}

      {confirming && noPage > 0 ? (
        <SkyDialog title="A page is missing" onClose={() => setConfirming(false)}>
          <p>
            {missingText} is not photographed yet, so {students(noPage)} {noPage === 1 ? "has" : "have"} no mark. Photograph it, or
            tap Present or Absent for each.
          </p>
          <div className={s.dialogActions}>
            <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
              Go back
            </button>
            <button
              type="button"
              className={`${s.button} ${s.primary}`}
              onClick={() => {
                setConfirming(false);
                setFind("");
                setOnlyToCheck(true);
              }}
            >
              Show these students
            </button>
          </div>
        </SkyDialog>
      ) : confirming ? (
        <SkyDialog title="Check before saving" onClose={() => setConfirming(false)}>
          {noCross ? <p>No cross was found on the sheet. Was everybody present?</p> : null}
          {toCheck > 0 ? (
            <p>
              {students(toCheck)} in yellow {toCheck === 1 ? "is" : "are"} not checked yet. {toCheck === 1 ? "It is" : "They are"} saved as
              shown now.
            </p>
          ) : null}
          <div className={s.dialogActions}>
            <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
              Go back
            </button>
            <button
              type="button"
              className={`${s.button} ${s.primary}`}
              onClick={() => {
                setConfirming(false);
                askOrSave();
              }}
            >
              Yes, save
            </button>
          </div>
        </SkyDialog>
      ) : null}

      {asking ? (
        <SkyDialog title="Why is it changed?" onClose={() => setAsking(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              save(String(new FormData(e.currentTarget).get("reason")).trim());
            }}
          >
            <label className={s.label} htmlFor="change-reason">
              Reason
            </label>
            <input id="change-reason" name="reason" required minLength={3} maxLength={500} className={s.input} />
            <div className={s.dialogActions}>
              <button type="button" className={`${s.button} ${s.ghost}`} onClick={closeDialog}>
                Cancel
              </button>
              <button type="submit" className={`${s.button} ${s.primary}`} disabled={pending} aria-busy={pending}>
                {pending ? "Saving…" : "Save"}
              </button>
            </div>
          </form>
        </SkyDialog>
      ) : null}
    </>
  );
}
