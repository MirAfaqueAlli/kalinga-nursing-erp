import { CircleCheck, MessageSquareText } from "lucide-react";
import Link from "next/link";
import { notFound } from "next/navigation";

import { AnswerForm } from "@/components/feedback/answer-form";
import f from "@/components/feedback/feedback.module.css";
import { QuestionFields } from "@/components/feedback/question-fields";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requireAuth } from "@/lib/auth";
import { getMyFeedbackForm, getQuestions } from "@/lib/feedback";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** A student answers a form, one teacher or subject after the other. */
export default async function AnswerFeedbackPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string; notice?: string }> }) {
  const [user, { id }, sp] = await Promise.all([requireAuth(), params, searchParams]);
  const form = /^\d{1,9}$/.test(id) ? await getMyFeedbackForm(user.userId, Number(id)) : null;
  if (!form) notFound();
  const open = form.phase === "open";
  const left = form.targets.filter((t) => !t.done);
  const current = open ? left.find((t) => t.key === sp.t) ?? left[0] ?? null : null;
  const questions = current ? await getQuestions(form.formId) : [];
  const whole = form.formType === "general";
  return (
    <SkyPage>
      <SkyHero
        badge="Feedback"
        title={form.title}
        text={`${form.isAnonymous ? "Your name is not kept with your answers." : "The college sees your name with your answers."}${open ? ` Open until ${formatIndiaDate(form.closesOn!)}.` : ""}`}
        back={{ href: "/feedback/my" }}
      />
      <SkyBanner tone="ok" message={sp.notice} />
      {whole || !open ? null : (
        <nav className={`${sky.chips} ${f.gap}`} aria-label="Who or what to answer about">
          {form.targets.map((t) =>
            t.done ? (
              <span key={t.key} className={`${sky.pill} ${sky.pillGreen}`}>
                ✓ {t.label}
              </span>
            ) : (
              <Link key={t.key} href={`/feedback/my/${form.formId}?t=${t.key}`} scroll={false} className={`${sky.chip} ${t.key === current?.key ? sky.chipActive : ""}`} aria-current={t.key === current?.key ? "true" : undefined}>
                {t.label}
              </Link>
            ),
          )}
        </nav>
      )}
      <section className={`${sky.card} ${sky.rise}`}>
        {!open ? (
          <SkyEmpty icon={<MessageSquareText size={26} />} title={form.phase === "scheduled" ? `This form opens on ${formatIndiaDate(form.opensOn!)}` : "This form is closed"} />
        ) : !current ? (
          <SkyEmpty icon={<CircleCheck size={26} />} title="All done, thank you" />
        ) : (
          <div className={f.pad}>
            {whole ? null : (
              <>
                <h2>{current.label}</h2>
                <p className={f.muted}>{current.detail}</p>
              </>
            )}
            {form.instructions ? <p className={f.note}>{form.instructions}</p> : null}
            <AnswerForm key={current.key} formId={form.formId} target={current.key}>
              <QuestionFields questions={questions} />
            </AnswerForm>
          </div>
        )}
      </section>
    </SkyPage>
  );
}
