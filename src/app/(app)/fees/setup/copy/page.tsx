import { redirect } from "next/navigation";

import { CopyForm } from "@/components/fees/setup/copy-form";
import { SkyHero, SkyPage } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { listCopy, listSessions, SETUP_PATH } from "@/lib/fee-setup";

export const dynamic = "force-dynamic";

/** All fees of one year, to be corrected and saved for the next one. */
export default async function CopyFeesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, , sessions] = await Promise.all([searchParams, requirePermission("fees.structure.add"), listSessions()]);
  const from = sessions.find((s) => String(s.ayId) === sp.from);
  const to = sessions.find((s) => String(s.ayId) === sp.to);
  const list = from && to && from !== to ? await listCopy(from.ayId, to.ayId) : [];
  if (!from || !to || list.length === 0) redirect(to ? `${SETUP_PATH}?year=${to.ayId}` : SETUP_PATH);

  return (
    <SkyPage>
      <SkyHero badge="Fee Setup" title={`Fees for ${to.label}`} text={`Copied from ${from.label}. Correct the amounts, then save.`} back={{ href: `${SETUP_PATH}?year=${to.ayId}` }} />
      <CopyForm from={from.ayId} to={{ ayId: to.ayId, label: to.label }} courses={list} />
    </SkyPage>
  );
}
