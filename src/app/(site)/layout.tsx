import type { ReactNode } from "react";

import { jakarta } from "@/lib/fonts";

/** The public website (no sign-in). */
export default function SiteLayout({ children }: { children: ReactNode }) {
  return <div className={jakarta.variable}>{children}</div>;
}
