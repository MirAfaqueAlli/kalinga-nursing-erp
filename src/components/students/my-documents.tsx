import { Camera, FileText, Upload, Users } from "lucide-react";

import { uploadMyDocument, uploadMyPhoto } from "@/app/(app)/students/actions";
import { SkyDialogButton } from "@/components/sky/dialog-button";
import { sky } from "@/components/sky/kit";
import { Actions, Choose, Rows, Text, type RowItem } from "@/components/sky/record";
import r from "@/components/sky/rows.module.css";
import type { ProfileCheckItem, ProfileItemState } from "@/lib/profile-check-rules";

const FILES = ".pdf,image/png,image/jpeg,image/webp";
const PILL: Record<ProfileItemState, string> = { done: sky.pillGreen, waiting: sky.pillSky, todo: sky.pillAmber };
const STATE: Record<ProfileItemState, string> = { done: "Checked", waiting: "Being checked", todo: "To upload" };
const ICON = { photo: Camera, guardian: Users, document: FileText };

export type MyDocument = { docId: number; code: string | null; title: string; fileUrl: string | null; verified: boolean };

/** What the college needs from the student, with the state of each, and anything else they uploaded. */
export function MyDocuments({
  items,
  documents,
  types,
  returnTo,
}: {
  items: ProfileCheckItem[];
  documents: MyDocument[];
  /** Kinds of document open for upload. */
  types: Array<{ valueId: number; code: string; label: string }>;
  returnTo: string;
}) {
  const back = <input type="hidden" name="returnTo" value={returnTo} />;
  const file = (name: string, accept: string) => (
    <label className={r.field} style={{ display: "block" }}>
      <span className={sky.label}>File</span>
      <input name={name} type="file" required accept={accept} className={sky.input} />
    </label>
  );
  const view = (url: string) => (
    <a key={url} href={url} target="_blank" rel="noreferrer" className={`${sky.button} ${sky.ghost} ${sky.small}`}>
      View
    </a>
  );
  const upload = (item: ProfileCheckItem) => {
    if (item.kind === "guardian") return null;
    const open = types.filter((t) => item.codes?.includes(t.code));
    if (item.kind === "document" && open.length === 0) return null;
    return (
      <SkyDialogButton label="Upload" icon={<Upload size={14} aria-hidden />} className={`${sky.button} ${sky.primary} ${sky.small}`} title={item.label}>
        {item.kind === "photo" ? (
          <form action={uploadMyPhoto} className={r.dialogForm}>
            {back}
            {file("photoFile", "image/png,image/jpeg,image/webp")}
            <Actions label="Upload" pending="Uploading…" />
          </form>
        ) : (
          <form action={uploadMyDocument} className={r.dialogForm}>
            {back}
            {open.length > 1 ? (
              <Choose label="Which one" name="docTypeId" value={open[0].valueId} required options={open.map((t) => ({ value: String(t.valueId), label: t.label }))} />
            ) : (
              <input type="hidden" name="docTypeId" value={open[0].valueId} />
            )}
            {file("docFile", FILES)}
            <div className={r.field}>
              <Text label="Number on it (optional)" name="documentNumber" value={null} maxLength={50} />
            </div>
            <Actions label="Upload" pending="Uploading…" />
          </form>
        )}
      </SkyDialogButton>
    );
  };

  const needed = new Set(items.flatMap((x) => x.codes ?? []));
  const rows: RowItem[] = [
    ...items.map((x, i): RowItem => {
      const Icon = ICON[x.kind];
      const own = documents.filter((d) => d.code !== null && x.codes?.includes(d.code));
      return {
        key: -1 - i,
        isActive: true,
        icon: <Icon size={18} aria-hidden />,
        name: x.label,
        sub: x.kind === "document" && x.state !== "todo" ? null : x.detail,
        mid: <span className={`${sky.pill} ${PILL[x.state]}`}>{x.kind === "document" ? STATE[x.state] : x.state === "done" ? "Done" : x.kind === "photo" ? STATE.todo : "Ask the office"}</span>,
        actions: x.state === "todo" ? upload(x) : own.flatMap((d) => (d.fileUrl ? [view(d.fileUrl)] : [])),
      };
    }),
    ...documents
      .filter((d) => d.code === null || !needed.has(d.code))
      .map((d): RowItem => ({
        key: d.docId,
        isActive: true,
        icon: <FileText size={18} aria-hidden />,
        name: d.title,
        sub: null,
        mid: <span className={`${sky.pill} ${PILL[d.verified ? "done" : "waiting"]}`}>{STATE[d.verified ? "done" : "waiting"]}</span>,
        actions: d.fileUrl ? view(d.fileUrl) : null,
      })),
  ];
  return (
    <Rows
      title="My documents"
      emptyText="No documents yet"
      items={rows}
      add={
        types.length > 0 ? (
          <SkyDialogButton label="Add another" icon={<Upload size={14} aria-hidden />} className={`${sky.button} ${sky.ghost} ${sky.small}`} title="Add another document">
            <form action={uploadMyDocument} className={r.dialogForm}>
              {back}
              <Choose label="Document" name="docTypeId" value={null} required options={types.map((t) => ({ value: String(t.valueId), label: t.label }))} />
              {file("docFile", FILES)}
              <div className={r.field}>
                <Text label="Number on it (optional)" name="documentNumber" value={null} maxLength={50} />
              </div>
              <Actions label="Upload" pending="Uploading…" />
            </form>
          </SkyDialogButton>
        ) : null
      }
    />
  );
}
