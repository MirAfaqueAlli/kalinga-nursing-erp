import type { ReactNode } from "react";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen bg-[#f5f8fb] text-[#172b3a] antialiased">
      {children}
    </div>
  );
}
