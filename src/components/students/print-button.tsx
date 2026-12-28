"use client";

import { Printer } from "lucide-react";

import { PaperChoice } from "@/components/print/paper-choice";
import s from "@/components/sky/sky.module.css";
import type { PaperDoc } from "@/lib/paper-rules";

/** Opens the browser's print window (also "Save as PDF"). With `doc` the paper can be chosen; without it the size is fixed. */
export function PrintButton({ label = "Print", doc, primary }: { label?: string; doc?: PaperDoc; primary?: boolean }) {
  return (
    <>
      {doc ? <PaperChoice doc={doc} /> : null}
      <button type="button" onClick={() => window.print()} className={`${s.button} ${primary ? s.primary : `${s.ghost} ${s.small}`}`}>
        <Printer size={15} aria-hidden /> {label}
      </button>
    </>
  );
}
