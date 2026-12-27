"use client";

import { useActionState, useMemo, useRef, useState } from "react";

import { closeDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import t from "@/components/templates/templates.module.css";
import type { SaveTemplateState } from "@/app/(app)/core/actions";
import { renderTemplate } from "@/lib/messaging/template";
import {
  checkTemplate,
  SMS_PART_LENGTH,
  type TemplateDef,
} from "@/lib/template-registry";

type Props = {
  templateId: number;
  def: TemplateDef;
  subject: string;
  body: string;
  /** The ERP's own wording, if it has one. */
  defaultSubject: string | null;
  defaultBody: string | null;
  canEdit: boolean;
  institutionName: string;
  /** Reminder rules that send this template. */
  usedBy: string[];
  saveAction: (
    prev: SaveTemplateState,
    formData: FormData,
  ) => Promise<SaveTemplateState>;
  resetAction: (formData: FormData) => Promise<void>;
};

const SAMPLES: Record<string, string> = {
  name: "Ananya Sharma",
  username: "ananya.sharma",
  temp_password: "Tmp#9482Kx",
  expires_minutes: "60",
  admission_no: "KNC-2026-0001",
  roll_no: "BSC-2026-A-001",
  registration_no: "OD/2026/1234",
  council_enrollment_no: "OD/2026/1234",
  programme_name: "B.Sc Nursing",
  batch_name: "B.Sc Nursing 2026",
  year_no: "1",
  academic_year: "2026-27",
  programme_year: "B.Sc Nursing · Year 1",
  cert_type: "Bonafide Certificate",
  parentage: "daughter of Ramesh Sharma and Sunita Sharma",
  father_name: "Ramesh Sharma",
  mother_name: "Sunita Sharma",
  he_she: "she",
  his_her: "her",
  is_was: "is",
  dob: "14/05/2008",
  batch_years: "2026-2030",
  fee_total: "Rs. 45,000.00",
  fee_total_words: "Rupees Forty Five Thousand Only",
  fee_paid: "Rs. 20,000.00",
  fee_balance: "Rs. 25,000.00",
  fees_due: "None",
  leaving_reason: "Course completed",
  purpose: "Bank loan",
  status_label: "Approved",
  outcome: "Passed",
  outcome_label: "Marked",
  exam_name: "First Year Final Exam 2027",
  exam_dates: "10/03/2027 to 20/03/2027",
  leave_type: "Casual Leave",
  days: "2",
  shift: "Morning (08:00–14:00)",
  hours_required: "120",
  student_count: "12",
  hospital_name: "SCB Medical College Hospital",
  area_name: "Medical Ward",
  payment_mode: "UPI",
  amount_words: "Twelve thousand five hundred rupees only",
  days_info: "due in 3 days",
  counter_instructions: "pay at the college fee counter (10:00–16:00)",
  installment_no: "2",
  ticket_no: "GRV-2026-0007",
  serial_no: "CERT-2026-00012",
};

function sampleValue(key: string, institutionName: string): string {
  if (key === "institution_name") return institutionName;
  if (SAMPLES[key]) return SAMPLES[key];
  const k = key.toLowerCase();
  if (k.endsWith("_names")) return "Ananya Sharma, Rohit Das";
  if (k.endsWith("_name") || k === "name") return "Ananya Sharma";
  if (k.endsWith("_url")) return "https://erp.example.in/…";
  if (/(date|_on|_start|_end)$/.test(k)) return "15/01/2027";
  if (/(amount|fee|paid|balance|due|total|overdue)/.test(k))
    return "₹12,500.00";
  if (/pct$/.test(k)) return "78%";
  if (k.endsWith("_time")) return "09:00–10:00";
  if (k.endsWith("_id")) return "123";
  return `[${key.replace(/_/g, " ")}]`;
}

const PLACEHOLDER_NAMES: Record<string, string> = {
  cert_type: "Certificate name",
  parentage: "Son / daughter of",
  he_she: "He / she",
  his_her: "His / her",
  is_was: "Is / was",
  dob: "Date of birth",
  registration_no: "Registration no.",
  serial_no: "Certificate no.",
  fee_total_words: "Fee total in words",
};

/** "amount_paid" → "Amount paid", "action_url" → "Link", "admission_no" → "Admission no." */
export function placeholderName(key: string): string {
  if (PLACEHOLDER_NAMES[key]) return PLACEHOLDER_NAMES[key];
  if (key === "action_url" || key === "pay_url")
    return key === "pay_url" ? "Payment link" : "Link";
  const words = key
    .replace(/_url$/, "_link")
    .replace(/_no$/, "_no.")
    .split("_")
    .filter(Boolean);
  const text = words.join(" ");
  return text.charAt(0).toUpperCase() + text.slice(1);
}

export function TemplateEditor(props: Props) {
  const { def, canEdit, institutionName } = props;
  const kind = def.kind;
  const [subject, setSubject] = useState(props.subject);
  const [body, setBody] = useState(props.body);
  const [state, formAction, saving] = useActionState(props.saveAction, null);
  const subjectRef = useRef<HTMLInputElement>(null);
  const bodyRef = useRef<HTMLTextAreaElement>(null);
  const lastField = useRef<"subject" | "body">("body");

  const check = useMemo(
    () => checkTemplate(def, subject, body),
    [def, subject, body],
  );
  const vars = useMemo(() => {
    const out: Record<string, string> = {};
    for (const p of def.placeholders) out[p] = sampleValue(p, institutionName);
    for (const p of check.unknown) out[p] = "";
    return out;
  }, [def, check.unknown, institutionName]);
  const renderedSubject = renderTemplate(subject, vars);
  const renderedBody = renderTemplate(body, vars);

  const dirty = subject !== props.subject || body !== props.body;
  const isDefault =
    props.defaultBody !== null &&
    props.body === props.defaultBody &&
    (props.subject || null) === props.defaultSubject;
  const formId = `tpl-form-${props.templateId}`;

  function insert(placeholder: string) {
    const token = `{{${placeholder}}}`;
    const target =
      lastField.current === "subject" && kind !== "sms"
        ? subjectRef.current
        : bodyRef.current;
    if (!target) return;
    const start = target.selectionStart ?? target.value.length;
    const end = target.selectionEnd ?? start;
    const next = target.value.slice(0, start) + token + target.value.slice(end);
    if (target === subjectRef.current) setSubject(next);
    else setBody(next);
    requestAnimationFrame(() => {
      target.focus();
      target.setSelectionRange(start + token.length, start + token.length);
    });
  }

  return (
    <div className={t.editor}>
      <p className={t.meta}>
        {def.when.replace(/\.$/, "")} · To: {def.to}
        {props.usedBy.length > 0
          ? ` · Reminder rules: ${props.usedBy.join(", ")}`
          : ""}
      </p>

      <div className={t.split}>
        <form id={formId} action={formAction} className={t.fields}>
          <input type="hidden" name="templateId" value={props.templateId} />
          {kind !== "sms" ? (
            <div>
              <label className={s.label} htmlFor={`${formId}-subject`}>
                {kind === "certificate"
                  ? "Title on the certificate"
                  : "Subject"}
              </label>
              <input
                id={`${formId}-subject`}
                ref={subjectRef}
                name="subject"
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                onFocus={() => (lastField.current = "subject")}
                readOnly={!canEdit}
                className={s.input}
              />
            </div>
          ) : null}
          <div>
            <label className={s.label} htmlFor={`${formId}-body`}>
              {kind === "certificate"
                ? "Certificate text"
                : kind === "sms"
                  ? "Text message"
                  : "Email text"}
            </label>
            <textarea
              id={`${formId}-body`}
              ref={bodyRef}
              name="body"
              rows={kind === "sms" ? 5 : 14}
              value={body}
              onChange={(e) => setBody(e.target.value)}
              onFocus={() => (lastField.current = "body")}
              readOnly={!canEdit}
              className={`${s.textarea} ${t.body}`}
            />
          </div>

          {canEdit && def.placeholders.length > 0 ? (
            <div>
              <span className={t.insertLabel}>Insert</span>
              <div className={t.chips}>
                {def.placeholders.map((p) => (
                  <button
                    key={p}
                    type="button"
                    onClick={() => insert(p)}
                    className={`${t.chip} ${def.required?.includes(p) ? t.chipNeeded : ""}`}
                    title={`{{${p}}}${def.required?.includes(p) ? " · must stay in the text" : ""}`}
                  >
                    {placeholderName(p)}
                  </button>
                ))}
              </div>
            </div>
          ) : null}
        </form>

        <div className={t.preview} aria-label="Preview with sample values">
          <span className={t.previewLabel}>
            Preview
            {kind === "sms"
              ? ` · ${renderedBody.length} characters${
                  renderedBody.length > SMS_PART_LENGTH
                    ? `, sent as ${Math.ceil(renderedBody.length / 153)} texts, each charged`
                    : ", one text"
                }`
              : ""}
          </span>
          <div
            className={`${t.paper} ${kind === "certificate" ? t.certificate : ""}`}
          >
            {kind !== "sms" && renderedSubject ? (
              <strong>{renderedSubject}</strong>
            ) : null}
            <p>{renderedBody}</p>
          </div>
        </div>
      </div>

      {check.missing.length > 0 ? (
        <p className={`${s.banner} ${s.bannerError} ${t.msg}`}>
          Must include {check.missing.map((m) => placeholderName(m)).join(", ")}
          . It can&apos;t be saved without it.
        </p>
      ) : null}
      {check.unknown.length > 0 ? (
        <p className={t.warn}>
          The ERP doesn&apos;t fill in{" "}
          {check.unknown.map((m) => `{{${m}}}`).join(", ")}, so{" "}
          {check.unknown.length === 1 ? "it" : "they"} would print blank. Check
          the spelling or use Insert.
        </p>
      ) : null}
      {state?.error ? (
        <p className={`${s.banner} ${s.bannerError} ${t.msg}`}>
          Not saved: {state.error}
        </p>
      ) : null}

      <div className={t.actions}>
        {canEdit && props.defaultBody !== null && !isDefault ? (
          <form
            action={props.resetAction}
            onSubmit={(e) => {
              if (
                !window.confirm(
                  "Put this template back to the ERP's default wording? Your edits will be replaced.",
                )
              ) {
                e.preventDefault();
              }
            }}
          >
            <input type="hidden" name="templateId" value={props.templateId} />
            <button type="submit" className={`${s.button} ${s.ghost}`}>
              Reset to default
            </button>
          </form>
        ) : (
          <span />
        )}
        <div className={t.actionsRight}>
          <button
            type="button"
            className={`${s.button} ${s.ghost}`}
            onClick={(e) => {
              setSubject(props.subject);
              setBody(props.body);
              closeDialog(e);
            }}
          >
            {canEdit && dirty ? "Discard" : "Close"}
          </button>
          {canEdit ? (
            <SaveButton
              formId={formId}
              saving={saving}
              disabled={!dirty || check.missing.length > 0}
            />
          ) : null}
        </div>
      </div>
    </div>
  );
}

/** Sits outside the form (the actions row), so it points at the form by id. */
function SaveButton({
  formId,
  saving,
  disabled,
}: {
  formId: string;
  saving: boolean;
  disabled: boolean;
}) {
  return (
    <button
      form={formId}
      type="submit"
      disabled={disabled || saving}
      aria-busy={saving}
      className={`${s.button} ${s.primary}`}
    >
      {saving ? (
        <>
          <span className={s.spinner} aria-hidden />
          Saving…
        </>
      ) : (
        "Save"
      )}
    </button>
  );
}
