import f from "@/components/fees/fees.module.css";
import { SwitchButton, TypeButton } from "@/components/fees/setup/setup-dialogs";
import { SkyBanner, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { listTypes, setupTabs } from "@/lib/fee-setup";
import { WHO_PAYS } from "@/lib/fee-setup-rules";

export const dynamic = "force-dynamic";

/** What a fee is made of: who pays each part, and whether it is given back. */
export default async function FeeTypesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session, types] = await Promise.all([searchParams, requirePermission("fees.head.view"), listTypes()]);
  const edits = hasPermission(session, "fees.head.edit");
  const usedFor = (t: (typeof types)[number]) => {
    const text = [...(t.fees > 0 ? [t.fees === 1 ? "1 yearly fee" : `${t.fees} yearly fees`] : []), ...t.uses].join(", ");
    return text ? text[0].toUpperCase() + text.slice(1) : "–";
  };

  return (
    <SkyPage>
      <SkyHero badge="Fees" title="Fee Setup" back={{ href: "/fees" }} tabs={setupTabs(session, "types")} tabsLabel="Fee Setup" actions={edits ? <TypeButton /> : null} />
      <SkyBanner tone="ok" message={typeof sp.notice === "string" ? sp.notice : undefined} />
      <section className={`${sky.card} ${sky.rise}`}>
        <div className={sky.tableWrap}>
          <table className={`${sky.table} ${f.middle}`}>
            <thead>
              <tr>
                <th scope="col">Fee type</th>
                <th scope="col">Who pays it</th>
                <th scope="col">Given back</th>
                <th scope="col">Used for</th>
                {edits ? <th scope="col"><span className={f.quietHead}>Actions</span></th> : null}
              </tr>
            </thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.headId}>
                  <td>
                    <b>{t.name}</b> {t.isActive ? null : <span className={`${sky.pill} ${sky.pillGrey}`}>Switched off</span>}
                  </td>
                  <td data-label="Who pays it">{WHO_PAYS[t.appliesTo]}</td>
                  <td data-label="Given back">{t.back ? "Yes" : "No"}</td>
                  <td data-label="Used for">{usedFor(t)}</td>
                  {edits ? (
                    <td>
                      <div className={f.rowButtons}>
                        <TypeButton key={`${t.name}${t.appliesTo}${t.back}`} type={t} />
                        {t.isActive && (t.fees > 0 || t.uses.length > 0) ? null : <SwitchButton kind="type" id={t.headId} name={t.name} on={t.isActive} />}
                      </div>
                    </td>
                  ) : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </SkyPage>
  );
}
