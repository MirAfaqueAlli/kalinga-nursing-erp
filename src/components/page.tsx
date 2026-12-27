import { CircleAlert, CircleCheck } from "lucide-react";
import type { ReactNode } from "react";

import { BackButton } from "@/components/back-button";
import { ModuleEyebrow } from "@/components/module-eyebrow";
import s from "@/components/sky/sky.module.css";

/*
 * The header and messages shared by pages not yet rebuilt with the sky kit.
 * They use the kit's classes, so they match pages that use SkyHero / SkyBanner.
 */

export function ErrorBanner({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div role="alert" className={`sky-tokens ${s.banner} ${s.bannerError} mb-4`}>
      <CircleAlert size={18} aria-hidden="true" className="shrink-0" />
      {message}
    </div>
  );
}

export function SuccessBanner({ message }: { message?: string }) {
  if (!message) return null;
  return (
    <div role="status" className={`sky-tokens ${s.banner} ${s.bannerOk} mb-4`}>
      <CircleCheck size={18} aria-hidden="true" className="shrink-0" />
      {message}
    </div>
  );
}

export function PageHeader({
  title,
  description,
  backHref,
  action,
}: {
  title: string;
  description?: string;
  backHref?: string;
  action?: ReactNode;
}) {
  return (
    <header className={`sky-tokens ${s.ph}`}>
      <div className={s.phMain}>
        <div className={s.phLead}>
          {backHref ? <BackButton href={backHref} /> : null}
          <div className={s.phCopy}>
            <ModuleEyebrow className={s.phEyebrow} />
            <h1 className={s.phTitle}>{title}</h1>
            {description ? <p className={s.phText}>{description}</p> : null}
          </div>
        </div>
        {action ? <div className="flex flex-wrap items-center gap-2">{action}</div> : null}
      </div>
    </header>
  );
}
