"use client";

import { useEffect, useRef, useState } from "react";

import sky from "@/components/sky/sky.module.css";

import pc from "./photo-cropper.module.css";

/** Class names for the old look and for the sky pages (`look="sky"`). */
const LOOKS = {
  plain: {
    box: "space-y-3 rounded-lg border border-slate-200 bg-slate-50/70 p-3",
    row: "flex flex-wrap items-center gap-4",
    img: "h-20 w-20 rounded-lg border border-slate-300 object-cover",
    empty:
      "flex h-20 w-20 items-center justify-center rounded-lg border border-dashed border-slate-300 bg-white text-xs text-slate-400",
    side: "space-y-1.5",
    title: "text-xs font-medium text-slate-700",
    file: "block text-xs text-slate-600",
    remove: "text-xs text-red-600 hover:underline",
    crop: "space-y-2 rounded-lg border border-teal-200 bg-white p-3",
    canvas: "h-32 w-32 rounded-lg border border-slate-300",
    sliders: "flex-1 space-y-2 text-xs",
    sliderLabel: "block font-medium text-slate-600",
    buttons: "flex gap-2",
    use: "rounded-lg bg-teal-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-teal-700 disabled:opacity-50",
    cancel: "rounded-lg border border-slate-300 px-3 py-1.5 text-xs text-slate-600",
    error: "text-xs text-red-600",
  },
  sky: {
    box: pc.box,
    row: pc.row,
    img: pc.img,
    empty: pc.empty,
    side: pc.side,
    title: pc.title,
    file: pc.file,
    remove: pc.remove,
    crop: pc.crop,
    canvas: pc.canvas,
    sliders: pc.sliders,
    sliderLabel: pc.sliderLabel,
    buttons: pc.buttons,
    use: `${sky.button} ${sky.primary} ${sky.small}`,
    cancel: `${sky.button} ${sky.ghost} ${sky.small}`,
    error: pc.error,
  },
};

export function PhotoCropper({
  name = "photoUrl",
  initialUrl,
  subdir = "applications",
  onUploaded,
  look = "plain",
}: {
  look?: "plain" | "sky";
  name?: string;
  initialUrl?: string | null;
  subdir?: "applications" | "student-photos" | "staff-photos";
  onUploaded?: (url: string) => void;
}) {
  const [url, setUrl] = useState<string>(initialUrl ?? "");
  const [rawImageSrc, setRawImageSrc] = useState<string | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const imgRef = useRef<HTMLImageElement | null>(null);

  function drawPreview() {
    const canvas = canvasRef.current;
    const img = imgRef.current;
    if (!canvas || !img) return;
    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    const size = 240;
    canvas.width = size;
    canvas.height = size;
    ctx.fillStyle = "#f8fafc";
    ctx.fillRect(0, 0, size, size);

    const baseScale = Math.max(size / img.width, size / img.height);
    const drawW = img.width * baseScale * zoom;
    const drawH = img.height * baseScale * zoom;
    const x = (size - drawW) / 2 + offsetX;
    const y = (size - drawH) / 2 + offsetY;
    ctx.drawImage(img, x, y, drawW, drawH);
  }

  useEffect(() => {
    if (!rawImageSrc) return;
    const img = new Image();
    img.onload = () => {
      imgRef.current = img;
      drawPreview();
    };
    img.src = rawImageSrc;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rawImageSrc]);

  useEffect(() => {
    drawPreview();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [zoom, offsetX, offsetY]);

  function handleFileChange(file: File | undefined) {
    if (!file) return;
    setError(null);
    const reader = new FileReader();
    reader.onload = () => {
      setRawImageSrc(String(reader.result));
      setZoom(1);
      setOffsetX(0);
      setOffsetY(0);
    };
    reader.readAsDataURL(file);
  }

  async function uploadCropped() {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setBusy(true);
    setError(null);
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob(resolve, "image/jpeg", 0.9),
      );
      if (!blob) throw new Error("Could not process cropped photo");
      const fd = new FormData();
      fd.append("file", new File([blob], "photo.jpg", { type: "image/jpeg" }));
      fd.append("subdir", subdir);
      fd.append("mode", "image");

      const res = await fetch("/api/files/upload", { method: "POST", body: fd });
      const data = (await res.json()) as { url?: string; error?: string };
      if (!res.ok || !data.url) {
        throw new Error(data.error ?? "Upload failed");
      }
      setUrl(data.url);
      setRawImageSrc(null);
      onUploaded?.(data.url);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed");
    } finally {
      setBusy(false);
    }
  }

  const c = LOOKS[look];
  return (
    <div className={c.box}>
      <input type="hidden" name={name} value={url} />
      <div className={c.row}>
        {url ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img
            src={url}
            alt=""
            className={c.img}
          />
        ) : (
          <div className={c.empty}>
            No photo
          </div>
        )}
        <div className={c.side}>
          <div className={c.title}>{look === "sky" ? "Passport photo" : "Passport Photo Upload & Crop"}</div>
          <input
            type="file"
            accept="image/png,image/jpeg,image/webp"
            onChange={(e) => handleFileChange(e.target.files?.[0])}
            className={c.file}
          />
          {url ? (
            <button
              type="button"
              onClick={() => {
                setUrl("");
                onUploaded?.("");
              }}
              className={c.remove}
            >
              Remove photo
            </button>
          ) : null}
        </div>
      </div>

      {rawImageSrc ? (
        <div className={c.crop}>
          <div className={c.row}>
            <canvas
              ref={canvasRef}
              className={c.canvas}
            />
            <div className={c.sliders}>
              <div>
                <label className={c.sliderLabel}>
                  Zoom ({zoom.toFixed(1)}x)
                </label>
                <input
                  type="range"
                  min={1}
                  max={3}
                  step={0.1}
                  value={zoom}
                  onChange={(e) => setZoom(Number(e.target.value))}
                  className="w-full"
                />
              </div>
              <div>
                <label className={c.sliderLabel}>Horizontal Pan</label>
                <input
                  type="range"
                  min={-120}
                  max={120}
                  step={2}
                  value={offsetX}
                  onChange={(e) => setOffsetX(Number(e.target.value))}
                  className="w-full"
                />
              </div>
              <div>
                <label className={c.sliderLabel}>Vertical Pan</label>
                <input
                  type="range"
                  min={-120}
                  max={120}
                  step={2}
                  value={offsetY}
                  onChange={(e) => setOffsetY(Number(e.target.value))}
                  className="w-full"
                />
              </div>
            </div>
          </div>
          <div className={c.buttons}>
            <button
              type="button"
              onClick={uploadCropped}
              disabled={busy}
              className={c.use}
            >
              {busy ? "Uploading..." : "Crop & Use Photo"}
            </button>
            <button
              type="button"
              onClick={() => setRawImageSrc(null)}
              className={c.cancel}
            >
              Cancel
            </button>
          </div>
        </div>
      ) : null}

      {error ? <p className={c.error}>{error}</p> : null}
    </div>
  );
}
