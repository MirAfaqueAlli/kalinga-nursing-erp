import { eq } from "drizzle-orm";
import { notFound, redirect } from "next/navigation";

import { DocbookPrintView, DocbookSheet } from "@/components/docbook/form";
import { DocbookPrintControls } from "@/components/docbook/print-controls";
import {
  DocbookLetterhead,
  ensureCoreDocbookSectionsRegistered,
} from "@/components/docbook/sections";
import { db } from "@/db";
import { student } from "@/db/schema";
import { requireAnyPermission } from "@/lib/auth";
import { hasPermission } from "@/lib/auth/can";
import {
  getDocbookSectionRenderers,
  loadDocbookRenderContext,
} from "@/lib/docbook";
import { loadDocbookForms, usesGnmForm } from "@/lib/docbook-form";
import { loadLetterhead } from "@/lib/letterhead";
import { getStudentLevel, STUDENT_PAGES } from "@/lib/student-access";

export default async function StudentDocbookPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const session = await requireAnyPermission([
    "student.docbook.view",
    ...STUDENT_PAGES,
    "student.self.view",
  ]);
  const { id } = await params;
  const studentId = Number(id);
  if (!Number.isFinite(studentId)) notFound();

  const canViewAny =
    hasPermission(session, "student.docbook.view") || (await getStudentLevel(session, studentId)) === "full";

  if (!canViewAny) {
    const ownRows = await db
      .select({ studentId: student.studentId })
      .from(student)
      .where(eq(student.userId, session.userId))
      .limit(1);
    if (ownRows.length === 0 || ownRows[0].studentId !== studentId) {
      redirect("/403");
    }
  }

  const backHref = canViewAny
    ? `/students/directory/${studentId}`
    : "/students/my-profile";

  // GNM is printed on the college's own form. B.Sc keeps this layout until its form is known.
  if (await usesGnmForm(studentId)) {
    const [[form], { letterhead }] = await Promise.all([loadDocbookForms([studentId]), loadLetterhead()]);
    if (!form) notFound();
    return (
      <DocbookPrintView back={backHref} title={form.name}>
        <DocbookSheet d={form} college={letterhead} />
      </DocbookPrintView>
    );
  }

  ensureCoreDocbookSectionsRegistered();
  const [ctx, renderers] = await Promise.all([
    loadDocbookRenderContext(studentId),
    Promise.resolve(getDocbookSectionRenderers()),
  ]);

  if (!ctx) notFound();

  const renderedSections = await Promise.all(
    renderers.map(async (sec) => ({
      ...sec,
      content: await sec.render(ctx),
    })),
  );

  return (
    <div className="mx-auto print:max-w-none" style={{ maxWidth: "var(--paper-w, 56rem)" }}>
      {/* A4 portrait print rule without disturbing landscape /curriculum/print */}
      <style>{`
        @page docbook-portrait {
          size: A4 portrait;
          margin: 12mm;
        }
        .docbook-sheet {
          page: docbook-portrait;
        }
      `}</style>

      <DocbookPrintControls
        studentId={studentId}
        studentName={ctx.student.name}
        rollNo={ctx.student.currentEnrollment?.rollNo ?? ctx.student.admissionNo}
        backHref={backHref}
      />

      <div className="docbook-sheet rounded-xl border border-slate-200 bg-white p-8 shadow-sm print:rounded-none print:border-0 print:p-0 print:shadow-none">
        <DocbookLetterhead ctx={ctx} />

        <div className="space-y-6">
          {renderedSections.map((sec) => (
            <section key={sec.key}>
              <h2 className="mb-2.5 border-l-4 border-slate-800 pl-2.5 text-sm font-bold uppercase tracking-wide text-slate-900 break-after-avoid">
                {sec.title}
              </h2>

              {sec.content}
            </section>
          ))}
        </div>

        <footer className="mt-10 border-t border-slate-300 pt-8 text-xs text-slate-700 break-inside-avoid">
          <div className="grid grid-cols-3 gap-6 text-center">
            <div>
              <div className="h-10 border-b border-slate-400" />
              <div className="mt-1 font-semibold">Signature of Student</div>
            </div>
            <div>
              <div className="h-10 border-b border-slate-400" />
              <div className="mt-1 font-semibold">Class / Batch Coordinator</div>
            </div>
            <div>
              <div className="h-10 border-b border-slate-400" />
              <div className="mt-1 font-semibold">Principal / Head of Institution</div>
            </div>
          </div>
          <div className="mt-4 flex items-center justify-between text-[10px] text-slate-500">
            <span>Generated from ERP records on {ctx.printedOnIndia}</span>
            <span>Docbook ID: STD-{ctx.student.studentId}</span>
          </div>
        </footer>
      </div>
    </div>
  );
}
