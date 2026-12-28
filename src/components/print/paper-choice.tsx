"use client";

import { Ruler } from "lucide-react";
import { type FormEvent, useState } from "react";

import { SkyCancel, SkyDialog } from "@/components/sky/dialog-button";
import s from "@/components/sky/sky.module.css";
import { ownText, type PaperDoc, type PaperId, paperCss, readOwnSize, SHEET_CHOICES } from "@/lib/paper-rules";

import p from "./paper.module.css";
import { choosePaper, usePaper } from "./use-paper";

/** Chooses the paper of a kind of document and puts the page on it. */
export function PaperChoice({ doc }: { doc: PaperDoc }) {
  const paper = usePaper(doc);
  const [typing, setTyping] = useState(false);
  const css = paperCss(doc, paper);
  const choose = (id: PaperId) => (id === "own" ? setTyping(true) : choosePaper(doc, { ...paper, id }));
  return (
    <>
      {css ? <style>{css}</style> : null}
      <span className={p.choice}>
        <select className={`${s.select} ${p.select}`} aria-label="Paper size" value={paper.id} onChange={(e) => choose(e.target.value as PaperId)}>
          {SHEET_CHOICES.map((x) => (
            <option key={x.id} value={x.id}>
              {x.label} paper
            </option>
          ))}
          <option value="own">{paper.id === "own" && paper.own ? ownText(paper.own) : "Own size…"}</option>
        </select>
        {paper.id === "own" ? (
          <button type="button" className={`${s.button} ${s.ghost} ${s.small}`} onClick={() => setTyping(true)}>
            <Ruler size={15} aria-hidden /> Change size
          </button>
        ) : null}
      </span>
      {typing ? <OwnSizeDialog doc={doc} onClose={() => setTyping(false)} /> : null}
    </>
  );
}

function OwnSizeDialog({ doc, onClose }: { doc: PaperDoc; onClose: () => void }) {
  const { own } = usePaper(doc);
  const [error, setError] = useState<string | null>(null);
  const save = (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const text = (name: string) => String(f.get(name) ?? "");
    const read = readOwnSize({ width: text("width"), height: text("height"), unit: text("unit") });
    if ("error" in read) return setError(read.error);
    choosePaper(doc, { id: "own", own: read.size });
    e.currentTarget.closest("dialog")?.close();
  };
  const side = (name: "width" | "height", label: string) => (
    <div>
      <label className={s.label} htmlFor={`paper-${name}`}>
        {label}
      </label>
      <input id={`paper-${name}`} name={name} className={s.input} inputMode="decimal" maxLength={7} autoComplete="off" defaultValue={own?.[name]} />
    </div>
  );
  return (
    <SkyDialog title="Own paper size" onClose={onClose}>
      <form onSubmit={save} noValidate>
        <div className={p.sides}>
          {side("width", "Width")}
          {side("height", "Height")}
          <div>
            <label className={s.label} htmlFor="paper-unit">
              Unit
            </label>
            <select id="paper-unit" name="unit" className={s.select} defaultValue={own?.unit ?? "mm"}>
              <option value="mm">mm</option>
              <option value="in">inches</option>
            </select>
          </div>
        </div>
        {error ? (
          <p role="alert" className={`${s.banner} ${s.bannerError} ${p.error}`}>
            {error}
          </p>
        ) : null}
        <div className={s.dialogActions}>
          <SkyCancel />
          <button type="submit" className={`${s.button} ${s.primary}`}>
            Use this size
          </button>
        </div>
      </form>
    </SkyDialog>
  );
}
