import {
  AlertTriangle,
  CalendarRange,
  CheckCircle2,
  Circle,
} from "lucide-react";
import Link from "next/link";

import {
  AddYearButton,
  EditYearButton,
  HowItWorksButton,
  MakeCurrentButton,
} from "@/components/academic-years/year-dialogs";
import y from "@/components/academic-years/years.module.css";
import {
  SkyBanner,
  SkyEmpty,
  SkyHero,
  SkyPage,
  sky,
} from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";
import { requirePermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  formatDdMmYyyy,
  listYears,
  loadYearFacts,
  type ReadyItem,
  sortYears,
  suggestNextYear,
  switchWarnings,
  type YearFacts,
  yearPhase,
  type YearPhase,
  yearReadiness,
  type YearSpan,
} from "@/lib/academic-years";
import { todayIsoInCollegeTz } from "@/lib/attendance";

import {
  copyLeaveRulesToYear,
  createAcademicYear,
  setCurrentAcademicYear,
  updateAcademicYear,
} from "../actions";

const PHASE_PILL: Record<YearPhase, { label: string; className: string }> = {
  current: { label: "Current", className: sky.pillSky },
  upcoming: { label: "Upcoming", className: sky.pillAmber },
  past: { label: "Past", className: sky.pillGrey },
};

type Perms = { canEdit: boolean; canCopyRules: boolean };

export default async function AcademicYearsPage({
  searchParams,
}: {
  searchParams: Promise<{ error?: string; notice?: string }>;
}) {
  const session = await requirePermission("core.academic-year.view");
  const { error, notice } = await searchParams;
  const canAdd = hasPermission(session, "core.academic-year.add");
  const perms: Perms = {
    canEdit: hasPermission(session, "core.academic-year.edit"),
    canCopyRules:
      hasPermission(session, "staff.leave_rule.add") ||
      hasPermission(session, "student.leave_rule.add"),
  };

  const years = sortYears(await listYears());
  const facts = await loadYearFacts(years);
  const current = years.find((yr) => yr.isCurrent) ?? null;
  const today = todayIsoInCollegeTz();
  const next = suggestNextYear(years);

  const withPhase = years.map((yr) => ({ yr, phase: yearPhase(yr, current) }));
  const open = withPhase.filter((p) => p.phase !== "past");
  const past = withPhase.filter((p) => p.phase === "past");

  const card = ({ yr, phase }: (typeof withPhase)[number]) => (
    <YearCard
      key={yr.ayId}
      year={yr}
      facts={facts.get(yr.ayId)!}
      phase={phase}
      current={current}
      warnings={
        perms.canEdit && !yr.isCurrent
          ? switchWarnings({
              target: yr,
              current,
              today,
              facts: facts.get(yr.ayId)!,
            })
          : []
      }
      perms={perms}
    />
  );

  return (
    <SkyPage>
      <SkyHero
        back={{ href: "/core" }}
        badge="Setup"
        badgeText={current ? `Current: ${current.label}` : "No current year"}
        title="Academic Years"
        actions={
          <>
            <HowItWorksButton />
            {canAdd ? (
              <AddYearButton next={next} action={createAcademicYear} />
            ) : null}
          </>
        }
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={error} />
        <SkyBanner tone="ok" message={notice} />
      </div>

      {years.length === 0 ? (
        <SkyEmpty
          icon={<CalendarRange size={22} />}
          title="No academic years yet."
        />
      ) : (
        <>
          <div className={`${y.cards} ${sky.rise}`}>{open.map(card)}</div>
          {past.length > 0 ? (
            <>
              <h2 className={r.groupLabel}>Past years ({past.length})</h2>
              <div className={`${y.cards} ${y.off}`}>{past.map(card)}</div>
            </>
          ) : null}
        </>
      )}
    </SkyPage>
  );
}

function YearCard({
  year,
  facts,
  phase,
  current,
  warnings,
  perms,
}: {
  year: YearSpan;
  facts: YearFacts;
  phase: YearPhase;
  current: YearSpan | null;
  warnings: string[];
  perms: Perms;
}) {
  const pill = PHASE_PILL[phase];
  const live = phase !== "past";
  const ready = phase === "upcoming" ? yearReadiness(year, facts) : null;
  const noStaffRules = facts.staffLeaveRules === 0;
  const leaveMissing = noStaffRules || facts.studentLeaveRules === 0;
  const span = {
    startDate: year.startDate ?? "",
    endDate: year.endDate ?? "",
    label: year.label,
  };

  return (
    <section
      id={`ay-${year.ayId}`}
      className={`${sky.card} ${phase === "current" ? y.current : ""} scroll-mt-4`}
    >
      <div className={y.head}>
        <div>
          <h2 className={y.title}>
            {year.label}
            <span className={`${sky.pill} ${pill.className}`}>
              {pill.label}
            </span>
          </h2>
          <span className={y.dates}>
            {formatDdMmYyyy(year.startDate)} to {formatDdMmYyyy(year.endDate)}
          </span>
        </div>
        {perms.canEdit ? (
          <div className={y.buttons}>
            {!year.isCurrent ? (
              <MakeCurrentButton
                ayId={year.ayId}
                label={year.label}
                currentLabel={current?.label ?? null}
                warnings={warnings}
                action={setCurrentAcademicYear}
              />
            ) : null}
            <EditYearButton
              ayId={year.ayId}
              year={span}
              started={phase !== "upcoming"}
              action={updateAcademicYear}
            />
          </div>
        ) : null}
      </div>

      <div className={y.facts}>
        <Fact
          label="Students"
          value={String(facts.students)}
          href="/students"
        />
        <Fact
          label="Subjects"
          value={String(facts.classOfferings)}
          href="/academics/offerings"
        />
        <Fact
          label="Fees"
          value={
            facts.programmesWithoutFees.length === 0
              ? "All set"
              : `Missing: ${facts.programmesWithoutFees.join(", ")}`
          }
          href="/fees/setup"
          warn={live && facts.programmesWithoutFees.length > 0}
        />
        <Fact
          label="Leave rules"
          value={`${facts.staffLeaveRules} staff · ${facts.studentLeaveRules} student`}
          href={
            noStaffRules
              ? "/staff/leave-rules"
              : facts.studentLeaveRules === 0
                ? "/students/leave-rules"
                : "/staff/leave-rules"
          }
          warn={live && leaveMissing}
        />
        <Fact
          label="Holidays"
          value={String(facts.holidays)}
          href="/academics/calendar"
          warn={live && facts.holidays === 0}
        />
      </div>

      {ready ? (
        <div className={y.readyBox}>
          <h3>Get {year.label} ready</h3>
          <ul className={y.readyList}>
            {ready.map((item) => (
              <ReadyRow key={item.id} item={item} />
            ))}
          </ul>
          {perms.canCopyRules && facts.previousYear && leaveMissing ? (
            <form action={copyLeaveRulesToYear} className={y.copy}>
              <input type="hidden" name="ayId" value={year.ayId} />
              <input
                type="hidden"
                name="fromAyId"
                value={facts.previousYear.ayId}
              />
              <SkySubmit
                className={`${sky.button} ${sky.ghost} ${sky.small}`}
                pendingLabel="Copying…"
              >
                Copy leave rules from {facts.previousYear.label}
              </SkySubmit>
            </form>
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

function Fact({
  label,
  value,
  href,
  warn = false,
}: {
  label: string;
  value: string;
  href: string;
  warn?: boolean;
}) {
  return (
    <Link href={href} className={`${y.fact} ${warn ? y.warn : ""}`}>
      <span>{label}</span>
      <strong>{value}</strong>
      {warn ? <small>Fix →</small> : null}
    </Link>
  );
}

function ReadyRow({ item }: { item: ReadyItem }) {
  const done = item.status === "done";
  const Icon = done
    ? CheckCircle2
    : item.status === "warn"
      ? AlertTriangle
      : Circle;
  const color = done
    ? "var(--green)"
    : item.status === "warn"
      ? "var(--amber)"
      : "var(--faint)";
  return (
    <li className={`${y.readyItem} ${done ? y.done : ""}`}>
      <Icon size={17} color={color} aria-hidden />
      <div>
        <b>{item.title}</b>
        {done ? null : <small>{item.detail}</small>}
      </div>
      {done ? null : <Link href={item.href}>{item.linkLabel} →</Link>}
    </li>
  );
}
