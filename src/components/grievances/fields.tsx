"use client";

import { Camera } from "lucide-react";
import { useId, useState, type ChangeEvent, type ReactNode } from "react";

import s from "@/components/sky/sky.module.css";
import { MAX_PHOTOS } from "@/lib/grievance-rules";
import { shrinkPhoto } from "@/lib/shrink-photo";

import g from "./grievances.module.css";

// Fields of the windows of Grievances and Discipline.

export function Field({ label, optional, children }: { label: string; optional?: boolean; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div>
      <label className={s.label} htmlFor={id}>
        {label}
        {optional ? <span className={g.optional}>if you like</span> : null}
      </label>
      {children(id)}
    </div>
  );
}

/** Photos are made smaller before sending: a phone's own are too large. */
export function FileInput({ label, letter, pdf = letter }: { label: string; letter?: boolean; pdf?: boolean }) {
  const [note, setNote] = useState("");
  async function change(e: ChangeEvent<HTMLInputElement>) {
    const input = e.currentTarget;
    const chosen = [...(input.files ?? [])];
    input.setCustomValidity("");
    setNote("");
    if (chosen.length > MAX_PHOTOS) {
      input.value = "";
      setNote(`Choose up to ${MAX_PHOTOS}.`);
      return;
    }
    if (chosen.length === 0) return;
    input.setCustomValidity("One moment, the photos are being made ready.");
    const small = new DataTransfer();
    for (const [i, file] of chosen.entries()) {
      const photo = file.type === "application/pdf" ? file : await shrinkPhoto(file, 1800);
      // The name of a file can give a hidden name away.
      small.items.add(new File([photo], `Photo ${i + 1}`, { type: photo.type || file.type }));
    }
    input.files = small.files;
    const size = [...small.files].reduce((n, x) => n + x.size, 0);
    if (size > 5 * 1024 * 1024) {
      input.value = "";
      setNote("These files are too large together. Choose fewer or smaller ones.");
    } else setNote(chosen.length === 1 ? "1 file added." : `${chosen.length} files added.`);
    input.setCustomValidity("");
  }
  return (
    <Field label={label} optional={!letter}>
      {(id) => (
        <>
          <div className={s.file}>
            <Camera size={18} aria-hidden />
            <input id={id} type="file" name="files" multiple accept={pdf ? "image/*,application/pdf" : "image/*"} onChange={change} />
          </div>
          <p className={g.hint} role="status">
            {note || `Up to ${MAX_PHOTOS}${pdf ? ", photos or PDF" : " photos"}.`}
          </p>
        </>
      )}
    </Field>
  );
}

export const Text = ({ label, optional, placeholder }: { label: string; optional?: boolean; placeholder?: string }) => (
  <Field label={label} optional={optional}>
    {(id) => <textarea id={id} name="text" rows={4} maxLength={5000} required={!optional} placeholder={placeholder} className={s.textarea} />}
  </Field>
);
