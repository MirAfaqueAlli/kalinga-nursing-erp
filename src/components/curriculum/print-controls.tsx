"use client";

import { Printer } from "lucide-react";

import s from "@/components/sky/sky.module.css";

/** Opens the browser's print dialog (also "Save as PDF"). */
export function PrintButton() {
  return (
    <button type="button" onClick={() => window.print()} className={`${s.button} ${s.primary}`}>
      <Printer size={16} aria-hidden /> Print / Save PDF
    </button>
  );
}
