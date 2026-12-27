import { getSessionUser } from "@/lib/auth";
import { buildCertificatePdf } from "@/lib/certificate-pdf";
import { getCertificateDocument, notePrinted } from "@/lib/certificates";
import { loadLetterhead, loadLetterheadLogo } from "@/lib/letterhead";

const STAMPS: Record<string, string> = { pending: "DRAFT", cancelled: "CANCELLED", rejected: "REJECTED" };

/** The printed certificate. Staff can preview one that isn't issued, marked DRAFT; a student only gets issued ones. */
export async function GET(_request: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getSessionUser();
  if (!user) return new Response("Unauthorized", { status: 401 });
  const canViewAll = user.permissions.includes("student.certificate.view");
  if (!canViewAll && !user.permissions.includes("student.self.view")) {
    return new Response("Forbidden", { status: 403 });
  }

  const requestId = Number((await params).id);
  const doc = Number.isInteger(requestId) && requestId > 0 ? await getCertificateDocument(requestId) : null;
  if (!doc) return new Response("Not found", { status: 404 });
  if (!canViewAll && (doc.studentUserId !== user.userId || doc.status !== "issued")) {
    return new Response("Not found", { status: 404 });
  }

  // The office prints them; the Principal looking at one is not a print.
  if (doc.status === "issued" && user.permissions.includes("student.certificate.add") && !user.permissions.includes("student.certificate.approve")) {
    await notePrinted(requestId, user.userId);
  }

  const { letterhead, principalName } = await loadLetterhead();
  const pdf = buildCertificatePdf({
    letterhead,
    logo: await loadLetterheadLogo(letterhead.logoUrl),
    principalName,
    title: doc.title,
    body: doc.body,
    studentName: doc.studentName,
    serialNo: doc.serialNo,
    date: doc.date,
    stamp: doc.status === "issued" ? null : (STAMPS[doc.status] ?? "DRAFT"),
  });
  const file = (doc.serialNo ?? `certificate-${requestId}-draft`).replace(/[^A-Za-z0-9._-]+/g, "-");
  return new Response(new Uint8Array(pdf), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `inline; filename="${file}.pdf"`,
      "Cache-Control": "private, no-store",
    },
  });
}
