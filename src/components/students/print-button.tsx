"use client";

import { Printer } from "lucide-react";

import s from "@/components/sky/sky.module.css";

export function PrintButton({ label = "Print" }: { label?: string }) {
  return (
    <button type="button" onClick={() => window.print()} className={`${s.button} ${s.ghost} ${s.small}`}>
      <Printer size={15} aria-hidden /> {label}
    </button>
  );
}
