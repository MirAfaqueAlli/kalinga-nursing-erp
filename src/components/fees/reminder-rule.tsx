"use client";

import { useState } from "react";

import { saveRuleAction } from "@/app/(app)/fees/dues/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { KeepForm } from "@/components/sky/keep-form";
import s from "@/components/sky/sky.module.css";
import type { ReminderRuleRow } from "@/lib/reminders";

import f from "./fees.module.css";

/** Adds an automatic reminder, or changes one: when it goes, and to whom. */
export function ReminderRuleButton({ rule, sms }: { rule?: ReminderRuleRow; sms: boolean }) {
  const first = !rule ? "before" : rule.daysOffset < 0 ? "before" : rule.daysOffset === 0 ? "on" : "after";
  const [when, setWhen] = useState(first);
  const id = rule?.ruleId ?? "new";
  const guardians = !rule || rule.recipientTypes.includes("guardian_primary") ? "guardian_primary" : rule.recipientTypes.includes("guardian_all") ? "guardian_all" : "";
  return (
    <SkyDialogButton
      label={rule ? "Change" : "Add a reminder"}
      title={rule ? "Change this reminder" : "Add a reminder"}
      className={rule ? `${s.button} ${s.ghost} ${s.small}` : `${s.button} ${s.primary}`}
    >
      <KeepForm action={saveRuleAction} submitLabel="Save" pendingLabel="Saving…">
        {rule ? <input type="hidden" name="ruleId" value={rule.ruleId} /> : null}
        <div className={f.fields}>
          <div className={f.two}>
            <div>
              <label className={s.label} htmlFor={`days-${id}`}>
                Days
              </label>
              <input
                id={`days-${id}`}
                name="days"
                inputMode="numeric"
                autoComplete="off"
                className={s.input}
                disabled={when === "on"}
                defaultValue={rule && rule.daysOffset !== 0 ? Math.abs(rule.daysOffset) : ""}
              />
            </div>
            <div>
              <label className={s.label} htmlFor={`when-${id}`}>
                When
              </label>
              <select id={`when-${id}`} name="when" className={s.select} value={when} onChange={(e) => setWhen(e.target.value)}>
                <option value="before">Before the last date</option>
                <option value="on">On the last date</option>
                <option value="after">After the last date</option>
              </select>
            </div>
          </div>
          <div>
            <label className={s.label} htmlFor={`guardians-${id}`}>
              Who gets it
            </label>
            <div className={f.ticks}>
              <label className={s.check}>
                <input type="checkbox" name="student" value="1" defaultChecked={!rule || rule.recipientTypes.includes("student")} />
                Student
              </label>
              <select id={`guardians-${id}`} name="guardians" aria-label="Guardians" className={s.select} defaultValue={guardians}>
                <option value="guardian_primary">Main guardian</option>
                <option value="guardian_all">All guardians</option>
                <option value="">No guardian</option>
              </select>
            </div>
          </div>
          {sms ? (
            <label className={s.check}>
              <input type="hidden" name="smsAsked" value="1" />
              <input type="checkbox" name="sms" value="1" defaultChecked={rule?.channels.includes("sms")} />
              Also by SMS
            </label>
          ) : null}
        </div>
      </KeepForm>
    </SkyDialogButton>
  );
}
