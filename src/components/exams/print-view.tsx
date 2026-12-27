import type { ReactNode } from "react";

import { SkyHero, SkyPage } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";

import d from "./documents.module.css";

/** The page around an exam paper: a bar on the screen, only the paper on A4. */
export function PrintView({ back, title, text, wide, actions, children }: { back: string; title: string; text: string; wide?: boolean; actions?: ReactNode; children: ReactNode }) {
  return (
    <div>
      <style>{`@media print { @page { size: A4 ${wide ? "landscape" : "portrait"}; margin: 12mm; } }`}</style>
      <div className={d.screen}>
        <SkyPage>
          <SkyHero
            back={{ href: back }}
            badge="Exams"
            title={title}
            text={text}
            actions={
              <>
                {actions}
                <PrintButton />
              </>
            }
          />
        </SkyPage>
      </div>
      <div className={d.stack}>{children}</div>
    </div>
  );
}
