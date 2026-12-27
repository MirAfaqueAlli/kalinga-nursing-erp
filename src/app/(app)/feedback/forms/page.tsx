import { MessageSquareText } from "lucide-react";
import Link from "next/link";

import { Answered, loadFormChoices, PhasePill, plural, whenText, whoText } from "@/components/feedback/feedback-parts";
import f from "@/components/feedback/feedback.module.css";
import { NewFormButton } from "@/components/feedback/form-dialogs";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { LeaveFilter } from "@/components/students/leave-filter";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import { formHref, FORMS_PATH, FORMS_VIEW, getFormOptions, listForms } from "@/lib/feedback";
import { FEEDBACK_TYPE_LABELS, FEEDBACK_TYPES, FORM_PHASE_LABELS, isFeedbackType, PHASE_FILTERS, phaseFilterOf } from "@/lib/feedback-rules";

export const dynamic = "force-dynamic";

const one = (v: string | string[] | undefined) => (typeof v === "string" ? v.trim() : "");

/** Every feedback form of a year. */
export default async function FeedbackFormsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const [user, sp, { ays }] = await Promise.all([requireAnyPermission(FORMS_VIEW), searchParams, getFormOptions()]);
  const manages = hasPermission(user, "feedback.form.manage");
  const seesForms = manages || hasPermission(user, "feedback.form.view");
  const current = ays[0]?.ayId ?? null;
  const ayId = ays.find((y) => y.ayId === Number(one(sp.year)))?.ayId ?? current;
  const about = isFeedbackType(sp.about) ? sp.about : "";
  const status = PHASE_FILTERS.find((p) => p === sp.status) ?? "";
  const q = one(sp.q).slice(0, 100);
  const [choices, all] = await Promise.all([manages ? loadFormChoices() : null, listForms(ayId)]);
  const rows = all.filter((x) => (!about || x.formType === about) && (!status || phaseFilterOf(x.phase) === status) && x.title.toLowerCase().includes(q.toLowerCase()));
  const filtered = Boolean(about || status || q || ayId !== current);

  return (
    <SkyPage>
      <SkyHero badge="Feedback" title="Forms" back={{ href: "/feedback" }} actions={choices ? <NewFormButton choices={choices} /> : null} />
      <SkyBanner tone="ok" message={one(sp.notice) || undefined} />
      <LeaveFilter
        key={`${ayId}:${about}:${status}:${q}`}
        action={FORMS_PATH}
        hidden={{}}
        q={q}
        searchPlaceholder="Name of the form"
        searchLabel="Search forms"
        selects={[
          { name: "about", label: "About", value: about, options: [{ value: "", label: "All kinds" }, ...FEEDBACK_TYPES.map((t) => ({ value: t, label: FEEDBACK_TYPE_LABELS[t] }))] },
          { name: "status", label: "Status", value: status, options: [{ value: "", label: "Any status" }, ...PHASE_FILTERS.map((p) => ({ value: p, label: FORM_PHASE_LABELS[p] }))] },
          { name: "year", label: "Academic year", value: String(ayId ?? ""), options: ays.map((y) => ({ value: String(y.ayId), label: y.label })) },
        ]}
        clearHref={filtered ? FORMS_PATH : null}
      />
      <section className={`${sky.card} ${sky.rise}`}>
        {rows.length === 0 ? (
          <SkyEmpty icon={<MessageSquareText size={26} />} title={filtered ? "No form fits" : "No forms this year"} text={filtered ? "Try another filter." : "Start with ready questions about teachers, subjects or the college."} />
        ) : (
          <div className={sky.tableWrap}>
            <table className={sky.table}>
              <thead>
                <tr>
                  <th scope="col">Form</th>
                  <th scope="col">Who answers</th>
                  <th scope="col">Dates</th>
                  <th scope="col">Answered</th>
                  <th scope="col">Status</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((x) => (
                  <tr key={x.formId}>
                    <td>
                      <Link href={formHref(x.formId, seesForms ? undefined : "results")} className={sky.link}>
                        <b>{x.title}</b>
                      </Link>
                      <span className={f.sub}>
                        {FEEDBACK_TYPE_LABELS[x.formType]}, {plural(x.questions, "question")}
                      </span>
                    </td>
                    <td data-label="Who answers">{whoText(x)}</td>
                    <td data-label="Dates">{whenText(x)}</td>
                    <td data-label="Answered">
                      {x.phase === "draft" || x.phase === "scheduled" ? (
                        "–"
                      ) : (
                        <div>
                          <Answered counts={x.counts} />
                          <span className={f.sub}>
                            {x.counts.finished} of {plural(x.counts.students, "student")} finished
                          </span>
                        </div>
                      )}
                    </td>
                    <td data-label="Status">
                      <PhasePill phase={x.phase} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </SkyPage>
  );
}
