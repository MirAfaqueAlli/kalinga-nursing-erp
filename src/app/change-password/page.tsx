import Link from "next/link";
import { redirect } from "next/navigation";

import { changePasswordAction } from "@/lib/auth/actions";
import { getSessionUser } from "@/lib/auth";

export default async function ChangePasswordPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; done?: string }>;
}) {
  const { error, done } = await searchParams;
  const user = await getSessionUser();
  if (!user) redirect("/login");
  // Forced after a temporary password; otherwise a voluntary change from the header menu.
  const forced = user.mustChangePassword;

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <div className="mb-6 text-center">
          <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-xl bg-teal-600 text-lg font-bold text-white">
            N
          </div>
          <h1 className="text-lg font-semibold text-slate-900">
            {forced ? "Set a new password" : "Change your password"}
          </h1>
          <p className="text-sm text-slate-500">
            {forced
              ? "You’re signed in with a temporary password. Choose a new one to continue."
              : "Enter your current password, then the new one twice. Your other devices will be signed out."}
          </p>
        </div>

        {done && !forced ? (
          <div className="mb-4 rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            Your password has been changed.
          </div>
        ) : null}

        {error ? (
          <div className="mb-4 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</div>
        ) : null}

        <form action={changePasswordAction} className="space-y-4">
          <div>
            <label htmlFor="currentPassword" className="mb-1 block text-sm font-medium text-slate-700">
              Current password
            </label>
            <input
              id="currentPassword"
              name="currentPassword"
              type="password"
              required
              autoComplete="current-password"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>
          <div>
            <label htmlFor="newPassword" className="mb-1 block text-sm font-medium text-slate-700">
              New password
            </label>
            <input
              id="newPassword"
              name="newPassword"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>
          <div>
            <label htmlFor="confirmPassword" className="mb-1 block text-sm font-medium text-slate-700">
              Confirm new password
            </label>
            <input
              id="confirmPassword"
              name="confirmPassword"
              type="password"
              required
              minLength={8}
              autoComplete="new-password"
              className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm focus:border-teal-500 focus:outline-none focus:ring-1 focus:ring-teal-500"
            />
          </div>
          <button
            type="submit"
            className="w-full rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700"
          >
            Update password
          </button>
        </form>

        {forced ? null : (
          <div className="mt-4 text-center">
            <Link href="/dashboard" className="text-sm text-slate-500 hover:text-slate-800">
              &larr; Back to dashboard
            </Link>
          </div>
        )}
      </div>
    </div>
  );
}
