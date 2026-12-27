import { count, eq, gte, sql } from "drizzle-orm";
import {
  AlertTriangle,
  Briefcase,
  Building2,
  CalendarDays,
  Check,
  CheckCircle2,
  ChevronRight,
  Circle,
  FileText,
  GitBranch,
  GraduationCap,
  ListChecks,
  type LucideIcon,
  Mail,
  Settings,
  ShieldCheck,
  Sliders,
  Upload,
  Users,
} from "lucide-react";
import Link from "next/link";
import { redirect } from "next/navigation";

import { SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { db } from "@/db";
import {
  academicYear,
  auditLog,
  department,
  masterType,
  messageOutbox,
  messageTemplate,
  programme,
  role,
  userAccount,
} from "@/db/schema";
import { requireAuth } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  buildSetupChecklist,
  type ChecklistItem,
  checklistProgress,
  loadSetupFacts,
} from "@/lib/setup-checklist";

import o from "./overview.module.css";

/** Old `/core?tab=…` links now open the dedicated pages. */
const OLD_TABS: Record<string, string> = {
  institution: "/core/institution",
  departments: "/core/departments",
  programmes: "/core/programmes",
  years: "/core/academic-years",
  roles: "/core/roles",
  users: "/core/users",
  audit: "/core/audit-log",
};

type Area = {
  href: string;
  title: string;
  /** Shown as the link's hover text, not on the page. */
  about: string;
  icon: LucideIcon;
  perm: string;
  /** One short figure beside the link. */
  stat?: { text: string; tone?: "warn" | "bad" };
};

type Section = { title: string; areas: Area[] };

export default async function CoreOverviewPage({
  searchParams,
}: {
  searchParams: Promise<{ tab?: string }>;
}) {
  const session = await requireAuth();
  const { tab } = await searchParams;
  if (tab && OLD_TABS[tab]) redirect(OLD_TABS[tab]);

  const can = (code: string) => hasPermission(session, code);
  const canSeeChecklist = can("core.setting.view");

  const [
    [depts],
    [progs],
    [currentYear],
    [users],
    [roles],
    [masters],
    [templates],
    [queued],
    [failed],
    [auditToday],
    facts,
  ] = await Promise.all([
    db.select({ n: count() }).from(department).where(eq(department.isActive, 1)),
    db.select({ n: count() }).from(programme).where(eq(programme.isActive, 1)),
    db
      .select({ label: academicYear.label })
      .from(academicYear)
      .where(eq(academicYear.isCurrent, 1))
      .limit(1),
    db.select({ n: count() }).from(userAccount).where(eq(userAccount.status, "active")),
    db.select({ n: count() }).from(role).where(eq(role.isActive, 1)),
    db.select({ n: count() }).from(masterType),
    db.select({ n: count() }).from(messageTemplate).where(eq(messageTemplate.isActive, 1)),
    db.select({ n: count() }).from(messageOutbox).where(eq(messageOutbox.status, "queued")),
    db.select({ n: count() }).from(messageOutbox).where(eq(messageOutbox.status, "failed")),
    db
      .select({ n: count() })
      .from(auditLog)
      .where(gte(auditLog.occurredAt, sql`CURDATE()`)),
    canSeeChecklist ? loadSetupFacts() : Promise.resolve(null),
  ]);

  const checklist = facts ? buildSetupChecklist(facts) : null;
  const institutionIncomplete = checklist?.some((i) => i.id === "institution" && i.status !== "done");
  const failedCount = Number(failed?.n ?? 0);
  const queuedCount = Number(queued?.n ?? 0);

  const sections: Section[] = [
    {
      title: "College",
      areas: [
        {
          href: "/core/institution",
          title: "Institution",
          about: "Name, Principal, address, registration and logo. Prints on certificates and receipts.",
          icon: Building2,
          perm: "core.institution.view",
          stat: institutionIncomplete ? { text: "Incomplete", tone: "warn" } : undefined,
        },
        {
          href: "/core/departments",
          title: "Departments",
          about: "Teaching departments and their heads.",
          icon: Briefcase,
          perm: "core.department.view",
          stat: { text: `${depts?.n ?? 0} active` },
        },
        {
          href: "/core/programmes",
          title: "Programmes",
          about: "The courses the college runs, their length and semesters.",
          icon: GraduationCap,
          perm: "core.programme.view",
          stat: { text: `${progs?.n ?? 0} active` },
        },
        {
          href: "/core/academic-years",
          title: "Academic Years",
          about: "Session dates and which year is current.",
          icon: CalendarDays,
          perm: "core.academic-year.view",
          stat: currentYear ? { text: currentYear.label } : { text: "None current", tone: "warn" },
        },
        {
          href: "/core/structure",
          title: "College Structure",
          about: "Departments, programmes, batches and sections at a glance.",
          icon: GitBranch,
          perm: "core.structure.view",
        },
      ],
    },
    {
      title: "Configuration",
      areas: [
        {
          href: "/core/masters",
          title: "Masters",
          about: "Drop-down lists used across the app: document types, attendance marks, clinical shifts, re-evaluation fees and more.",
          icon: ListChecks,
          perm: "core.master.view",
          stat: { text: `${masters?.n ?? 0} lists` },
        },
        {
          href: "/core/settings",
          title: "Settings",
          about: "Attendance limits, numbering patterns, fees, exams and other rules.",
          icon: Settings,
          perm: "core.setting.view",
        },
        {
          href: "/core/templates",
          title: "Templates",
          about: "The wording of emails and SMS the system sends.",
          icon: Sliders,
          perm: "core.template.view",
          stat: { text: `${templates?.n ?? 0} active` },
        },
      ],
    },
    {
      title: "People & access",
      areas: [
        {
          href: "/core/users",
          title: "Users",
          about: "Logins, contact details, roles and password resets.",
          icon: Users,
          perm: "core.user.view",
          stat: { text: `${users?.n ?? 0} active` },
        },
        {
          href: "/core/roles",
          title: "Roles & Permissions",
          about: "What each role can see and do.",
          icon: ShieldCheck,
          perm: "core.role.view",
          stat: { text: `${roles?.n ?? 0} roles` },
        },
        {
          href: "/core/import",
          title: "Data Import",
          about: "Bring in existing students and staff from a spreadsheet.",
          icon: Upload,
          perm: "core.import.manage",
        },
      ],
    },
    {
      title: "Monitoring",
      areas: [
        {
          href: "/core/outbox",
          title: "Outbox",
          about: "Emails and SMS sent by the system. Retry failures or send a test email.",
          icon: Mail,
          perm: "core.outbox.view",
          stat:
            failedCount > 0
              ? { text: `${failedCount} failed`, tone: "bad" }
              : queuedCount > 0
                ? { text: `${queuedCount} waiting` }
                : { text: "All sent" },
        },
        {
          href: "/core/audit-log",
          title: "Audit Log",
          about: "Who changed what, and when.",
          icon: FileText,
          perm: "core.audit.view",
          stat: { text: `${auditToday?.n ?? 0} ${Number(auditToday?.n ?? 0) === 1 ? "change" : "changes"} today` },
        },
      ],
    },
  ];

  const visible = sections
    .map((s) => ({ ...s, areas: s.areas.filter((a) => can(a.perm)) }))
    .filter((s) => s.areas.length > 0);

  if (visible.length === 0) redirect("/dashboard");

  const pending = checklist?.filter((i) => i.status !== "done").length ?? 0;

  return (
    <SkyPage>
      <SkyHero
        badge="Setup"
        badgeText={pending > 0 ? `${pending} ${pending === 1 ? "step" : "steps"} left` : undefined}
        title="Setup"
      />
      {checklist ? <SetupPanel items={checklist} /> : null}
      {visible.map((section) => (
        <section key={section.title} aria-labelledby={`area-${section.title}`}>
          <h2 id={`area-${section.title}`} className={o.sectionTitle}>
            {section.title}
          </h2>
          <div className={`${o.tiles} ${sky.rise}`}>
            {section.areas.map((area) => (
              <AreaTile key={area.href} area={area} />
            ))}
          </div>
        </section>
      ))}
    </SkyPage>
  );
}

function AreaTile({ area }: { area: Area }) {
  const Icon = area.icon;
  return (
    <Link href={area.href} title={area.about} className={o.tile}>
      <span className={o.tileIcon}>
        <Icon aria-hidden size={20} strokeWidth={1.9} />
      </span>
      <span className={o.tileText}>
        <strong>{area.title}</strong>
        {area.stat ? (
          area.stat.tone ? (
            <span className={`${o.statPill} ${area.stat.tone === "bad" ? o.bad : o.warn}`}>{area.stat.text}</span>
          ) : (
            <span className={o.stat}>{area.stat.text}</span>
          )
        ) : null}
      </span>
    </Link>
  );
}

function SetupPanel({ items }: { items: ChecklistItem[] }) {
  const { done, total } = checklistProgress(items);
  const pending = items.filter((i) => i.status !== "done");
  const finished = items.filter((i) => i.status === "done");
  const pct = total === 0 ? 100 : Math.round((done / total) * 100);

  if (pending.length === 0) {
    return (
      <div className={o.complete} role="status">
        <CheckCircle2 aria-hidden size={20} />
        Setup complete
      </div>
    );
  }

  return (
    <section className={o.setup} aria-label="Setup progress">
      <span className={o.orb} aria-hidden />
      <div className={o.setupMain}>
        <div className={o.progressHead}>
          <h2 className={o.progressTitle}>
            <span>{done}</span> of {total} done
          </h2>
          <span className={o.percent}>{pct}%</span>
        </div>
        <div
          className={o.track}
          role="progressbar"
          aria-valuenow={done}
          aria-valuemin={0}
          aria-valuemax={total}
          aria-label="Setup progress"
        >
          <div className={o.fill} style={{ width: `${pct}%` }} />
        </div>
        <ul className={`${o.steps} ${sky.rise}`}>
          {pending.map((item) => (
            <li key={item.id}>
              <Link href={item.href} className={o.step} title={item.why}>
                <span className={`${o.stepIcon} ${item.status === "warn" ? o.stepWarn : ""}`}>
                  {item.status === "warn" ? (
                    <AlertTriangle aria-label="Needs checking" size={16} />
                  ) : (
                    <Circle aria-label="To do" size={15} strokeWidth={2.2} />
                  )}
                </span>
                <span className={o.stepCopy}>
                  <strong>{item.task}</strong>
                  <small>{item.detail}</small>
                </span>
                <ChevronRight aria-hidden size={18} className={o.chevron} />
              </Link>
            </li>
          ))}
        </ul>
      </div>
      {finished.length > 0 ? (
        <div className={o.band}>
          <span className={o.bandGlow} aria-hidden />
          <span className={o.bandLabel}>Done</span>
          {finished.map((item) => (
            <span key={item.id} className={o.done} title={item.detail}>
              <Check aria-hidden size={14} strokeWidth={2.6} />
              {item.label}
            </span>
          ))}
        </div>
      ) : null}
    </section>
  );
}
