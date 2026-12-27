import { Check, Paperclip } from "lucide-react";
import Link from "next/link";

import n from "@/components/notices/notices.module.css";
import { SkyCard, sky } from "@/components/sky/kit";
import { SkySubmit } from "@/components/sky/submit";
import type { MasterValueDTO } from "@/lib/masters";
import {
  NOTICE_PRIORITIES,
  audienceModeFor,
  batchOptionLabel,
  kindGetsAutoNumber,
  targetValue,
  utcSqlToIst,
  type NoticeStatus,
  type NoticeTarget,
} from "@/lib/notice-rules";
import type { NoticeTargetOptions } from "@/lib/notices";

type EditableNotice = {
  annId: number;
  title: string;
  noticeNo: string | null;
  kind: string;
  priority: string;
  body: string | null;
  isPinned: boolean;
  attachmentUrl: string | null;
  publishAt: string | null;
  expiresAt: string | null;
  targets: NoticeTarget[];
  status: NoticeStatus;
};

/** A checkbox drawn as a toggle chip. */
function Toggle({ value, checked, children }: { value: string; checked: boolean; children: React.ReactNode }) {
  return (
    <label className={sky.toggle}>
      <input type="checkbox" name="target" value={value} defaultChecked={checked} />
      <span className={sky.toggleMark} aria-hidden>
        <Check size={13} strokeWidth={3} />
      </span>
      {children}
    </label>
  );
}

/** A radio drawn as a selectable card. */
function Option({
  name,
  value,
  checked,
  title,
  text,
}: {
  name: string;
  value: string;
  checked: boolean;
  title: string;
  text: string;
}) {
  return (
    <label className={sky.option}>
      <input type="radio" name={name} value={value} defaultChecked={checked} />
      <span>
        <span className={sky.optionTitle}>{title}</span>
        <span className={sky.optionText}>{text}</span>
      </span>
    </label>
  );
}

export function NoticeForm({
  action,
  notice,
  kinds,
  options,
  canPublish,
  numbering,
}: {
  action: (formData: FormData) => Promise<void>;
  notice?: EditableNotice;
  kinds: MasterValueDTO[];
  options: NoticeTargetOptions;
  canPublish: boolean;
  /** Automatic circular numbers: which notices get one, and what the next is. */
  numbering: { mode: "circular" | "all" | "none"; next: string | null };
}) {
  const targets = notice?.targets ?? [];
  const autoNumber = !notice?.noticeNo && numbering.mode !== "none" && numbering.next !== null;
  const keepsNumber = notice ? kindGetsAutoNumber(numbering.mode, notice.kind) : false;
  const chosen = new Set(targets.map(targetValue));
  const isChosen = (v: string) => chosen.has(v);
  const audienceMode = notice ? audienceModeFor(targets) : "everyone";
  const status = notice?.status ?? "draft";
  const publishLocal = utcSqlToIst(notice?.publishAt ?? null)?.local ?? "";
  const expiresDate = utcSqlToIst(notice?.expiresAt ?? null)?.date ?? "";
  const defaultMode = status === "scheduled" ? "schedule" : status === "draft" ? "draft" : "now";

  const modes: Array<{ value: string; label: string; hint: string }> =
    status === "live" || status === "ended"
      ? [
          status === "ended"
            ? { value: "now", label: "Publish again", hint: "Set a new end date below, or leave it empty." }
            : { value: "now", label: "Keep published", hint: "Readers see your changes straight away." },
          { value: "schedule", label: "Re-schedule", hint: "Hide it until a time you choose." },
          { value: "draft", label: "Move back to draft", hint: "Hide it from readers." },
        ]
      : [
          { value: "draft", label: "Save as draft", hint: "Only notice managers can see it." },
          { value: "now", label: "Publish now", hint: "Readers see it straight away." },
          { value: "schedule", label: "Schedule", hint: "Goes live by itself at a time you choose." },
        ];

  const groups: Array<{ title: string; items: Array<{ value: string; text: string }> }> = [
    {
      title: "Whole college",
      items: [
        { value: "staff", text: "All staff" },
        { value: "students", text: "All students" },
      ],
    },
    {
      title: "Programmes (their students)",
      items: options.programmes.map((p) => ({ value: `programme:${p.id}`, text: p.name })),
    },
    {
      title: "Batches",
      items: options.batches.filter((b) => !b.closed || isChosen(`batch:${b.id}`)).map((b) => ({ value: `batch:${b.id}`, text: batchOptionLabel(b.name, b.programmeName) })),
    },
    {
      title: "Sections",
      items: options.sections.filter((s) => !s.closed || isChosen(`section:${s.id}`)).map((s) => ({ value: `section:${s.id}`, text: `${s.batchName} · Section ${s.name}` })),
    },
    {
      title: "Roles",
      items: options.roles.map((r) => ({ value: `role:${r.id}`, text: r.name })),
    },
  ].filter((g) => g.items.length > 0);

  return (
    <form action={action} className={`${n.form} ${sky.stack}`}>
      {notice ? <input type="hidden" name="annId" value={notice.annId} /> : null}

      <SkyCard step={1} title="What's the notice?">
        <div className={sky.fieldGrid}>
          <div className={sky.span3}>
            <label className={sky.label} htmlFor="title">
              Title
            </label>
            <input
              id="title"
              name="title"
              required
              minLength={3}
              maxLength={255}
              defaultValue={notice?.title}
              placeholder="e.g. Internal assessment timetable for Year 1"
              className={sky.input}
            />
          </div>
          <div>
            <label className={sky.label} htmlFor="noticeNo">
              Notice no. {notice?.noticeNo ? null : <span className={sky.optional}>(optional)</span>}
            </label>
            <input
              id="noticeNo"
              name="noticeNo"
              maxLength={50}
              defaultValue={notice?.noticeNo ?? ""}
              placeholder={autoNumber ? "Automatic" : undefined}
              aria-describedby={autoNumber || notice?.noticeNo ? "noticeNoHint" : undefined}
              className={sky.input}
            />
            {autoNumber ? (
              <p id="noticeNoHint" className={sky.hint}>
                {numbering.mode === "circular" ? "Circulars get " : "Gets "}
                <strong>{numbering.next}</strong> when published. Or type your own.
              </p>
            ) : notice?.noticeNo ? (
              <p id="noticeNoHint" className={sky.hint}>
                {keepsNumber ? "You can change it. Cleared, it keeps the current number." : "You can change or clear it."}
              </p>
            ) : null}
          </div>
          <div>
            <label className={sky.label} htmlFor="kind">
              Kind
            </label>
            <select id="kind" name="kind" required defaultValue={notice?.kind ?? kinds[0]?.code} className={sky.select}>
              {kinds.map((k) => (
                <option key={k.code} value={k.code}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
          <div>
            <label className={sky.label} htmlFor="priority">
              Priority
            </label>
            <select id="priority" name="priority" defaultValue={notice?.priority ?? "normal"} className={sky.select}>
              {NOTICE_PRIORITIES.map((p) => (
                <option key={p} value={p}>
                  {p[0].toUpperCase() + p.slice(1)}
                </option>
              ))}
            </select>
          </div>
          <div className={sky.span2} style={{ display: "flex", alignItems: "flex-end", paddingBottom: 13 }}>
            <label className={sky.check}>
              <input type="checkbox" name="isPinned" value="1" defaultChecked={notice?.isPinned ?? false} />
              Pin to the top of the notice board
            </label>
          </div>
          <div className={sky.spanAll}>
            <label className={sky.label} htmlFor="body">
              Text
            </label>
            <textarea id="body" name="body" rows={8} maxLength={20000} defaultValue={notice?.body ?? ""} className={sky.textarea} />
          </div>
          <div className={sky.spanAll}>
            <label className={sky.label} htmlFor="attachment">
              Attachment <span className={sky.optional}>(PDF or image, up to 5 MB)</span>
            </label>
            <div className={sky.file}>
              <Paperclip size={18} aria-hidden style={{ color: "var(--sky700)", flex: "none" }} />
              <input id="attachment" name="attachment" type="file" accept="application/pdf,image/png,image/jpeg,image/webp" />
            </div>
            {notice?.attachmentUrl ? (
              <div className={n.current}>
                <a href={notice.attachmentUrl} target="_blank" rel="noopener noreferrer" className={sky.link}>
                  Open the current attachment
                </a>
                <label className={sky.check}>
                  <input type="checkbox" name="removeAttachment" value="1" />
                  Remove it
                </label>
              </div>
            ) : null}
          </div>
        </div>
      </SkyCard>

      <SkyCard step={2} title="Who is it for?">
        <div className={sky.options}>
          <Option
            name="audience"
            value="everyone"
            checked={audienceMode === "everyone"}
            title="Everyone"
            text="All staff and all students."
          />
          <Option
            name="audience"
            value="groups"
            checked={audienceMode === "groups"}
            title="Choose groups"
            text="Pick programmes, batches, sections, roles, or all staff or all students."
          />
        </div>
        <div className={`${n.groupsPanel} ${sky.reveal}`}>
          {groups.map((g) => (
            <fieldset key={g.title} style={{ border: 0, margin: 0, padding: 0 }}>
              <legend className={sky.groupLabel}>{g.title}</legend>
              <div className={sky.toggles}>
                {g.items.map((it) => (
                  <Toggle key={it.value} value={it.value} checked={isChosen(it.value)}>
                    {it.text}
                  </Toggle>
                ))}
              </div>
            </fieldset>
          ))}
          <p className={sky.hint} style={{ margin: 0 }}>
            A person sees the notice if they belong to any group you tick.
          </p>
        </div>
      </SkyCard>

      <SkyCard step={3} title="When should it show?">
        {canPublish ? (
          <div className={sky.options}>
            {modes.map((m) => (
              <Option
                key={m.value}
                name="publishMode"
                value={m.value}
                checked={m.value === defaultMode}
                title={m.label}
                text={m.hint}
              />
            ))}
          </div>
        ) : (
          <>
            <input type="hidden" name="publishMode" value="draft" />
            <p className={sky.hint} style={{ margin: 0 }}>
              This is saved as a draft. Someone with permission to publish notices will publish it.
            </p>
          </>
        )}
        <div className={n.whenGrid}>
          {canPublish ? (
            <div className={`${n.scheduleField} ${sky.reveal}`}>
              <label className={sky.label} htmlFor="publishAtLocal">
                Go live at
              </label>
              <input
                id="publishAtLocal"
                name="publishAtLocal"
                type="datetime-local"
                defaultValue={status === "scheduled" ? publishLocal : ""}
                className={sky.input}
              />
              <p className={sky.hint}>Indian time.</p>
            </div>
          ) : null}
          <div>
            <label className={sky.label} htmlFor="expiresOn">
              Show until <span className={sky.optional}>(optional)</span>
            </label>
            <input id="expiresOn" name="expiresOn" type="date" defaultValue={expiresDate} className={sky.input} />
            <p className={sky.hint}>It disappears after the end of this day. Leave empty to keep it up.</p>
          </div>
        </div>
      </SkyCard>

      <div className={sky.formFooter}>
        <Link href="/communication/manage" className={`${sky.button} ${sky.ghost}`}>
          Cancel
        </Link>
        <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Saving…">
          Save notice
        </SkySubmit>
      </div>
    </form>
  );
}
