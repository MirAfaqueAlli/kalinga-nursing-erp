"use client";

/** Checks or clears every checkbox named `name` in the same form. */
export function SelectAll({ name, label, className }: { name: string; label: string; className?: string }) {
  return (
    <input
      type="checkbox"
      aria-label={label}
      className={className ?? "h-4 w-4 rounded border-slate-300 text-teal-600"}
      onChange={(e) => {
        const form = e.currentTarget.form;
        if (!form) return;
        form
          .querySelectorAll<HTMLInputElement>(`input[type="checkbox"][name="${name}"]:not(:disabled)`)
          .forEach((box) => {
            box.checked = e.currentTarget.checked;
          });
      }}
    />
  );
}
