"use client";

import { useRouter } from "next/navigation";

import sky from "@/components/sky/sky.module.css";

/** A date box that opens that day as soon as it is chosen. */
export function DateField({ value, max, path }: { value: string; max: string; path: string }) {
  const router = useRouter();
  return (
    <input
      type="date"
      defaultValue={value}
      max={max}
      aria-label="Date"
      className={sky.input}
      onChange={(e) => {
        const v = e.target.value;
        // While a year is being typed the box holds dates like 0002-01-01.
        if (v && v >= "2000-01-01" && v <= max) router.replace(`${path}?date=${v}`);
      }}
    />
  );
}
