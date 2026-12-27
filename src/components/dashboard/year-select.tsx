"use client";

import { usePathname, useRouter } from "next/navigation";

export function YearSelect({
  years,
  currentId,
  className,
  wrapperClassName,
}: {
  years: { id: number; label: string }[];
  currentId?: number;
  className?: string;
  wrapperClassName?: string;
}) {
  const router = useRouter();
  const pathname = usePathname();

  return (
    <div className={wrapperClassName}>
      <select
        aria-label="Academic year"
        className={className}
        value={currentId ? String(currentId) : ""}
        onChange={(event) => {
          const value = event.target.value;
          router.push(value ? `${pathname}?ay=${value}` : pathname);
        }}
      >
        {years.length === 0 ? (
          <option value="">No academic year</option>
        ) : (
          years.map((y) => (
            <option key={y.id} value={y.id}>
              {y.label}
            </option>
          ))
        )}
      </select>
    </div>
  );
}
