"use client";

import { Download, Printer } from "lucide-react";

import { SkyHero, SkyPage, sky } from "@/components/sky/kit";

/** The docbook's screen header (hidden when printing): back, PDF download and Print. */
export function DocbookPrintControls({
  studentId,
  studentName,
  admissionNo,
  backHref,
}: {
  studentId: number;
  studentName: string;
  admissionNo: string;
  backHref: string;
}) {
  return (
    <div className="print:hidden">
      <SkyPage>
        <SkyHero
          back={{ href: backHref }}
          badge="Docbook"
          badgeText={admissionNo}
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
              <button
                type="button"
                onClick={() => window.print()}
                className={`${sky.button} ${sky.primary}`}
              >
                <Printer size={15} aria-hidden /> Print (A4)
              </button>
            </>
          }
        />
      </SkyPage>
    </div>
  );
}
