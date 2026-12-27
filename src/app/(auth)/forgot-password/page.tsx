import Link from "next/link";

import { requestPasswordResetAction } from "@/lib/auth/actions";

export default async function ForgotPasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; sent?: string }>;
}) {
  const { error, sent } = await searchParams;

  return (
    <div className="flex min-h-screen items-center justify-center p-4">
      <div className="w-full max-w-sm">
      <div className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-teal-600 text-lg font-bold text-white">
            N
          </div>
          <h1 className="text-lg font-semibold text-slate-900">Forgot password</h1>
          <p className="text-sm text-slate-500">
            Enter your username or registered email to receive a reset link.
          </p>
        </div>

        {sent === "1" ? (
          <div className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-700">
            If an active account with an email address matches, a password reset
            email has been sent.
          </div>
        ) : null}

        {error ? (
          <div className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </div>
        ) : null}

        <form action={requestPasswordResetAction} className="space-y-4">
          <div>
            <label
              htmlFor="identifier"
              className="mb-1 block text-sm font-medium text-slate-700"
            >
              Username or email
            </label>
            <input
              id="identifier"
              name="identifier"
              required
              autoComplete="username"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>

          <button
            type="submit"
            className="w-full rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700"
          >
            Send reset link
          </button>
        </form>

        <div className="mt-4 text-center">
          <Link href="/login" className="text-xs font-medium text-slate-600 hover:text-slate-900">
            ← Back to sign in
          </Link>
        </div>
      </div>
    </div>
    </div>
  );
}
