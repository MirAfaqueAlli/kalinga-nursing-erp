"use client";

import { Download } from "lucide-react";

import { SkyHero, SkyPage, sky } from "@/components/sky/kit";
import { PrintButton } from "@/components/students/print-button";

/** The docbook's screen header (hidden when printing): back, PDF download and Print. */
export function DocbookPrintControls({
  studentId,
  studentName,
  rollNo,
  backHref,
}: {
  studentId: number;
  studentName: string;
  rollNo: string;
  backHref: string;
}) {
  return (
    <div className="print:hidden">
      <SkyPage>
        <SkyHero
          back={{ href: backHref }}
          badge="Docbook"
          badgeText={rollNo}
          title={studentName}
          actions={
            <>
              <a
                href={`/students/${studentId}/docbook/pdf`}
                target="_blank"
                rel="noreferrer"
                className={`${sky.button} ${sky.ghost}`}
              >
                <Download size={15} aria-hidden /> Summary PDF
              </a>
              <PrintButton doc="docbook" primary />
            </>
          }
        />
      </SkyPage>
    </div>
  );
}
