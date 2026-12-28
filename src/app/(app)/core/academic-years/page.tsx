import { CalendarRange, Check, ChevronDown } from "lucide-react";
import Link from "next/link";

import {
  AddYearButton,
  EditYearButton,
  HowItWorksButton,
  MakeCurrentButton,
} from "@/components/academic-years/year-dialogs";
import y from "@/components/academic-years/years.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import r from "@/components/sky/rows.module.css";
import { SkySubmit } from "@/components/sky/submit";
import {
  formatDdMmYyyy,
  listYears,
  loadYearFacts,
  sortYears,
  suggestNextYear,
  type YearFacts,
  yearPhase,
  type YearPhase,
  type YearSpan,
} from "@/lib/academic-years";
import { requirePermission } from "@/lib/auth";
import { hasAnyPermission, hasPermission } from "@/lib/auth/can";
import { todayKolkataIso } from "@/lib/leave-rules";
import { loadStepFacts } from "@/lib/year-steps";
import {
  canCopyLeave,
  canSkip,
  firstLines,
  type StepFacts,
  type StepId,
  stepsDone,
  switchWarnings,
  type YearStep,
  yearSteps,
} from "@/lib/year-steps-rules";

import {
  copyLeaveRulesToYear,
  createAcademicYear,
  setCurrentAcademicYear,
  setYearStep,
  updateAcademicYear,
} from "../actions";

export const dynamic = "force-dynamic";

const PHASE_PILL: Record<YearPhase, { label: string; className: string }> = {
  current: { label: "Current", className: sky.pillSky },
  upcoming: { label: "Upcoming", className: sky.pillAmber },
  past: { label: "Past", className: sky.pillGrey },
};

/** Who can open the page a step is done on. */
const OPENS: Record<Exclude<StepId, "current">, string[]> = {
  fees: ["fees.structure.view"],
  leave: ["staff.leave_rule.view", "student.leave_rule.view"],
  holidays: ["academics.calendar.view"],
  batch: ["student.batch.view"],
  promotions: ["student.promote"],
  teachers: ["academics.offering.view"],
  timetable: ["academics.timetable.view"],
};

export default async function AcademicYearsPage({ searchParams }: { searchParams: Promise<{ error?: string; notice?: string }> }) {
  const session = await requirePermission("core.academic-year.view");
  const { error, notice } = await searchParams;
  const canEdit = hasPermission(session, "core.academic-year.edit");
  const canCopy = hasAnyPermission(session, ["staff.leave_rule.add", "student.leave_rule.add"]);

  const years = sortYears(await listYears());
  const facts = await loadYearFacts(years);
  const current = years.find((yr) => yr.isCurrent) ?? null;
  const today = todayKolkataIso();

  const cards = await Promise.all(
    years.map(async (year) => {
      const phase = yearPhase(year, current);
      const over = !!year.endDate && year.endDate < today;
      // A year that is over is history: nothing is set up for it any more.
      const stepFacts = phase === "past" || over ? null : await loadStepFacts(year, years, facts, today);
      return { year, phase, stepFacts };
    }),
  );

  const card = ({ year, phase, stepFacts }: (typeof cards)[number]) => {
    const steps = stepFacts ? yearSteps(year, stepFacts) : [];
    const makeCurrent = (className: string) =>
      canEdit && !year.isCurrent ? (
        <MakeCurrentButton
          ayId={year.ayId}
          label={year.label}
          currentLabel={current?.label ?? null}
          warnings={switchWarnings({ target: year, current, today, steps })}
          className={className}
          action={setCurrentAcademicYear}
        />
      ) : null;
    return (
      <section
        key={year.ayId}
        id={`ay-${year.ayId}`}
        className={`${sky.card} ${phase === "current" ? y.current : ""}`}
      >
        <div className={y.head}>
          <div>
            <h2 className={y.title}>
              {year.label}
              <span className={`${sky.pill} ${PHASE_PILL[phase].className}`}>{PHASE_PILL[phase].label}</span>
            </h2>
            <span className={y.dates}>
              {formatDdMmYyyy(year.startDate)} to {formatDdMmYyyy(year.endDate)}
            </span>
          </div>
          {canEdit ? (
            <div className={y.buttons}>
              {stepFacts ? null : makeCurrent(`${sky.button} ${sky.ghost} ${sky.small}`)}
              <EditYearButton
                ayId={year.ayId}
                year={{ startDate: year.startDate ?? "", endDate: year.endDate ?? "", label: year.label }}
                started={phase !== "upcoming"}
                action={updateAcademicYear}
              />
            </div>
          ) : null}
        </div>
        <Facts ayId={year.ayId} facts={facts.get(year.ayId)!} />
        {stepFacts ? (
          <Steps
            year={year}
            steps={steps}
            facts={stepFacts}
            canEdit={canEdit}
            canCopy={canCopy}
            opens={(id) => id !== "current" && hasAnyPermission(session, OPENS[id])}
            makeCurrent={makeCurrent}
          />
        ) : null}
      </section>
    );
  };

  const past = cards.filter((c) => c.phase === "past");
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
            {hasPermission(session, "core.academic-year.add") ? <AddYearButton next={suggestNextYear(years)} action={createAcademicYear} /> : null}
          </>
        }
      />

      <div className="mb-4 empty:hidden">
        <SkyBanner tone="error" message={error} />
        <SkyBanner tone="ok" message={notice} />
      </div>

      {years.length === 0 ? (
        <SkyEmpty icon={<CalendarRange size={22} />} title="No academic years yet." />
      ) : (
        <>
          <div className={`${y.cards} ${sky.rise}`}>{cards.filter((c) => c.phase !== "past").map(card)}</div>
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

function Facts({ ayId, facts }: { ayId: number; facts: YearFacts }) {
  const list: Array<[label: string, value: string, href: string]> = [
    ["Students", String(facts.students), "/students"],
    ["Subjects", String(facts.classOfferings), `/academics/offerings?ayId=${ayId}`],
    ["Fees", facts.fees === 0 ? "Not set" : `${facts.fees} set`, `/fees/setup?year=${ayId}`],
    ["Leave rules", `${facts.staffLeaveRules} staff · ${facts.studentLeaveRules} student`, `/staff/leave-rules?ayId=${ayId}`],
    ["Holidays", String(facts.holidays), `/academics/calendar?view=year&ayId=${ayId}`],
  ];
  return (
    <div className={y.facts}>
      {list.map(([label, value, href]) => (
        <Link key={label} href={href} className={y.fact}>
          <span>{label}</span>
          <strong>{value}</strong>
        </Link>
      ))}
    </div>
  );
}

/** The numbered steps. Once all are done they close into one line. */
function Steps({
  year,
  steps,
  facts,
  canEdit,
  canCopy,
  opens,
  makeCurrent,
}: {
  year: YearSpan;
  steps: YearStep[];
  facts: StepFacts;
  canEdit: boolean;
  canCopy: boolean;
  opens: (id: StepId) => boolean;
  makeCurrent: (className: string) => React.ReactNode;
}) {
  const done = stepsDone(steps);
  const ready = done === steps.length;
  const next = steps.find((x) => x.status === "todo")?.id;
  const button = (id: StepId) => `${sky.button} ${sky.small} ${id === next ? sky.primary : sky.ghost}`;

  const work = (x: YearStep) => {
    if (x.id === "current") return makeCurrent(button(x.id));
    const link = opens(x.id) ? (
      <Link href={x.href} className={button(x.id)}>
        {x.linkLabel}
      </Link>
    ) : null;
    if (x.id !== "leave" || !canCopy || !canCopyLeave(facts)) return link;
    return (
      <form action={copyLeaveRulesToYear}>
        <input type="hidden" name="ayId" value={year.ayId} />
        <input type="hidden" name="fromAyId" value={facts.previous!.ayId} />
        <SkySubmit className={button(x.id)} pendingLabel="Copying…">
          Copy from {facts.previous!.label}
        </SkySubmit>
      </form>
    );
  };
  const aside = (x: YearStep) =>
    canEdit && canSkip(x.id) && x.status !== "done" ? (
      <form action={setYearStep}>
        <input type="hidden" name="ayId" value={year.ayId} />
        <input type="hidden" name="step" value={x.id} />
        <input type="hidden" name="notNeeded" value={x.status === "todo" ? "1" : "0"} />
        <SkySubmit className={y.aside} pendingLabel="Saving…">
          {x.status === "todo" ? "Not needed" : "Needed after all"}
        </SkySubmit>
      </form>
    ) : null;

  return (
    <details className={y.stepsBox} open={!ready}>
      <summary>
        {ready ? (
          <span className={y.allDone}>
            <Check size={17} aria-hidden /> {year.label} is ready
          </span>
        ) : (
          <b>Get {year.label} ready</b>
        )}
        <span className={y.progress}>
          {done} of {steps.length} done
          <progress max={steps.length} value={done} aria-hidden />
        </span>
        <ChevronDown size={17} aria-hidden className={y.chevron} />
      </summary>
      <ol className={y.stepList}>
        {steps.map((x, i) => (
          <li key={x.id} className={x.status === "todo" ? undefined : y.stepDone}>
            <span className={`${y.no} ${x.status === "done" ? y.noDone : ""}`}>
              {x.status === "done" ? <Check size={15} aria-label="Done" /> : i + 1}
            </span>
            <div className={y.stepText}>
              <b>{x.title}</b>
              {x.status === "not_needed" ? <small>Not needed</small> : firstLines(x.missing, 5).map((m) => <small key={m}>{m}</small>)}
            </div>
            <div className={y.stepWork}>
              {aside(x)}
              {x.status === "todo" ? work(x) : null}
            </div>
          </li>
        ))}
      </ol>
    </details>
  );
}
