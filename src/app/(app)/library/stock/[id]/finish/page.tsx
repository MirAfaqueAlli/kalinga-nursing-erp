import { ClipboardCheck } from "lucide-react";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";

import c from "@/components/library/stock.module.css";
import { FinishForm } from "@/components/library/stock-forms";
import { SkyEmpty, SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { requirePermission } from "@/lib/auth";
import { classText } from "@/lib/library-book-rules";
import { checkPath, getCheck, stockReady, toDecide } from "@/lib/stock-check";
import { canMarkLost, timesText } from "@/lib/stock-check-rules";

/** The last look: which of the books not found are really lost. */
export default async function FinishPage({ params }: { params: Promise<{ id: string }> }) {
  await requirePermission("library.catalog.manage");
  const { id } = await params;
  const check = /^\d{1,9}$/.test(id) && (await stockReady()) ? await getCheck(Number(id)) : null;
  if (!check || check.status === "stopped") notFound();
  const path = checkPath(check.checkId);
  if (check.status === "closed") redirect(path);
  const { done, missing, sign } = toDecide(check);
  const nameOf = new Map(check.classes.map((x) => [x.categoryId, classText(x)]));
  const left = check.classes.filter((x) => x.doneAt === null);
  const toLook = check.counts.look + check.unknown.length;
  return (
    <SkyPage>
      <SkyHero back={{ href: path }} badge="Stock Check" title="Finish the check" text={done.length > 0 && missing.length === 0 ? "Every book was found." : undefined} />
      {done.length === 0 ? (
        <SkyEmpty
          icon={<ClipboardCheck size={22} aria-hidden />}
          title="No class is done yet"
          text="Open a class, tick its books and press “This class is done”."
          action={
            <Link href={path} className={`${sky.button} ${sky.primary}`}>
              Open the classes
            </Link>
          }
        />
      ) : (
        <>
          {left.length > 0 || toLook > 0 ? (
            <section className={`${sky.card} ${c.pad} ${c.before}`}>
              {left.length > 0 ? (
                <p>
                  <b>Not done, so left out of the result:</b> {left.map(classText).join(", ")}
                </p>
              ) : null}
              {toLook > 0 ? (
                <p>
                  <b>
                    {toLook} still <Link href={`${path}?show=look`}>to look at</Link>.
                  </b>{" "}
                  Correct them first, or they go into the result as they are.
                </p>
              ) : null}
            </section>
          ) : null}
          <FinishForm
            key={sign}
            checkId={check.checkId}
            sign={sign}
            back={path}
            rows={missing.map((x) => ({ copyId: x.copyId, accessionNo: x.accessionNo, title: x.title, className: nameOf.get(x.categoryId) ?? "", canLose: canMarkLost(x.status), missed: x.missedBefore > 0 ? timesText(x.missedBefore + 1) : null }))}
          />
        </>
      )}
    </SkyPage>
  );
}
