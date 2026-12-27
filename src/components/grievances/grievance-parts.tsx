import { FileText, Lock, MessageSquareWarning } from "lucide-react";

import { sky, SkyEmpty, SkyHero, SkyPage } from "@/components/sky/kit";
import { hasAnyPermission } from "@/lib/auth/can";
import type { SessionUser } from "@/lib/auth";
import { GRIEVANCE_STATUS_LABELS, isGrievanceStatus, type GrievanceStatus } from "@/lib/grievance-rules";
import { ENTER_LETTER, getGrievanceCategories, listAboutChoices, listLetterWriters, type ThreadEntry } from "@/lib/grievances";
import { formatIndiaDate, todayKolkataIso } from "@/lib/leave-rules";

import { LetterButton } from "./grievance-dialogs";
import g from "./grievances.module.css";

const TONE: Record<GrievanceStatus, string> = { open: sky.pillAmber, in_progress: sky.pillSky, resolved: sky.pillGreen, rejected: sky.pillRed, closed: sky.pillGrey };
export function StatusPill({ status }: { status: string }) {
  if (!isGrievanceStatus(status)) return null;
  return <span className={`${sky.pill} ${TONE[status]}`}>{GRIEVANCE_STATUS_LABELS[status]}</span>;
}

export const PrivateMark = () => (
  <span className={g.private}>
    <Lock size={12} aria-hidden /> Private
  </span>
);

/** Photos open in a new tab; a PDF shows as a link. */
export function Files({ urls, pdfName = "Letter" }: { urls: readonly string[]; pdfName?: string }) {
  if (urls.length === 0) return null;
  return (
    <div className={g.files}>
      {urls.map((url, i) =>
        url.endsWith(".pdf") ? (
          <a key={url} href={url} target="_blank" rel="noreferrer" className={g.pdf}>
            <FileText size={18} aria-hidden /> {pdfName}
            {urls.length > 1 ? ` ${i + 1}` : ""} (PDF)
          </a>
        ) : (
          <a key={url} href={url} target="_blank" rel="noreferrer" aria-label={`Open photo ${i + 1}`}>
            {/* Behind the login, so not through the image optimiser. */}
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={url} alt={`Photo ${i + 1}`} loading="lazy" />
          </a>
        ),
      )}
    </div>
  );
}

const HAPPENED: Record<string, string> = { in_progress: "Started", resolved: "Resolved", rejected: "Rejected", closed: "Accepted and closed", open: "Opened again" };

export function Conversation({ entries }: { entries: readonly ThreadEntry[] }) {
  if (entries.length === 0) return <p className={g.none}>No reply yet.</p>;
  return (
    <ol className={g.thread}>
      {entries.map((u) => {
        const what = u.kind === "auto" ? "Closed by itself: nobody reopened it in time" : u.kind === "status" && u.statusTo ? HAPPENED[u.statusTo] : null;
        return (
          <li key={u.updateId} className={u.isInternal ? g.internal : u.byWriter ? g.writer : undefined}>
            <div className={g.by}>
              {u.author ? <b>{u.author}</b> : null}
              {u.isInternal ? (
                <span className={g.private}>
                  <Lock size={12} aria-hidden /> Private note
                </span>
              ) : null}
              <span>{formatIndiaDate(u.day)}</span>
            </div>
            {what ? <p className={g.what}>{what}</p> : null}
            {u.body ? <p className={g.text}>{u.body}</p> : null}
            <Files urls={u.files} />
          </li>
        );
      })}
    </ol>
  );
}

/** The kinds and the people for the windows. */
export async function loadChoices(exceptUserId: number | null) {
  const [kinds, abouts] = await Promise.all([getGrievanceCategories(), listAboutChoices(exceptUserId)]);
  return { kinds: kinds.map(({ valueId, label, restricted }) => ({ valueId, label, restricted })), abouts };
}

/** "Add a paper letter", for whoever may. */
export async function PaperLetter({ user, main }: { user: SessionUser; main?: boolean }) {
  if (!hasAnyPermission(user, ENTER_LETTER)) return null;
  const [choices, writers] = await Promise.all([loadChoices(null), listLetterWriters()]);
  return <LetterButton {...choices} writers={writers} today={todayKolkataIso()} main={main} />;
}

export const NotReady = () => (
  <SkyPage>
    <SkyHero badge="Grievances" title="Grievances" />
    <section className={sky.card}>
      <SkyEmpty icon={<MessageSquareWarning size={26} />} title="One database change is waiting" text="Grievances open after 82_grievance_cases.sql has been run." />
    </section>
  </SkyPage>
);
