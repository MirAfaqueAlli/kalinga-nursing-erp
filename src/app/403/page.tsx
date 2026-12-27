import Link from "next/link";

export default function ForbiddenPage() {
  return (
    <div className="flex min-h-screen flex-col items-center justify-center bg-slate-50 p-6 text-center">
      <h1 className="text-6xl font-bold text-slate-300">403</h1>
      <p className="mt-4 text-lg font-medium text-slate-900">
        You don&apos;t have access to this page.
      </p>
      <p className="mt-1 text-sm text-slate-500">
        This area is restricted by your role and permissions.
      </p>
      <Link
        href="/dashboard"
        className="mt-6 rounded-lg bg-teal-600 px-4 py-2 text-sm font-semibold text-white transition hover:bg-teal-700"
      >
        Back to dashboard
      </Link>
    </div>
  );
}
