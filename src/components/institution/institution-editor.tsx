"use client";

import { Globe, ImagePlus, Mail, Phone } from "lucide-react";
import { useRef, useState, type InputHTMLAttributes, type ReactNode } from "react";

import s from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { displayWebsite } from "@/lib/letterhead-rules";

import c from "./institution.module.css";

export type InstitutionValues = {
  name: string;
  principalName: string;
  councilRegNo: string;
  universityAffiliation: string;
  phone: string;
  email: string;
  website: string;
  address: string;
  logoUrl: string;
};

type Field = Exclude<keyof InstitutionValues, "logoUrl">;

/** What the Overview checklist asks for: flagged "Missing" here while empty. */
const EXPECTED: readonly (keyof InstitutionValues)[] = [
  "name",
  "principalName",
  "councilRegNo",
  "universityAffiliation",
  "phone",
  "email",
  "address",
  "logoUrl",
];

/**
 * The Institution page: a live preview of the letterhead (as it prints on
 * receipts and certificates) above the form, and a save bar that appears
 * once something has changed.
 */
export function InstitutionEditor({
  initial,
  institutionId,
  canEdit,
  action,
}: {
  initial: InstitutionValues;
  institutionId: number | null;
  canEdit: boolean;
  action: (formData: FormData) => Promise<void>;
}) {
  const [values, setValues] = useState<InstitutionValues>(initial);
  // After a save the page sends the stored values (trimmed): start from those.
  const [seen, setSeen] = useState(initial);
  if (seen !== initial && JSON.stringify(seen) !== JSON.stringify(initial)) {
    setSeen(initial);
    setValues(initial);
  }
  const [uploading, setUploading] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  const dirty = (Object.keys(initial) as (keyof InstitutionValues)[]).some((k) => values[k] !== initial[k]);
  const set = (k: keyof InstitutionValues) => (e: { target: { value: string } }) =>
    setValues((v) => ({ ...v, [k]: e.target.value }));
  const empty = (k: keyof InstitutionValues) => EXPECTED.includes(k) && !values[k].trim();

  async function upload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    setUploadError(null);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch("/api/upload", { method: "POST", body: fd });
      const data = (await res.json()) as { error?: string; url?: string };
      if (!res.ok || !data.url) setUploadError(data.error ?? "The logo couldn't be uploaded.");
      else setValues((v) => ({ ...v, logoUrl: data.url! }));
    } catch {
      setUploadError("The logo couldn't be uploaded.");
    } finally {
      setUploading(false);
      if (fileRef.current) fileRef.current.value = "";
    }
  }

  function input(
    k: Field,
    label: string,
    props: InputHTMLAttributes<HTMLInputElement> = {},
    className = "",
  ) {
    const id = `inst-${k}`;
    return (
      <div className={className}>
        <Label id={id} text={label} missing={empty(k)} />
        <input
          id={id}
          name={k}
          value={values[k]}
          onChange={set(k)}
          disabled={!canEdit}
          className={`${s.input} ${empty(k) ? c.inputMissing : ""}`}
          {...props}
        />
      </div>
    );
  }

  const v = values;
  const website = displayWebsite(v.website);
  const facts: Array<{ label: string; value: string }> = [
    { label: "Council reg. no.", value: v.councilRegNo.trim() },
    { label: "Affiliated to", value: v.universityAffiliation.trim() },
    { label: "Principal", value: v.principalName.trim() },
    { label: "Logo", value: v.logoUrl ? "Added" : "" },
  ];

  return (
    <form action={action}>
      <input type="hidden" name="returnTo" value="/core/institution" />
      {institutionId ? <input type="hidden" name="institutionId" value={institutionId} /> : null}
      <input type="hidden" name="logoUrl" value={v.logoUrl} />

      {/* The letterhead, live. */}
      <section className={c.letterhead} aria-label="Letterhead preview">
        <span className={c.orb} aria-hidden />
        <div className={c.lhMain}>
          <div className={`${c.lhLogo} ${v.logoUrl ? "" : c.lhLogoEmpty}`}>
            {v.logoUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={v.logoUrl} alt="College logo" />
            ) : (
              <ImagePlus size={28} aria-hidden />
            )}
          </div>
          <div className={c.lhCopy}>
            <span className={c.lhBadge}>
              <span className={c.lhBadgePill}>Letterhead</span>
              Receipts &amp; certificates
            </span>
            <h2 className={c.lhName}>{v.name.trim() || <span className={c.empty}>College name</span>}</h2>
            <p className={c.lhAddress}>{v.address.trim() || <span className={c.empty}>Address missing</span>}</p>
            <div className={c.lhContact}>
              <Contact icon={<Phone size={14} />} value={v.phone.trim()} missing="Phone missing" />
              <Contact icon={<Mail size={14} />} value={v.email.trim()} missing="Email missing" />
              {website ? <Contact icon={<Globe size={14} />} value={website} /> : null}
            </div>
          </div>
        </div>
        <div className={c.band}>
          <span className={c.bandGlow} aria-hidden />
          {facts.map((f) => (
            <div key={f.label} className={`${c.fact} ${f.value ? "" : c.factMissing}`}>
              <strong title={f.value || undefined}>{f.value || "Missing"}</strong>
              <span>{f.label}</span>
            </div>
          ))}
        </div>
      </section>

      <div className={`${c.grid} ${s.rise}`}>
        <section className={`${s.card} ${s.cardPad}`}>
          <CardHead step={1} title="The college" />
          <div className={c.fields}>
            {input("name", "Name", { required: true, maxLength: 255 }, c.full)}
            {input("principalName", "Principal's name", { maxLength: 150, placeholder: "e.g. Prof. (Dr.) A. Mohanty" }, c.full)}
            {input("councilRegNo", "Council registration no.", { required: true, maxLength: 100 })}
            {input("universityAffiliation", "University affiliation", {
              required: true,
              maxLength: 255,
              placeholder: "e.g. Utkal University",
            })}
          </div>
        </section>

        <section className={`${s.card} ${s.cardPad}`}>
          <CardHead step={2} title="Contact" />
          <div className={c.fields}>
            {input("phone", "Phone", {
              type: "tel",
              inputMode: "tel",
              autoComplete: "tel",
              required: true,
              maxLength: 20,
              pattern: "\\+?[0-9\\(][0-9\\s\\-\\(\\)]{5,18}",
            })}
            {input("email", "Email", { type: "email", autoComplete: "email", required: true, maxLength: 255 })}
            {input("website", "Website", { type: "url", maxLength: 500, placeholder: "https://…" }, c.full)}
            <div className={c.full}>
              <Label id="inst-address" text="Address" missing={empty("address")} />
              <textarea
                id="inst-address"
                name="address"
                rows={3}
                value={v.address}
                onChange={set("address")}
                required
                maxLength={500}
                disabled={!canEdit}
                className={`${s.textarea} ${c.address} ${empty("address") ? c.inputMissing : ""}`}
              />
            </div>
          </div>
        </section>

        <section className={`${s.card} ${s.cardPad} ${c.logoCard}`}>
          <CardHead step={3} title="Logo" />
          <div className={c.logoBox}>
            <button
              type="button"
              className={`${c.logoTile} ${v.logoUrl ? c.logoTileFilled : ""} ${uploading ? c.busy : ""}`}
              onClick={() => fileRef.current?.click()}
              disabled={!canEdit || uploading}
              aria-label={v.logoUrl ? "Change logo" : "Add a logo"}
            >
              {v.logoUrl ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={v.logoUrl} alt="" />
              ) : (
                <ImagePlus size={30} aria-hidden />
              )}
            </button>
            <div>
              {canEdit ? (
                <button
                  type="button"
                  className={`${s.button} ${s.ghost} ${s.small}`}
                  onClick={() => fileRef.current?.click()}
                  disabled={uploading}
                >
                  {uploading ? "Uploading…" : v.logoUrl ? "Change logo" : "Add a logo"}
                </button>
              ) : null}
              {canEdit ? (
                <p className={c.logoHint} style={{ marginTop: 8 }}>
                  PNG, JPG, WebP or SVG · up to 2 MB
                </p>
              ) : null}
              {uploadError ? (
                <p className={c.logoError} role="alert">
                  {uploadError}
                </p>
              ) : null}
            </div>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/svg+xml"
              hidden
              onChange={(e) => void upload(e.target.files?.[0])}
            />
          </div>
        </section>
      </div>

      {canEdit && dirty ? (
        <div className={c.saveBar} role="region" aria-label="Unsaved changes">
          <span className={c.saveText}>
            <span className={c.saveDot} aria-hidden />
            Unsaved changes
          </span>
          <button type="button" className={`${s.button} ${s.ghost}`} onClick={() => setValues(initial)}>
            Discard
          </button>
          <SkySubmit className={`${s.button} ${s.primary}`} pendingLabel="Saving…">
            Save
          </SkySubmit>
        </div>
      ) : null}
    </form>
  );
}

function CardHead({ step, title }: { step: number; title: string }) {
  return (
    <div className={s.cardHead}>
      <span className={s.step}>{step}</span>
      <div>
        <h2>{title}</h2>
      </div>
    </div>
  );
}

function Label({ id, text, missing }: { id: string; text: string; missing: boolean }) {
  return (
    <div className={c.labelRow}>
      <label htmlFor={id} className={s.label}>
        {text}
      </label>
      {missing ? <span className={c.missing}>Missing</span> : null}
    </div>
  );
}

function Contact({ icon, value, missing }: { icon: ReactNode; value: string; missing?: string }) {
  if (!value && !missing) return null;
  return (
    <span>
      {icon}
      {value || <span className={c.empty}>{missing}</span>}
    </span>
  );
}
