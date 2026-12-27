import { Download, ExternalLink, FileText, Image as ImageIcon, Link2, Play, Presentation, type LucideIcon } from "lucide-react";
import type { ReactNode } from "react";

import { sky } from "@/components/sky/kit";
import { formatIndiaDate } from "@/lib/leave-rules";
import { isDownload, isNew, KIND_LABEL, sizeText, type MaterialKind } from "@/lib/material-rules";
import type { Material } from "@/lib/materials";

import m from "./materials.module.css";

const ICON: Record<MaterialKind, LucideIcon> = {
  pdf: FileText,
  photo: ImageIcon,
  word: FileText,
  slides: Presentation,
  youtube: Play,
  link: Link2,
};

/** One line per file or link; a click opens it. */
export function MaterialList({
  materials,
  today,
  place,
  action,
}: {
  materials: readonly Material[];
  today: string;
  /** Where it belongs, for a list over several subjects. */
  place?: (x: Material) => string;
  action?: (x: Material) => ReactNode;
}) {
  return (
    <ul className={m.items}>
      {materials.map((x) => {
        const Icon = ICON[x.kind];
        const download = isDownload(x.kind);
        const Go = download ? Download : ExternalLink;
        const meta = [KIND_LABEL[x.kind], sizeText(x.fileSize), x.addedBy, formatIndiaDate(x.addedOn.slice(0, 10))];
        return (
          <li key={x.materialId} className={x.isActive ? m.item : `${m.item} ${m.off}`}>
            <a
              href={x.fileUrl ?? x.linkUrl ?? undefined}
              className={m.open}
              {...(download ? { download: x.fileName ?? x.title } : { target: "_blank", rel: "noreferrer" })}
            >
              <span className={m.icon} data-kind={x.kind}>
                <Icon size={18} aria-hidden />
              </span>
              <span className={m.what}>
                <strong>
                  {x.title}
                  {x.isActive && isNew(x.addedOn, today) ? <span className={`${sky.pill} ${sky.pillGreen}`}>New</span> : null}
                </strong>
                {x.note ? <span>{x.note}</span> : null}
                {place ? <small>{place(x)}</small> : null}
                <small>{meta.filter(Boolean).join(" · ")}</small>
              </span>
              <Go size={16} aria-label={download ? "Download" : "Opens in a new tab"} />
            </a>
            {action?.(x)}
          </li>
        );
      })}
    </ul>
  );
}
