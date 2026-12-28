import Link from "next/link";
import { redirect } from "next/navigation";

import a from "@/components/admissions/admissions.module.css";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { MyDocuments } from "@/components/students/my-documents";
import { requirePermission } from "@/lib/auth";
import { getMaster } from "@/lib/masters";
import { getProfileCheckForUser } from "@/lib/student-profile-check";
import { getStudentByUserId } from "@/lib/students";

/** Shown once, after a student chose their first password: what the college still needs from them. */
export default async function ProfileCheckPage({ searchParams }: { searchParams: Promise<{ welcome?: string; error?: string; notice?: string }> }) {
  const session = await requirePermission("student.self.view");
  const sp = await searchParams;
  if (sp.welcome !== "1") redirect("/students/my-profile");
  const [pc, profile, docTypes] = await Promise.all([getProfileCheckForUser(session.userId), getStudentByUserId(session.userId), getMaster("document_type")]);
  if (!pc || !profile) redirect("/dashboard");
  const { todoCount } = pc.check;

  return (
    <SkyPage>
      <SkyHero
        badge="Students"
        badgeText={profile.currentEnrollment?.rollNo ?? profile.admissionNo}
        title={`Welcome, ${pc.name}`}
        text={todoCount > 0 ? "The college still needs this from you. You can also do it later, under My Profile." : undefined}
        actions={
          <Link href="/dashboard" className={`${sky.button} ${sky.primary}`}>
            Go to my dashboard
          </Link>
        }
      />
      <SkyBanner tone="error" message={sp.error} />
      <SkyBanner tone="ok" message={sp.notice} />
      <div className={a.stack}>
        <MyDocuments
          items={pc.check.items}
          documents={profile.documents.map((d) => ({ docId: d.docId, code: pc.codeOf[d.docTypeId ?? 0] ?? null, title: d.docTypeLabel, fileUrl: d.fileUrl, verified: d.verified }))}
          types={docTypes.map((t) => ({ valueId: t.valueId, code: t.code, label: t.label }))}
          returnTo="/students/my-profile/check?welcome=1"
        />
      </div>
    </SkyPage>
  );
}
