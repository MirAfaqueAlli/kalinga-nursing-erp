import Image from "next/image";
import { redirect } from "next/navigation";
import { ShieldCheck } from "lucide-react";

import { LoginForm } from "@/components/auth/login-form";
import { getSessionUser } from "@/lib/auth";

export default async function LoginPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; message?: string }>;
}) {
  const { error, message } = await searchParams;

  const user = await getSessionUser();
  if (user) redirect("/dashboard");

  return (
    <main className="relative flex min-h-screen w-full flex-col overflow-hidden bg-[#f5f8fb] lg:flex-row">
      {/* Left panel: Brand header, login card & subtle ERP backdrop */}
      <section className="relative flex flex-1 flex-col items-center justify-center bg-gradient-to-b from-[#f6f9fc] via-[#f7fafd] to-[#eef4fb] px-5 py-8 sm:px-10 lg:w-[49%] lg:flex-none lg:py-10 xl:w-[47%]">
        {/* Subtle decorative clinical plus marks */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-7 left-7 hidden select-none text-[#2868ad]/[0.07] sm:block"
        >
          <svg width="88" height="64" viewBox="0 0 88 64" fill="currentColor">
            <path d="M18 0h10v18h18v10H28v18H18V28H0V18h18V0zm46 28h7v10h10v7H71v10h-7V45H54v-7h10V28z" />
          </svg>
        </div>

        {/* Subtle bottom wave ribbon matching ERP navy & cobalt palette */}
        <svg
          aria-hidden="true"
          viewBox="0 0 800 120"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 h-14 w-full opacity-90 sm:h-16"
        >
          <path
            d="M0,76 C190,12 410,124 800,52 L800,120 L0,120 Z"
            fill="#2868ad"
            fillOpacity="0.14"
          />
          <path
            d="M0,94 C240,42 520,126 800,74 L800,120 L0,120 Z"
            fill="#153c50"
            fillOpacity="0.18"
          />
        </svg>

        <div className="relative z-10 flex w-full max-w-[420px] flex-col items-center">
          {/* College logo & ERP identity */}
          <div className="mb-6 flex flex-col items-center text-center">
            <Image
              src="/logo.png"
              alt="Kalinga Nursing School"
              width={743}
              height={209}
              loading="eager"
              className="h-12 w-auto object-contain sm:h-14"
            />
            <div className="mt-3 flex items-center gap-3">
              <span className="h-px w-8 bg-[#b8cce0]" />
              <span className="text-[11px] font-extrabold tracking-[0.22em] text-[#2868ad] uppercase">
                ERP System
              </span>
              <span className="h-px w-8 bg-[#b8cce0]" />
            </div>
            <p className="mt-1 text-xs font-medium italic text-[#718191]">
              Learn &bull; Practice &bull; Serve
            </p>
          </div>

          <LoginForm error={error} message={message} />

          <div className="mt-5 flex items-center gap-1.5 text-xs font-medium text-[#718191]">
            <ShieldCheck className="h-4 w-4 text-[#2868ad]" />
            <span>Secure &amp; Trusted Portal</span>
          </div>
        </div>
      </section>

      {/* Right panel (top banner on mobile): Campus photo with curved transition */}
      <section className="relative order-first h-44 w-full shrink-0 overflow-hidden bg-[#153c50] sm:h-52 lg:order-last lg:h-auto lg:min-h-screen lg:flex-1">
        <Image
          src="/campus.jpg"
          alt="Kalinga Nursing College campus building"
          fill
          sizes="(min-width: 1024px) 54vw, 100vw"
          loading="eager"
          className="object-cover object-center"
        />

        {/* Subtle ERP-toned atmospheric vignette without hiding the campus sign */}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-[#153c50]/30 via-transparent to-[#2868ad]/20"
        />

        {/* Top-right subtle academic year pill */}
        <div className="pointer-events-none absolute top-4 right-4 z-10 hidden items-center gap-2 rounded-full border border-white/25 bg-[#153c50]/65 px-3.5 py-1.5 text-xs font-semibold text-white backdrop-blur-sm sm:inline-flex">
          <span className="h-2 w-2 rounded-full bg-[#34d399]" />
          <span>Academic Portal &middot; 2026–27</span>
        </div>

        {/* Desktop curved wave divider joining left paper canvas into campus photo */}
        <svg
          aria-hidden="true"
          viewBox="0 0 120 800"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-y-0 -left-px z-10 hidden h-full w-24 lg:block xl:w-28"
        >
          <defs>
            <linearGradient id="loginLeftPanelFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#f6f9fc" />
              <stop offset="50%" stopColor="#f7fafd" />
              <stop offset="100%" stopColor="#eef4fb" />
            </linearGradient>
          </defs>
          <path
            d="M 112 0 L 120 0 C 34 250, 32 530, 116 800 L 106 800 C 24 530, 26 250, 112 0 Z"
            fill="#153c50"
            fillOpacity="0.28"
          />
          <path
            d="M 90 0 L 112 0 C 26 250, 24 530, 106 800 L 82 800 C 2 530, 4 250, 90 0 Z"
            fill="#2868ad"
          />
          <path
            d="M 0 0 L 90 0 C 4 250, 2 530, 82 800 L 0 800 Z"
            fill="url(#loginLeftPanelFill)"
          />
        </svg>
      </section>
    </main>
  );
}
