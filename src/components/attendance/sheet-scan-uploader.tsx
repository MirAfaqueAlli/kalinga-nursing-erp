"use client";

import { useRef, useState, useTransition } from "react";

import { Camera, ImageUp, Loader2 } from "lucide-react";
import { useRouter } from "next/navigation";

import { uploadSheetScanAction } from "@/app/(app)/attendance/sheet-actions";
import s from "@/components/sky/sky.module.css";
import { shrinkPhoto } from "@/lib/shrink-photo";

const MAX_SIDE = 2400;
/** The server refuses larger photos (MAX_SCAN_BYTES). */
const MAX_BYTES = 5 * 1024 * 1024;

/** The class that is open; the photo is read for this class. */
export type SheetClass = {
  sessionId: number | null;
  slotId: number | null;
  offeringId: number;
  sectionId: number | null;
  date: string;
};

/** Takes a photo of the paper sheet and opens the same class again with its marks filled in. */
export function SheetScanUploader({
  forClass,
  current,
  label = "Take a photo",
}: {
  forClass: SheetClass;
  /** The sheet being checked on this page; its photos stay when another page is added. */
  current?: { sheetId: number; scanIds: number[] };
  label?: string;
}) {
  const router = useRouter();
  const fileRef = useRef<HTMLInputElement>(null);
  const cameraRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [errors, setErrors] = useState<string[]>([]);
  const [isNavigating, startTransition] = useTransition();

  async function handleFiles(list: FileList | null) {
    if (!list || list.length === 0) return;
    const files = [...list];
    setErrors([]);
    const done: Array<{ scanId: number; sheetId: number }> = [];
    const errs: string[] = [];
    for (let i = 0; i < files.length; i++) {
      setBusy(files.length > 1 ? `Reading photo ${i + 1} of ${files.length}…` : "Reading the sheet…");
      const photo = await shrinkPhoto(files[i], MAX_SIDE);
      if (photo.size > MAX_BYTES) {
        const tooLarge = "This photo is too large. Set the camera to a smaller photo size and take it again.";
        errs.push(files.length > 1 ? `Photo ${i + 1}: ${tooLarge}` : tooLarge);
        continue;
      }
      const fd = new FormData();
      fd.append("photo", photo, "sheet.jpg");
      for (const [k, v] of Object.entries(forClass)) if (v !== null) fd.append(k, String(v));
      try {
        const res = await uploadSheetScanAction(fd);
        if (res.ok) done.push(res.scan);
        else errs.push(files.length > 1 ? `Photo ${i + 1}: ${res.error}` : res.error);
      } catch {
        errs.push(files.length > 1 ? `Photo ${i + 1}: not sent.` : "Not sent. Check the connection and try again.");
      }
    }
    setBusy(null);
    if (fileRef.current) fileRef.current.value = "";
    if (cameraRef.current) cameraRef.current.value = "";
    if (new Set(done.map((d) => d.sheetId)).size > 1) {
      errs.push("These photos are of different sheets. Use one sheet for a class.");
      done.length = 0;
    }
    setErrors(errs);
    if (done.length === 0) return;
    const kept = current && done[0].sheetId === current.sheetId ? current.scanIds : [];
    const q = new URLSearchParams(window.location.search);
    q.set("scan", [...kept, ...done.map((d) => d.scanId)].join(","));
    startTransition(() => router.push(`/attendance/take?${q}`));
  }

  const working = busy !== null || isNavigating;

  return (
    <div className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          disabled={working}
          onClick={() => cameraRef.current?.click()}
          className={`${s.button} ${s.primary} ${s.small}`}
        >
          {working ? <Loader2 className="h-4 w-4 animate-spin" /> : <Camera className="h-4 w-4" />}
          {busy ?? (isNavigating ? "Filling in the marks…" : label)}
        </button>
        <button
          type="button"
          disabled={working}
          onClick={() => fileRef.current?.click()}
          className={`${s.button} ${s.ghost} ${s.small}`}
        >
          <ImageUp className="h-4 w-4" /> Choose photos
        </button>
        <input ref={cameraRef} type="file" accept="image/*" capture="environment" className="hidden" onChange={(e) => void handleFiles(e.target.files)} />
        <input ref={fileRef} type="file" accept="image/*" multiple className="hidden" onChange={(e) => void handleFiles(e.target.files)} />
      </div>
      {errors.length > 0 ? (
        <div className={`${s.banner} ${s.bannerError}`} style={{ marginTop: 14 }} role="alert">
          {errors.map((e, i) => (
            <div key={i}>{e}</div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
