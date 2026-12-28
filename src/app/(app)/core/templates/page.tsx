import { asc, eq } from "drizzle-orm";

import { SkyBanner, SkyHero, SkyPage } from "@/components/sky/kit";
import {
  TemplatesWorkspace,
  type TemplateState,
} from "@/components/templates/templates-workspace";
import { db } from "@/db";
import { institution, messageTemplate, reminderRule } from "@/db/schema";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { SEED_MESSAGE_TEMPLATES } from "@/lib/c1-defaults";
import { oneNumber } from "@/lib/certificate-rules";
import { getSetting } from "@/lib/settings";
import {
  TEMPLATE_GROUPS,
  TEMPLATES,
  type TemplateDef,
  type TemplateGroup,
} from "@/lib/template-registry";

/** Emails that only go out while a switch in Settings is on. */
const EMAIL_GATES: ReadonlyArray<{
  key: string;
  label: string;
  group: string;
  applies: (d: TemplateDef) => boolean;
}> = [
  {
    key: "clinical.notify_by_email",
    label: "Clinical emails",
    group: "clinical",
    applies: (d) => d.group === "clinical",
  },
  {
    key: "exams.notify_by_email",
    label: "Exam emails",
    group: "exams",
    applies: (d) => d.group === "exams",
  },
  {
    key: "grievances.notify_by_email",
    label: "Grievance emails",
    group: "grievances",
    applies: (d) => d.code === "grievance_update",
  },
  {
    key: "discipline.notify_by_email",
    label: "Discipline emails",
    group: "discipline",
    applies: (d) => d.code === "disciplinary_action_issued" || d.code === "discipline_explain",
  },
];

export default async function TemplatesPage({
  searchParams,
}: {
  searchParams: Promise<{ group?: string; error?: string; notice?: string }>;
}) {
  const session = await requirePermission("core.template.view");
  const { group, error, notice } = await searchParams;
  const canEdit = hasPermission(session, "core.template.edit");

  const [rows, instRows, rules, gateValues] = await Promise.all([
    db.select().from(messageTemplate).orderBy(asc(messageTemplate.code)),
    db.select({ name: institution.name }).from(institution).limit(1),
    db
      .select({
        name: reminderRule.name,
        templateCode: reminderRule.templateCode,
      })
      .from(reminderRule)
      .where(eq(reminderRule.isActive, 1)),
    Promise.all(EMAIL_GATES.map((g) => getSetting<boolean>(g.key, true))),
  ]);

  const byCode = new Map(rows.map((r) => [r.code, r.code.startsWith("cert_template_") ? { ...r, body: oneNumber(r.body) } : r]));
  const defaults = new Map(SEED_MESSAGE_TEMPLATES.map((t) => [t.code, t]));
  const known = new Set(TEMPLATES.map((t) => t.code));
  const offGates = EMAIL_GATES.filter((_, i) => gateValues[i] === false);

  const states: Record<string, TemplateState> = {};
  for (const def of TEMPLATES) {
    const row = byCode.get(def.code);
    const seed = defaults.get(def.code);
    const gate = offGates.find((g) => g.applies(def));
    states[def.code] = {
      code: def.code,
      row: row
        ? {
            templateId: row.templateId,
            subject: row.subject ?? "",
            body: row.body,
            isActive: row.isActive === 1,
          }
        : null,
      defaultSubject: seed?.subject ?? null,
      defaultBody: seed?.body ?? null,
      usedBy: rules
        .filter((r) => r.templateCode === def.code)
        .map((r) => r.name),
      gateOff: gate ? { label: gate.label, group: gate.group } : null,
    };
  }

  const initialGroup: TemplateGroup = TEMPLATE_GROUPS.some(
    (g) => g.id === group,
  )
    ? (group as TemplateGroup)
    : TEMPLATE_GROUPS[0].id;

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={`${TEMPLATES.length} templates`}
        title="Templates"
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={error} />
        <SkyBanner tone="ok" message={notice} />
      </div>

      <TemplatesWorkspace
        initialGroup={initialGroup}
        states={states}
        canEdit={canEdit}
        institutionName={instRows[0]?.name ?? "Nursing College"}
        unused={rows
          .filter((r) => !known.has(r.code))
          .map((r) => ({ code: r.code, subject: r.subject }))}
      />
    </SkyPage>
  );
}
