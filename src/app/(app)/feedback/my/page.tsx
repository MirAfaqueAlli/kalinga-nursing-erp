import { MessageSquareText } from "lucide-react";
import Link from "next/link";

import f from "@/components/feedback/feedback.module.css";
import { SkyBanner, SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import st from "@/components/students/students.module.css";
import { requireAuth } from "@/lib/auth";
import { listMyFeedbackForms, type MyFormRow } from "@/lib/feedback";
import { FEEDBACK_TYPE_LABELS } from "@/lib/feedback-rules";
import { formatIndiaDate } from "@/lib/leave-rules";

export const dynamic = "force-dynamic";

/** A student's own forms: what is still to answer, and what came before. */
export default async function MyFeedbackPage({ searchParams }: { searchParams: Promise<{ notice?: string }> }) {
  const [user, sp] = await Promise.all([requireAuth(), searchParams]);
  const forms = await listMyFeedbackForms(user.userId);
  const todo = forms.filter((x) => x.phase === "open" && x.done < x.total);
  const other = forms.filter((x) => !todo.includes(x));
  const row = (x: MyFormRow) => (
    <li key={x.formId}>
      <Link href={`/feedback/my/${x.formId}`}>
        <span>
          {x.title}
          <small>
            {FEEDBACK_TYPE_LABELS[x.formType]}, {x.done} of {x.total} done
          </small>
        </span>
        <small>{x.phase === "scheduled" ? `Opens on ${formatIndiaDate(x.opensOn!)}` : x.phase === "open" ? (x.done === x.total ? "Done" : `Until ${formatIndiaDate(x.closesOn!)}`) : "Closed"}</small>
      </Link>
    </li>
  );
  return (
    <SkyPage>
      <SkyHero badge="Feedback" title="My Feedback" />
      <SkyBanner tone="ok" message={sp.notice} />
      {forms.length === 0 ? (
        <section className={`${sky.card} ${sky.rise}`}>
          <SkyEmpty icon={<MessageSquareText size={26} />} title="No forms for you" text="You get a message in your bell when one opens." />
        </section>
      ) : (
        <div className={f.stack}>
          <section className={`${sky.card} ${sky.rise}`}>
            <div className={st.head}>
              <h2>To answer</h2>
            </div>
            {todo.length > 0 ? <ul className={f.rows}>{todo.map(row)}</ul> : <p className={f.none}>Nothing to answer now.</p>}
          </section>
          {other.length > 0 ? (
            <section className={`${sky.card} ${sky.rise}`}>
              <div className={st.head}>
                <h2>Others</h2>
              </div>
              <ul className={f.rows}>{other.map(row)}</ul>
            </section>
          ) : null}
        </div>
      )}
    </SkyPage>
  );
}
