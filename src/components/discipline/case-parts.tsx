import { Gavel } from "lucide-react";
import type { ReactNode } from "react";

import { ReportPaper } from "@/components/fees/report-paper";
import r from "@/components/fees/receipt.module.css";
import g from "@/components/grievances/grievances.module.css";
import { sky, SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import type { SessionUser } from "@/lib/auth";
import { hasAnyPermission } from "@/lib/auth/can";
import { decisionFacts, DISCIPLINE_REPORT, getDisciplineLists, listStudentNames, type CaseListRow } from "@/lib/discipline";
import { CASE_STATUS_LABELS, isCaseStatus, isPunished, type CaseStatus } from "@/lib/discipline-rules";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";
import type { LetterheadSource } from "@/lib/letterhead-rules";

import { ReportButton } from "./case-dialogs";

const TONE: Record<CaseStatus, string> = {
  reported: sky.pillAmber,
  asked: sky.pillSky,
  answered: sky.pillAmber,
  decided: sky.pillRed,
  closed: sky.pillGrey,
  dismissed: sky.pillGreen,
  cancelled: sky.pillGrey,
  taken_back: sky.pillGrey,
};
/** `student`: in the words of the student's own page. */
export function CaseStatusPill({ status, student }: { status: string; student?: boolean }) {
  if (!isCaseStatus(status)) return null;
  const own: Partial<Record<CaseStatus, string>> = { asked: "Please explain", answered: "You explained", decided: "Please read" };
  return <span className={`${sky.pill} ${TONE[status]}`}>{(student && own[status]) || CASE_STATUS_LABELS[status]}</span>;
}

/** "Fine, ₹500" and the like, one under the other. */
export function PunishmentCell({ x }: { x: CaseListRow }) {
  if (!x.punishment) return <span className={g.muted}>–</span>;
  return (
    <div className={isPunished(x.status) ? undefined : g.muted}>
      {x.punishment}
      {decisionFacts(x).map((f) => (
        <span key={f.label} className={g.sub}>
          {f.label === "Fine" ? f.value : `${f.label}: ${f.value}`}
        </span>
      ))}
    </div>
  );
}

export function Facts({ items }: { items: Array<{ label: string; value: ReactNode; sub?: ReactNode } | null> }) {
  return (
    <dl className={g.facts}>
      {items.map((x) =>
        x ? (
          <div key={x.label}>
            <dt>{x.label}</dt>
            <dd>
              {x.value}
              {x.sub ? <span className={g.sub}>{x.sub}</span> : null}
            </dd>
          </div>
        ) : null,
      )}
    </dl>
  );
}

/** "Report a student", for whoever may. */
export async function ReportStudent({ user, main = true }: { user: SessionUser; main?: boolean }) {
  if (!hasAnyPermission(user, DISCIPLINE_REPORT)) return null;
  const [{ kinds }, students] = await Promise.all([getDisciplineLists(), listStudentNames()]);
  return <ReportButton kinds={kinds} students={students} today={todayKolkataIso()} className={`${sky.button} ${main ? sky.primary : sky.ghost}`} />;
}

type LetterCase = Pick<
  CaseListRow,
  "caseNo" | "status" | "studentName" | "admissionNo" | "batchName" | "title" | "happenedOn" | "askedOn" | "answerBy" | "punishment" | "decidedOn" | "fine" | "suspensionFrom" | "suspensionTo" | "banFrom" | "banTo" | "removalOn"
> & { askedText: string | null; decisionText: string | null };

/** Which letter a case has now: the one that asks, or the decision. */
export const letterOf = (status: string) => (isPunished(status) ? "decision" : status === "asked" ? "ask" : null);

/** On paper with the letterhead, to sign by the student, the parent and the Principal. */
export function CaseLetter({ x, institution }: { x: LetterCase; institution: LetterheadSource | null }) {
  const kind = letterOf(x.status);
  if (!kind) return null;
  const date = kind === "ask" ? x.askedOn : x.decidedOn;
  const facts = [
    ...(date ? [{ label: "Date", value: formatIndiaDate(date) }] : []),
    { label: "Student", value: `${x.studentName} (${x.admissionNo})` },
    { label: "Batch", value: x.batchName },
    { label: "About", value: x.title },
    ...(x.happenedOn ? [{ label: "Happened on", value: formatIndiaDate(x.happenedOn) }] : []),
    ...(kind === "ask" ? [{ label: "Explain until", value: x.answerBy ? formatIndiaDate(x.answerBy) : "–" }] : [{ label: "Decision", value: x.punishment ?? "–" }, ...decisionFacts(x)]),
  ];
  return (
    <ReportPaper
      title={kind === "ask" ? "Please explain in writing" : "Decision in a discipline case"}
      period={x.caseNo}
      only={null}
      today={null}
      institution={institution}
      signs={["Signature of the student", "Signature of the parent", "Signature of the Principal"]}
    >
      <dl className={`${r.facts} ${g.paperFacts}`}>
        {facts.map((f) => (
          <div key={f.label}>
            <dt>{f.label}</dt>
            <dd>{f.value}</dd>
          </div>
        ))}
      </dl>
      <p className={g.paperText}>{kind === "ask" ? x.askedText : x.decisionText}</p>
    </ReportPaper>
  );
}

export const NotReady = () => (
  <SkyPage>
    <SkyHero badge="Discipline" title="Discipline" />
    <section className={sky.card}>
      <SkyEmpty icon={<Gavel size={26} />} title="One database change is waiting" text="Discipline opens after 83_discipline_cases.sql has been run." />
    </section>
  </SkyPage>
);
