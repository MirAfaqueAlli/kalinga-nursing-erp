/** Study materials: which files and links are taken and how they are named (no database access). */

export const MOST_MB = 20;
const MOST_BYTES = MOST_MB * 1024 * 1024;
/** Files and links added in one go. */
export const MOST_AT_ONCE = 30;
export const TITLE_LENGTH = 255;
export const NOTE_LENGTH = 500;
/** Students see "New" for a week (chosen for the college, not asked). */
const NEW_DAYS = 7;

const pdf = (b: Uint8Array) => text(b.slice(0, 1024)).includes("%PDF");
const zip = (b: Uint8Array) => starts(b, [0x50, 0x4b, 0x03, 0x04]);
const oldOffice = (b: Uint8Array) => starts(b, [0xd0, 0xcf, 0x11, 0xe0]);
const jpg = (b: Uint8Array) => starts(b, [0xff, 0xd8, 0xff]);

const text = (b: Uint8Array) => String.fromCharCode(...b);
const starts = (b: Uint8Array, bytes: readonly number[]) => bytes.every((x, i) => b[i] === x);

export type MaterialKind = "pdf" | "photo" | "word" | "slides" | "youtube" | "link";

/** By the ending of the name: browsers often send no type for Word and PowerPoint. */
const FILE_TYPES: Readonly<Record<string, { kind: MaterialKind; looksRight: (head: Uint8Array) => boolean }>> = {
  pdf: { kind: "pdf", looksRight: pdf },
  png: { kind: "photo", looksRight: (b) => starts(b, [0x89, 0x50, 0x4e, 0x47]) },
  jpg: { kind: "photo", looksRight: jpg },
  jpeg: { kind: "photo", looksRight: jpg },
  webp: { kind: "photo", looksRight: (b) => text(b.slice(0, 4)) === "RIFF" && text(b.slice(8, 12)) === "WEBP" },
  doc: { kind: "word", looksRight: oldOffice },
  docx: { kind: "word", looksRight: zip },
  ppt: { kind: "slides", looksRight: oldOffice },
  pptx: { kind: "slides", looksRight: zip },
};
export const FILE_ACCEPT = Object.keys(FILE_TYPES)
  .map((x) => `.${x}`)
  .join(",");
export const FILES_TEXT = `PDF, photos, Word and PowerPoint, up to ${MOST_MB} MB each`;

export const KIND_LABEL: Record<MaterialKind, string> = {
  pdf: "PDF",
  photo: "Photo",
  word: "Word",
  slides: "PowerPoint",
  youtube: "YouTube",
  link: "Link",
};

const endingOf = (name: string) => /\.([a-z0-9]+)$/i.exec(name.trim())?.[1].toLowerCase() ?? "";

/** Why a file can't be added, from its name and size; null when it can. */
export function fileProblem(file: { name: string; size: number }): string | null {
  if (!FILE_TYPES[endingOf(file.name)]) return "Only PDF, photos (JPG, PNG), Word and PowerPoint can be added.";
  if (file.size === 0) return "This file is empty.";
  if (file.size > MOST_BYTES) return `This file is larger than ${MOST_MB} MB.`;
  return null;
}

/** The ending to store a file under; null when what is inside is not what the name says. */
export function endingToStore(name: string, head: Uint8Array): string | null {
  const ending = endingOf(name);
  const type = FILE_TYPES[ending];
  if (!type?.looksRight(head)) return null;
  return ending === "jpeg" ? "jpg" : ending;
}

/** "unit_2-vital signs.pdf" → "unit 2-vital signs". */
export function titleFromFile(name: string): string {
  return name
    .replace(/\.[a-z0-9]+$/i, "")
    .replace(/_+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, TITLE_LENGTH);
}

/** A web address as it is saved, "https://" added when it was left out; null when it isn't one. */
export function readLink(value: string): string | null {
  const typed = value.trim();
  if (!typed || /\s/.test(typed)) return null;
  const full = /^[a-z][a-z0-9+.-]*:/i.test(typed) && !/^[^/]*:\d/.test(typed) ? typed : `https://${typed}`;
  try {
    const url = new URL(full);
    if (url.protocol !== "https:" && url.protocol !== "http:") return null;
    if (!/^[^.]+(\.[^.]+)+$/.test(url.hostname) || url.username || url.password) return null;
    return url.href.length <= 500 ? url.href : null;
  } catch {
    return null;
  }
}

const isYouTube = (link: string) => {
  const host = URL.canParse(link) ? new URL(link).hostname : "";
  return host === "youtu.be" || host === "youtube.com" || host.endsWith(".youtube.com");
};

export function kindOf(x: { fileUrl: string | null; linkUrl: string | null }): MaterialKind {
  if (x.fileUrl) return FILE_TYPES[endingOf(x.fileUrl)]?.kind ?? "pdf";
  return isYouTube(x.linkUrl ?? "") ? "youtube" : "link";
}

/** Word and PowerPoint are downloaded, the rest opens in the browser. */
export const isDownload = (kind: MaterialKind) => kind === "word" || kind === "slides";

export function sizeText(bytes: number | null): string | null {
  if (!bytes) return null;
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${Math.round((bytes / 1024 / 1024) * 10) / 10} MB`;
}

export function isNew(addedOn: string, today: string): boolean {
  const days = (Date.parse(today) - Date.parse(addedOn.slice(0, 10))) / 86_400_000;
  return days >= 0 && days < NEW_DAYS;
}

/** Which of an earlier batch's materials are not there yet: the same file or link is never copied twice. */
export function toCopy<T extends { fileUrl: string | null; linkUrl: string | null }>(
  from: readonly T[],
  own: ReadonlyArray<{ fileUrl: string | null; linkUrl: string | null }>,
): T[] {
  const has = new Set(own.map((x) => x.fileUrl ?? x.linkUrl));
  return from.filter((x) => {
    const key = x.fileUrl ?? x.linkUrl;
    if (key === null || has.has(key)) return false;
    has.add(key);
    return true;
  });
}
