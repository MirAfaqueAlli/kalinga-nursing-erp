import { CheckCircle2, FileText, Users } from "lucide-react";
import Link from "next/link";

import { GiveForm } from "@/components/fees/give-form";
import { planText } from "@/components/fees/plan-text";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { yearLabel } from "@/lib/counter-rules";
import { todayCollegeIso } from "@/lib/fees";
import { FEES_STUDENTS_PATH } from "@/lib/fees-overview";
import { listGroupsWithoutFees, listPlanOptions, listStudentsWithoutFees, previewGroupPlan, type FeeGroup } from "@/lib/give-fees";

export const dynamic = "force-dynamic";

const PATH = `${FEES_STUDENTS_PATH}/give`;
const groupText = (g: FeeGroup) => `${g.batchName}, ${yearLabel(g.yearNo)}, ${g.ayLabel} (${g.students})`;

/** The year's fees for a whole batch at once. */
export default async function GiveFeesPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [sp, session] = await Promise.all([searchParams, requirePermission("fees.billing.assign")]);
  const [groups, plans] = await Promise.all([listGroupsWithoutFees(), listPlanOptions()]);
  const group = groups.find((g) => g.key === sp.group) ?? (groups.length === 1 ? groups[0] : null);
  const plan = plans.find((p) => String(p.planId) === sp.planId) ?? null;
  const students = group ? await listStudentsWithoutFees(group, plan?.planId ?? plans[0]?.planId ?? null) : [];
  const set = students.some((s) => s.structureId);

  return (
    <SkyPage>
      <SkyHero badge="Fees" title="Give Fees to a Batch" back={{ href: FEES_STUDENTS_PATH }} />
      {groups.length === 0 ? (
        <section className={`${sky.card} ${sky.rise}`}>
          <SkyEmpty icon={<CheckCircle2 size={22} aria-hidden />} title="Every student has their fees" />
        </section>
      ) : (
        <>
          <LeaveFilter
            key={`${group?.key}:${plan?.planId}`}
            action={PATH}
            hidden={{}}
            selects={[
              {
                name: "group",
                label: "Batch",
                value: group?.key ?? "",
                options: [{ value: "", label: "Choose a batch" }, ...groups.map((g) => ({ value: g.key, label: groupText(g) }))],
              },
              {
                name: "planId",
                label: "How the fees are paid",
                value: plan ? String(plan.planId) : "",
                options: [{ value: "", label: "How is it paid?" }, ...plans.map((p) => ({ value: String(p.planId), label: planText(p) }))],
              },
            ]}
            clearHref={null}
          />
          {group && !set ? (
            <section className={`${sky.card} ${sky.rise}`}>
              <SkyEmpty
                icon={<FileText size={22} aria-hidden />}
                title="The fee of this year is not set"
                text={`${group.batchName}, ${yearLabel(group.yearNo)}, ${group.ayLabel}`}
                action={
                  hasPermission(session, "fees.structure.view") ? (
                    <Link href="/fees/setup" className={`${sky.button} ${sky.primary}`}>
                      Set the fee
                    </Link>
                  ) : undefined
                }
              />
            </section>
          ) : group && plan ? (
            <GiveForm
              key={`${group.key}:${plan.planId}`}
              group={group.key}
              title={`${group.batchName}, ${yearLabel(group.yearNo)}, ${group.ayLabel}. ${planText(plan)}.`}
              planId={plan.planId}
              students={students}
              preview={await previewGroupPlan(students, plan.planId)}
              today={todayCollegeIso()}
            />
          ) : (
            <section className={`${sky.card} ${sky.rise}`}>
              <SkyEmpty
                icon={<Users size={22} aria-hidden />}
                title={group ? "Choose how the fees are paid" : "Choose a batch"}
                text={group ? "All at once, or in instalments." : "Only batches with students who have no fees yet are in the list."}
              />
            </section>
          )}
        </>
      )}
    </SkyPage>
  );
}
