"use client";

import { useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import Link from "next/link";
import {
  Eye,
  EyeOff,
  GraduationCap,
  Lock,
  LogIn,
  ShieldCheck,
  User,
  Users,
} from "lucide-react";

import { loginAction } from "@/lib/auth/actions";
import { cn } from "@/lib/utils";

type PortalRole = "student" | "faculty" | "admin";

const PORTAL_MODES: Array<{
  id: PortalRole;
  label: string;
  placeholder: string;
  hint: string;
  icon: typeof GraduationCap;
}> = [
  {
    id: "student",
    label: "Student",
    placeholder: "Student username or email",
    hint: "Sign in with your student portal username or registered email.",
    icon: GraduationCap,
  },
  {
    id: "faculty",
    label: "Faculty",
    placeholder: "Faculty username or email",
    hint: "Sign in with your faculty/staff username or college email.",
    icon: Users,
  },
  {
    id: "admin",
    label: "Admin",
    placeholder: "Admin username or email",
    hint: "Sign in with your administrative or office staff credentials.",
    icon: ShieldCheck,
  },
];

function SubmitButton() {
  const { pending } = useFormStatus();

  return (
    <button
      type="submit"
      disabled={pending}
      className="inline-flex w-full cursor-pointer items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-[#1e528c] to-[#2868ad] px-4 py-2.5 text-sm font-semibold text-white shadow-[0_6px_18px_rgba(40,104,173,0.28)] transition hover:from-[#173b50] hover:to-[#1e528c] focus-visible:outline-none focus-visible:ring-3 focus-visible:ring-[#8eb9e6] disabled:cursor-not-allowed disabled:opacity-70"
    >
      <LogIn className="h-4 w-4" />
      {pending ? "Signing in..." : "Login"}
    </button>
  );
}

export function LoginForm({
  error,
  message,
}: {
  error?: string;
  message?: string;
}) {
  const [showPassword, setShowPassword] = useState(false);
  const [portalMode, setPortalMode] = useState<PortalRole | null>(null);
  const usernameInputRef = useRef<HTMLInputElement>(null);

  const activeMode = PORTAL_MODES.find((m) => m.id === portalMode) ?? null;

  function handlePortalSelect(mode: PortalRole) {
    setPortalMode((prev) => (prev === mode ? null : mode));
    usernameInputRef.current?.focus();
  }

  return (
    <div className="w-full rounded-2xl border border-[#e4ebf1] bg-white p-6 shadow-[0_10px_32px_rgba(23,59,80,0.08)] sm:p-7">
      <div className="mb-5 text-center">
        <h1 className="text-xl font-bold tracking-tight text-[#172b3a]">
          Login to Your Account
        </h1>
        <p className="mt-1 text-xs font-medium text-[#718191]">
          Access your academic &amp; campus portal
        </p>
      </div>

      {message ? (
        <div
          role="status"
          className="mb-4 rounded-xl border border-[#c8e6d8] bg-[#eaf6f0] px-3.5 py-2.5 text-xs font-medium text-[#32836a]"
        >
          {message}
        </div>
      ) : null}

      {error ? (
        <div
          role="alert"
          className="mb-4 rounded-xl border border-[#f5d0ce] bg-[#fff0ef] px-3.5 py-2.5 text-xs font-medium text-[#bd5555]"
        >
          {error}
        </div>
      ) : null}

      <form action={loginAction} className="space-y-4">
        <div>
          <label htmlFor="username" className="sr-only">
            Username or email
          </label>
          <div className="relative">
            <User className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#718191]" />
            <input
              ref={usernameInputRef}
              id="username"
              name="username"
              required
              autoComplete="username"
              placeholder={activeMode?.placeholder ?? "Username or email"}
              className="w-full rounded-xl border border-[#dce5ee] bg-[#f8fbfd] py-2.5 pr-3.5 pl-10 text-sm text-[#172b3a] placeholder:text-[#8c9baa] transition focus:border-[#2868ad] focus:bg-white focus:outline-none focus:ring-3 focus:ring-[#2868ad]/15"
            />
          </div>
        </div>

        <div>
          <label htmlFor="password" className="sr-only">
            Password
          </label>
          <div className="relative">
            <Lock className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[#718191]" />
            <input
              id="password"
              name="password"
              type={showPassword ? "text" : "password"}
              required
              autoComplete="current-password"
              placeholder="Password"
              className="w-full rounded-xl border border-[#dce5ee] bg-[#f8fbfd] py-2.5 pr-10 pl-10 text-sm text-[#172b3a] placeholder:text-[#8c9baa] transition focus:border-[#2868ad] focus:bg-white focus:outline-none focus:ring-3 focus:ring-[#2868ad]/15"
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? "Hide password" : "Show password"}
              className="absolute top-1/2 right-2.5 -translate-y-1/2 cursor-pointer rounded-md p-1 text-[#718191] transition hover:bg-[#eaf2fb] hover:text-[#2868ad]"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <label className="inline-flex cursor-pointer items-center gap-2 font-medium text-[#5c6d7d] select-none">
            <input
              type="checkbox"
              name="rememberMe"
              className="h-3.5 w-3.5 cursor-pointer rounded border-[#cbd7e3] accent-[#2868ad]"
            />
            Remember me
          </label>
          <Link
            href="/forgot-password"
            className="font-semibold text-[#2868ad] transition hover:text-[#1e528c] hover:underline"
          >
            Forgot password?
          </Link>
        </div>

        <SubmitButton />
      </form>

      <div className="mt-5">
        <div className="relative flex items-center justify-center">
          <div className="w-full border-t border-[#e4ebf1]" />
          <span className="bg-white px-3 text-xs font-medium whitespace-nowrap text-[#718191]">
            or select portal
          </span>
          <div className="w-full border-t border-[#e4ebf1]" />
        </div>

        <div className="mt-3 grid grid-cols-3 gap-2">
          {PORTAL_MODES.map((mode) => {
            const Icon = mode.icon;
            const selected = portalMode === mode.id;
            return (
              <button
                key={mode.id}
                type="button"
                onClick={() => handlePortalSelect(mode.id)}
                aria-pressed={selected}
                className={cn(
                  "inline-flex cursor-pointer items-center justify-center gap-1.5 rounded-xl border px-2.5 py-2 text-xs font-semibold transition",
                  selected
                    ? "border-[#2868ad] bg-[#eaf2fb] text-[#1e528c] shadow-2xs"
                    : "border-[#e4ebf1] bg-white text-[#172b3a] hover:border-[#bfd2e6] hover:bg-[#f5f8fb]",
                )}
              >
                <Icon
                  className={cn(
                    "h-3.5 w-3.5 shrink-0",
                    selected ? "text-[#2868ad]" : "text-[#4f7fa3]",
                  )}
                />
                <span>{mode.label}</span>
              </button>
            );
          })}
        </div>

        {activeMode ? (
          <p className="mt-2.5 text-center text-xs text-[#718191]">
            {activeMode.hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}
