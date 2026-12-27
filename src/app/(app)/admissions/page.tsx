import { count, eq, notInArray } from "drizzle-orm";
import { ClipboardList, Layers, type LucideIcon, PlusCircle, Plus, Users } from "lucide-react";
import Link from "next/link";

import a from "@/components/admissions/admissions.module.css";
import { SkyBand, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { db } from "@/db";
import { admissionApplication, student } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { isOpenBatch } from "@/lib/batch-rules";
import { getBatchStates } from "@/lib/batch-states";

const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** Decided applications; everything else is still waiting on the office. */
const DECIDED = ["admitted", "rejected"];

export default async function AdmissionsHomePage() {
  const session = await requireAnyPermission([
    "student.application.view",
    "student.batch.view",
    "student.profile.view",
  ]);
  const can = (code: string) => hasPermission(session, code);

  const [[apps], [waiting], states, [students]] = await Promise.all([
    db.select({ n: count() }).from(admissionApplication),
    db
      .select({ n: count() })
      .from(admissionApplication)
      .where(notInArray(admissionApplication.status, DECIDED)),
    getBatchStates(),
    db
      .select({ n: count() })
      .from(student)
      .where(eq(student.status, "active")),
  ]);

  const n = (x: { n: number } | undefined) => Number(x?.n ?? 0);
  const waitingN = n(waiting);
  const batchesN = [...states.values()].filter((b) => isOpenBatch(b.state)).length;

  const tiles: Array<{
    href: string;
    title: string;
    line: string;
    warn?: boolean;
    icon: LucideIcon;
    show: boolean;
  }> = [
    {
      href: "/admissions/applications",
      title: "Applications",
      line: waitingN > 0 ? `${waitingN} waiting` : plural(n(apps), "application"),
      icon: ClipboardList,
      show: can("student.application.view"),
    },
    {
      href: "/admissions/applications/new",
      title: "New Application",
      line: "Saved as you go",
      icon: PlusCircle,
      show: can("student.application.add"),
    },
    {
      href: "/admissions/batches",
      title: "Batches & Sections",
      line: plural(batchesN, "batch", "batches"),
      icon: Layers,
      show: can("student.batch.view"),
    },
    {
      href: "/students/directory",
      title: "Student Directory",
      line: plural(n(students), "student"),
      icon: Users,
      show: can("student.profile.view"),
    },
  ];

  return (
    <SkyPage>
      <SkyHero
        badge="Admissions"
        title="Admissions"
        actions={
          can("student.application.add") ? (
            <Link href="/admissions/applications/new" className={`${sky.button} ${sky.primary}`}>
              <Plus size={17} aria-hidden /> New application
            </Link>
          ) : null
        }
      />

      <div className={`${a.bandWrap} ${sky.rise}`}>
        <SkyBand
          label="Admission figures"
          items={[
            {
              label: "Applications",
              value: n(apps),
              href: can("student.application.view") ? "/admissions/applications" : undefined,
            },
            {
              label: "Waiting",
              value: waitingN,
              href: can("student.application.view") ? "/admissions/applications?status=waiting" : undefined,
            },
            {
              label: "Batches",
              value: batchesN,
              href: can("student.batch.view") ? "/admissions/batches" : undefined,
            },
            {
              label: "Students",
              value: n(students),
              href: can("student.profile.view") ? "/students/directory" : undefined,
            },
          ]}
        />
      </div>

      <div className={`${a.tiles} ${sky.rise}`}>
        {tiles
          .filter((t) => t.show)
          .map((t) => {
            const Icon = t.icon;
            return (
              <Link key={t.href} href={t.href} className={a.tile}>
                <span className={a.tileIcon}>
                  <Icon size={20} strokeWidth={1.9} aria-hidden />
                </span>
                <strong>{t.title}</strong>
                {t.warn ? <span className={a.tileWarn}>{t.line}</span> : <small>{t.line}</small>}
              </Link>
            );
          })}
      </div>
    </SkyPage>
  );
}
