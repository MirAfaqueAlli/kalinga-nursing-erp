"use client";

import { ArrowLeft, ArrowRight, Check, Plus } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";

import w from "@/components/admissions/wizard.module.css";
import sky from "@/components/sky/sky.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { districtOptions, stateOptions } from "@/lib/india-districts";

import { PhotoCropper } from "./photo-cropper";

type MasterOpt = { valueId: number; code: string; label: string };

export type WizardDraftState = {
  programmeId: string;
  ayId: string;
  applicantName: string;
  fatherName: string;
  motherName: string;
  dob: string;
  gender: string;
  bloodGroup: string;
  phone: string;
  email: string;
  categoryId: string;
  religionId: string;
  qualification: string;
  entranceScore: string;
  isHosteller: boolean;
  appliedOn: string;
  remarks: string;
  photoUrl: string;
  addresses: Array<{
    addressTypeId: string;
    line1: string;
    village: string;
    postOffice: string;
    district: string;
    state: string;
    pin: string;
  }>;
  guardians: Array<{
    name: string;
    relationId: string;
    phone: string;
    email: string;
    address: string;
    isPrimary: boolean;
  }>;
  previousEducation: Array<{
    levelId: string;
    boardName: string;
    schoolName: string;
    yearOfPassing: string;
    marksObtained: string;
    marksTotal: string;
    percentage: string;
  }>;
  documents: Array<{
    docTypeId: string;
    fileUrl: string;
    documentNumber: string;
  }>;
};

type ListKey = "addresses" | "guardians" | "previousEducation" | "documents";

const STEPS = ["Applicant", "Addresses", "Guardians", "Previous studies", "Documents"];

/** The draft lives in this browser (localStorage) until the application is saved. */
const STORAGE_KEY = "nursing_erp_app_wizard_draft_v1";
/** Set when the form is sent; read on the next visit to tell success from a refusal. */
const SENT_KEY = "nursing_erp_app_wizard_sent";

export function ApplicationWizard({
  action,
  programmes,
  academicYears,
  categories,
  religions,
  addressTypes,
  relations,
  levels,
  documentTypes,
  bloodGroups,
  todayIso,
  hadError = false,
}: {
  action: (formData: FormData) => void | Promise<void>;
  programmes: Array<{ programmeId: number; name: string }>;
  academicYears: Array<{ ayId: number; label: string; isCurrent: number }>;
  categories: MasterOpt[];
  religions: MasterOpt[];
  addressTypes: MasterOpt[];
  relations: MasterOpt[];
  levels: MasterOpt[];
  documentTypes: MasterOpt[];
  bloodGroups: string[];
  todayIso: string;
  /** The page came back with ?error=: the last send was refused, so keep the draft. */
  hadError?: boolean;
}) {
  const formRef = useRef<HTMLFormElement>(null);
  const [step, setStep] = useState(0);
  // Steps already opened: they get a tick once left.
  const [seen, setSeen] = useState<number[]>([0]);
  const [nameError, setNameError] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState<number | null>(null);
  const [draftSavedAt, setDraftSavedAt] = useState<string | null>(null);

  const newAddress = (typeId?: number) => ({
    addressTypeId: String(typeId ?? addressTypes[0]?.valueId ?? ""),
    line1: "",
    village: "",
    postOffice: "",
    district: "",
    state: "",
    pin: "",
  });
  const newGuardian = (isPrimary: boolean) => ({
    name: "",
    relationId: String(relations[0]?.valueId ?? ""),
    phone: "",
    email: "",
    address: "",
    isPrimary,
  });
  const newStudy = (levelId?: number) => ({
    levelId: String(levelId ?? levels[0]?.valueId ?? ""),
    boardName: "",
    schoolName: "",
    yearOfPassing: "",
    marksObtained: "",
    marksTotal: "",
    percentage: "",
  });
  const newDocument = (typeId?: number) => ({
    docTypeId: String(typeId ?? documentTypes[0]?.valueId ?? ""),
    fileUrl: "",
    documentNumber: "",
  });

  const blank = (): WizardDraftState => ({
    programmeId: String(programmes[0]?.programmeId ?? ""),
    ayId: String(
      academicYears.find((y) => y.isCurrent === 1)?.ayId ?? academicYears[0]?.ayId ?? "",
    ),
    applicantName: "",
    fatherName: "",
    motherName: "",
    dob: "",
    gender: "",
    bloodGroup: "",
    phone: "",
    email: "",
    categoryId: String(categories[0]?.valueId ?? ""),
    religionId: String(religions[0]?.valueId ?? ""),
    qualification: "",
    entranceScore: "",
    isHosteller: false,
    appliedOn: todayIso,
    remarks: "",
    photoUrl: "",
    addresses: [newAddress(addressTypes.find((a) => a.code === "permanent")?.valueId)],
    guardians: [newGuardian(true)],
    previousEducation: [
      newStudy(levels.find((l) => l.code === "10th")?.valueId ?? levels[0]?.valueId),
      newStudy(levels.find((l) => l.code === "12th")?.valueId ?? levels[1]?.valueId),
    ],
    documents: [newDocument(documentTypes.find((d) => d.code === "aadhaar")?.valueId)],
  });

  const [state, setState] = useState<WizardDraftState>(blank);
  // Bumped on "Start over" so the photo box forgets its picture.
  const [photoKey, setPhotoKey] = useState(0);

  // Load the saved draft, unless the last send went through (then it was saved for real).
  useEffect(() => {
    try {
      const sent = window.sessionStorage.getItem(SENT_KEY);
      window.sessionStorage.removeItem(SENT_KEY);
      if (sent && !hadError) {
        window.localStorage.removeItem(STORAGE_KEY);
        return;
      }
      const saved = window.localStorage.getItem(STORAGE_KEY);
      if (saved) {
        const parsed = JSON.parse(saved) as Partial<WizardDraftState>;
        if (parsed && typeof parsed === "object" && "applicantName" in parsed) {
          // eslint-disable-next-line react-hooks/set-state-in-effect
          setState((prev) => ({ ...prev, ...parsed }));
          setPhotoKey((k) => k + 1);
        }
      }
    } catch {
      // Storage unavailable: start empty.
    }
    // Only on arrival.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A refusal came back: the draft stays for the next visit too.
  useEffect(() => {
    if (!hadError) return;
    try {
      window.sessionStorage.removeItem(SENT_KEY);
    } catch {
      // ignore
    }
  }, [hadError]);

  // Save the draft half a second after each change.
  useEffect(() => {
    const timer = setTimeout(() => {
      try {
        window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
        setDraftSavedAt(
          new Date().toLocaleTimeString("en-IN", {
            hour: "2-digit",
            minute: "2-digit",
            timeZone: "Asia/Kolkata",
          }),
        );
      } catch {
        // ignore
      }
    }, 500);
    return () => clearTimeout(timer);
  }, [state]);

  function startOver() {
    if (!window.confirm("Clear this form and start a new application?")) return;
    try {
      window.localStorage.removeItem(STORAGE_KEY);
    } catch {
      // ignore
    }
    setState(blank());
    setPhotoKey((k) => k + 1);
    setSeen([0]);
    setNameError(false);
    setUploadError(null);
    goTo(0);
  }

  function set<K extends keyof WizardDraftState>(key: K, value: WizardDraftState[K]) {
    setState((s) => ({ ...s, [key]: value }));
    if (key === "applicantName") setNameError(false);
  }

  function setItem<K extends ListKey>(
    key: K,
    idx: number,
    patch: Partial<WizardDraftState[K][number]>,
  ) {
    setState((s) => ({
      ...s,
      [key]: (s[key] as Array<WizardDraftState[K][number]>).map((x, i) =>
        i === idx ? { ...x, ...patch } : x,
      ),
    }));
  }

  function addItem<K extends ListKey>(key: K, item: WizardDraftState[K][number]) {
    setState((s) => ({ ...s, [key]: [...(s[key] as Array<WizardDraftState[K][number]>), item] }));
  }

  function removeItem(key: ListKey, idx: number) {
    setState((s) => ({ ...s, [key]: (s[key] as unknown[]).filter((_, i) => i !== idx) }));
  }

  function goTo(next: number) {
    if (next > 0 && !state.applicantName.trim()) {
      setNameError(true);
      setStep(0);
      return;
    }
    setStep(next);
    setSeen((v) => (v.includes(next) ? v : [...v, next]));
    const top = formRef.current?.getBoundingClientRect().top ?? 0;
    if (top < 0) formRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }

  function onSubmit(e: FormEvent<HTMLFormElement>) {
    if (!state.applicantName.trim()) {
      e.preventDefault();
      setNameError(true);
      setStep(0);
      return;
    }
    try {
      window.sessionStorage.setItem(SENT_KEY, "1");
    } catch {
      // ignore
    }
  }

  async function uploadDocFile(idx: number, file: File | undefined) {
    if (!file) return;
    setUploadError(null);
    setUploading(idx);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("subdir", "applications");
      fd.append("mode", "document");
      const res = await fetch("/api/files/upload", { method: "POST", body: fd });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) throw new Error(data.error ?? "Upload failed");
      setItem("documents", idx, { fileUrl: data.url });
    } catch (e) {
      setUploadError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setUploading(null);
    }
  }

  const labelOf = (list: MasterOpt[], id: string) =>
    list.find((m) => String(m.valueId) === id)?.label ?? "—";
  const programmeName =
    programmes.find((p) => String(p.programmeId) === state.programmeId)?.name ?? "—";
  const ayLabel = academicYears.find((y) => String(y.ayId) === state.ayId)?.label ?? "—";
  const filled = {
    addresses: state.addresses.filter(
      (a) => a.line1.trim() || a.village.trim() || a.district.trim() || a.pin.trim(),
    ).length,
    guardians: state.guardians.filter((g) => g.name.trim()).length,
    studies: state.previousEducation.filter((e) => e.schoolName.trim()).length,
    documents: state.documents.filter(
      (d) => d.docTypeId && (d.fileUrl.trim() || d.documentNumber.trim()),
    ).length,
  };
  const last = STEPS.length - 1;
  const done = (idx: number) => idx !== step && seen.includes(idx);

  return (
    <form ref={formRef} action={action} onSubmit={onSubmit} className={w.wizard} noValidate>
      <input type="hidden" name="payloadJson" value={JSON.stringify(state)} />

      <div className={w.top}>
        <ol className={w.steps} aria-label="Steps">
          {STEPS.map((label, idx) => (
            <li key={label}>
              <button
                type="button"
                onClick={() => goTo(idx)}
                className={`${w.step} ${idx === step ? w.stepOn : ""} ${done(idx) ? w.stepDone : ""}`}
                aria-current={idx === step ? "step" : undefined}
              >
                <span className={w.dot}>{done(idx) ? <Check size={14} aria-hidden /> : idx + 1}</span>
                <span className={w.stepLabel}>{label}</span>
              </button>
            </li>
          ))}
        </ol>
        <div className={w.draft}>
          {draftSavedAt ? <span>Draft saved {draftSavedAt}</span> : null}
          <button type="button" onClick={startOver} className={w.linkBtn}>
            Start over
          </button>
        </div>
      </div>

      <div className={`${sky.card} ${w.panel}`} key={step}>
        {step === 0 ? (
          <>
            <Group title="Course">
              <Pick
                label="Programme"
                value={state.programmeId}
                onChange={(v) => set("programmeId", v)}
                options={programmes.map((p) => ({ value: String(p.programmeId), label: p.name }))}
              />
              <Pick
                label="Academic year"
                value={state.ayId}
                onChange={(v) => set("ayId", v)}
                options={academicYears.map((y) => ({ value: String(y.ayId), label: y.label }))}
              />
              <Field
                label="Applied on"
                type="date"
                value={state.appliedOn}
                onChange={(v) => set("appliedOn", v)}
              />
            </Group>
            <Group title="Applicant">
              <div className={w.full}>
                <PhotoCropper
                  key={photoKey}
                  look="sky"
                  initialUrl={state.photoUrl}
                  subdir="applications"
                  onUploaded={(url) => set("photoUrl", url)}
                />
              </div>
              <Field
                label="Full name"
                value={state.applicantName}
                onChange={(v) => set("applicantName", v)}
                error={nameError ? "Enter the applicant's name" : undefined}
              />
              <Field label="Father's name" value={state.fatherName} onChange={(v) => set("fatherName", v)} />
              <Field label="Mother's name" value={state.motherName} onChange={(v) => set("motherName", v)} />
              <Field label="Date of birth" type="date" value={state.dob} onChange={(v) => set("dob", v)} />
              <Pick
                label="Gender"
                value={state.gender}
                onChange={(v) => set("gender", v)}
                empty
                options={["Female", "Male", "Other"].map((g) => ({ value: g, label: g }))}
              />
              <Pick
                label="Blood group"
                value={state.bloodGroup}
                onChange={(v) => set("bloodGroup", v)}
                empty
                options={bloodGroups.map((b) => ({ value: b, label: b }))}
              />
            </Group>
            <Group title="Contact">
              <Field
                label="Phone"
                type="tel"
                inputMode="numeric"
                placeholder="10 digits"
                value={state.phone}
                onChange={(v) => set("phone", v)}
              />
              <Field label="Email" type="email" value={state.email} onChange={(v) => set("email", v)} />
            </Group>
            <Group title="Other details">
              <Pick
                label="Category"
                value={state.categoryId}
                onChange={(v) => set("categoryId", v)}
                empty
                options={categories.map((c) => ({ value: String(c.valueId), label: c.label }))}
              />
              <Pick
                label="Religion"
                value={state.religionId}
                onChange={(v) => set("religionId", v)}
                empty
                options={religions.map((r) => ({ value: String(r.valueId), label: r.label }))}
              />
              <Field
                label="Qualification"
                placeholder="e.g. 12th PCB 82%"
                value={state.qualification}
                onChange={(v) => set("qualification", v)}
              />
              <Field
                label="Entrance score"
                inputMode="decimal"
                value={state.entranceScore}
                onChange={(v) => set("entranceScore", v)}
              />
              <Pick
                label="Hostel"
                value={state.isHosteller ? "1" : "0"}
                onChange={(v) => set("isHosteller", v === "1")}
                options={[
                  { value: "0", label: "Day scholar" },
                  { value: "1", label: "Hosteller" },
                ]}
              />
              <Field label="Office remarks" value={state.remarks} onChange={(v) => set("remarks", v)} />
            </Group>
          </>
        ) : null}

        {step === 1 ? (
          <Items
            noun="address"
            count={state.addresses.length}
            onAdd={() => addItem("addresses", newAddress(addressTypes[1]?.valueId))}
            onRemove={(i) => removeItem("addresses", i)}
            render={(idx) => {
              const x = state.addresses[idx];
              return (
                <>
                  <Pick
                    label="Type"
                    value={x.addressTypeId}
                    onChange={(v) => setItem("addresses", idx, { addressTypeId: v })}
                    options={addressTypes.map((t) => ({ value: String(t.valueId), label: t.label }))}
                  />
                  <div className={w.span2}>
                    <Field
                      label="House / street"
                      value={x.line1}
                      onChange={(v) => setItem("addresses", idx, { line1: v })}
                    />
                  </div>
                  <Field
                    label="Village / town"
                    value={x.village}
                    onChange={(v) => setItem("addresses", idx, { village: v })}
                  />
                  <Field
                    label="Post office"
                    value={x.postOffice}
                    onChange={(v) => setItem("addresses", idx, { postOffice: v })}
                  />
                  <Pick
                    label="State"
                    value={x.state}
                    onChange={(v) => setItem("addresses", idx, { state: v, district: "" })}
                    empty
                    options={stateOptions(x.state)}
                  />
                  <Pick
                    label="District"
                    value={x.district}
                    onChange={(v) => setItem("addresses", idx, { district: v })}
                    empty={x.state ? true : "Choose the state first"}
                    disabled={!x.state && !x.district}
                    options={districtOptions(x.state, x.district)}
                  />
                  <Field
                    label="PIN"
                    inputMode="numeric"
                    value={x.pin}
                    onChange={(v) => setItem("addresses", idx, { pin: v })}
                  />
                </>
              );
            }}
          />
        ) : null}

        {step === 2 ? (
          <Items
            noun="guardian"
            count={state.guardians.length}
            onAdd={() => addItem("guardians", newGuardian(state.guardians.length === 0))}
            onRemove={(i) => removeItem("guardians", i)}
            render={(idx) => {
              const g = state.guardians[idx];
              return (
                <>
                  <Field
                    label="Name"
                    value={g.name}
                    onChange={(v) => setItem("guardians", idx, { name: v })}
                  />
                  <Pick
                    label="Relation"
                    value={g.relationId}
                    onChange={(v) => setItem("guardians", idx, { relationId: v })}
                    options={relations.map((r) => ({ value: String(r.valueId), label: r.label }))}
                  />
                  <Field
                    label="Phone"
                    type="tel"
                    inputMode="numeric"
                    value={g.phone}
                    onChange={(v) => setItem("guardians", idx, { phone: v })}
                  />
                  <Field
                    label="Email"
                    type="email"
                    value={g.email}
                    onChange={(v) => setItem("guardians", idx, { email: v })}
                  />
                  <div className={w.span2}>
                    <Field
                      label="Address"
                      value={g.address}
                      onChange={(v) => setItem("guardians", idx, { address: v })}
                    />
                  </div>
                  <label className={`${w.check} ${w.full}`}>
                    <input
                      type="checkbox"
                      checked={g.isPrimary}
                      onChange={(e) =>
                        setState((s) => ({
                          ...s,
                          guardians: s.guardians.map((x, i) => ({
                            ...x,
                            isPrimary: i === idx ? e.target.checked : false,
                          })),
                        }))
                      }
                    />
                    Main guardian
                  </label>
                </>
              );
            }}
          />
        ) : null}

        {step === 3 ? (
          <Items
            noun="study"
            addLabel="Add another study"
            count={state.previousEducation.length}
            onAdd={() => addItem("previousEducation", newStudy())}
            onRemove={(i) => removeItem("previousEducation", i)}
            render={(idx) => {
              const x = state.previousEducation[idx];
              const percentOf = (o: string, t: string, fallback: string) => {
                const on = Number(o);
                const tn = Number(t);
                return o && t && tn > 0 && on <= tn ? ((on / tn) * 100).toFixed(2) : fallback;
              };
              return (
                <>
                  <Pick
                    label="Level"
                    value={x.levelId}
                    onChange={(v) => setItem("previousEducation", idx, { levelId: v })}
                    options={levels.map((l) => ({ value: String(l.valueId), label: l.label }))}
                  />
                  <Field
                    label="Board / university"
                    value={x.boardName}
                    onChange={(v) => setItem("previousEducation", idx, { boardName: v })}
                  />
                  <Field
                    label="School / college"
                    value={x.schoolName}
                    onChange={(v) => setItem("previousEducation", idx, { schoolName: v })}
                  />
                  <Field
                    label="Year passed"
                    inputMode="numeric"
                    value={x.yearOfPassing}
                    onChange={(v) => setItem("previousEducation", idx, { yearOfPassing: v })}
                  />
                  <div className={w.marks}>
                    <Field
                      label="Marks"
                      inputMode="decimal"
                      value={x.marksObtained}
                      onChange={(v) =>
                        setItem("previousEducation", idx, {
                          marksObtained: v,
                          percentage: percentOf(v, x.marksTotal, x.percentage),
                        })
                      }
                    />
                    <Field
                      label="Out of"
                      inputMode="decimal"
                      value={x.marksTotal}
                      onChange={(v) =>
                        setItem("previousEducation", idx, {
                          marksTotal: v,
                          percentage: percentOf(x.marksObtained, v, x.percentage),
                        })
                      }
                    />
                  </div>
                  <Field
                    label="Percentage"
                    inputMode="decimal"
                    value={x.percentage}
                    onChange={(v) => setItem("previousEducation", idx, { percentage: v })}
                  />
                </>
              );
            }}
          />
        ) : null}

        {step === 4 ? (
          <>
            {uploadError ? <div className={w.error}>{uploadError}</div> : null}
            <Items
              noun="document"
              count={state.documents.length}
              onAdd={() => addItem("documents", newDocument())}
              onRemove={(i) => removeItem("documents", i)}
              render={(idx) => {
                const d = state.documents[idx];
                return (
                  <>
                    <Pick
                      label="Type"
                      value={d.docTypeId}
                      onChange={(v) => setItem("documents", idx, { docTypeId: v })}
                      options={documentTypes.map((t) => ({ value: String(t.valueId), label: t.label }))}
                    />
                    <Field
                      label="Number (shown masked)"
                      value={d.documentNumber}
                      onChange={(v) => setItem("documents", idx, { documentNumber: v })}
                    />
                    <div>
                      <span className={sky.label}>File (PDF or image)</span>
                      {d.fileUrl ? (
                        <div className={w.uploaded}>
                          <Check size={15} aria-hidden /> Uploaded ·{" "}
                          <a href={d.fileUrl} target="_blank" rel="noreferrer">
                            View
                          </a>{" "}
                          ·{" "}
                          <button
                            type="button"
                            className={w.linkBtn}
                            onClick={() => setItem("documents", idx, { fileUrl: "" })}
                          >
                            Change
                          </button>
                        </div>
                      ) : uploading === idx ? (
                        <div className={w.uploaded}>Uploading…</div>
                      ) : (
                        <input
                          type="file"
                          accept="application/pdf,image/png,image/jpeg,image/webp"
                          onChange={(e) => uploadDocFile(idx, e.target.files?.[0])}
                          className={w.file}
                        />
                      )}
                    </div>
                  </>
                );
              }}
            />
            <div className={w.summary}>
              <h3>Check before submitting</h3>
              <dl>
                <div>
                  <dt>Applicant</dt>
                  <dd>{state.applicantName.trim() || "—"}</dd>
                </div>
                <div>
                  <dt>Course</dt>
                  <dd>
                    {programmeName} · {ayLabel}
                  </dd>
                </div>
                <div>
                  <dt>Category</dt>
                  <dd>{labelOf(categories, state.categoryId)}</dd>
                </div>
                <div>
                  <dt>Hostel</dt>
                  <dd>{state.isHosteller ? "Hosteller" : "Day scholar"}</dd>
                </div>
                <div>
                  <dt>Addresses</dt>
                  <dd>{filled.addresses}</dd>
                </div>
                <div>
                  <dt>Guardians</dt>
                  <dd>{filled.guardians}</dd>
                </div>
                <div>
                  <dt>Previous studies</dt>
                  <dd>{filled.studies}</dd>
                </div>
                <div>
                  <dt>Documents</dt>
                  <dd>{filled.documents}</dd>
                </div>
              </dl>
            </div>
          </>
        ) : null}
      </div>

      <div className={w.nav}>
        {step > 0 ? (
          <button type="button" className={`${sky.button} ${sky.ghost}`} onClick={() => goTo(step - 1)}>
            <ArrowLeft size={16} aria-hidden /> Back
          </button>
        ) : (
          <span />
        )}
        {step < last ? (
          <button type="button" className={`${sky.button} ${sky.primary}`} onClick={() => goTo(step + 1)}>
            Next: {STEPS[step + 1]} <ArrowRight size={16} aria-hidden />
          </button>
        ) : (
          <SkySubmit className={`${sky.button} ${sky.primary}`} pendingLabel="Saving…">
            Submit application
          </SkySubmit>
        )}
      </div>
    </form>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className={w.group}>
      <h2>{title}</h2>
      <div className={w.grid}>{children}</div>
    </section>
  );
}

function Items({
  noun,
  addLabel,
  count,
  onAdd,
  onRemove,
  render,
}: {
  noun: string;
  addLabel?: string;
  count: number;
  onAdd: () => void;
  onRemove: (idx: number) => void;
  render: (idx: number) => ReactNode;
}) {
  const title = noun.charAt(0).toUpperCase() + noun.slice(1);
  return (
    <div className={w.items}>
      {Array.from({ length: count }, (_, idx) => (
        <section key={idx} className={w.item}>
          <div className={w.itemHead}>
            <h2>
              {title} {idx + 1}
            </h2>
            {count > 1 ? (
              <button type="button" className={w.removeBtn} onClick={() => onRemove(idx)}>
                Remove
              </button>
            ) : null}
          </div>
          <div className={w.grid}>{render(idx)}</div>
        </section>
      ))}
      <button type="button" className={`${sky.button} ${sky.ghost} ${w.addBtn}`} onClick={onAdd}>
        <Plus size={16} aria-hidden /> {addLabel ?? `Add another ${noun}`}
      </button>
    </div>
  );
}

function Field({
  label,
  value,
  onChange,
  type = "text",
  inputMode,
  placeholder,
  error,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: string;
  inputMode?: "numeric" | "decimal";
  placeholder?: string;
  error?: string;
}) {
  return (
    <label className={w.field}>
      <span className={sky.label}>{label}</span>
      <input
        type={type}
        inputMode={inputMode}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={`${sky.input} ${error ? w.bad : ""}`}
        aria-invalid={error ? true : undefined}
      />
      {error ? <span className={w.fieldError}>{error}</span> : null}
    </label>
  );
}

function Pick({
  label,
  value,
  onChange,
  options,
  empty,
  disabled,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  options: Array<{ value: string; label: string }>;
  /** Offer a blank "Choose…" first, or a blank with these words. */
  empty?: boolean | string;
  disabled?: boolean;
}) {
  return (
    <label className={w.field}>
      <span className={sky.label}>{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className={sky.select}
        disabled={disabled}
      >
        {empty ? <option value="">{typeof empty === "string" ? empty : "Choose…"}</option> : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}
