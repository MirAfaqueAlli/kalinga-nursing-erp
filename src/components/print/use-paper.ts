"use client";

import { useMemo, useSyncExternalStore } from "react";

import { type Paper, type PaperDoc, readPaper } from "@/lib/paper-rules";

const keyOf = (doc: PaperDoc) => `erp.paper.${doc}`;
const listeners = new Set<() => void>();
/** Used while the browser keeps nothing (private window, storage switched off). */
const unsaved = new Map<string, string>();

function kept(doc: PaperDoc): string | null {
  const key = keyOf(doc);
  try {
    return unsaved.get(key) ?? localStorage.getItem(key);
  } catch {
    return unsaved.get(key) ?? null;
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** The paper chosen on this computer for a kind of document; the same everywhere on the page. */
export function usePaper(doc: PaperDoc): Paper {
  const text = useSyncExternalStore(
    subscribe,
    () => kept(doc),
    () => null,
  );
  return useMemo(() => readPaper(text), [text]);
}

export function choosePaper(doc: PaperDoc, paper: Paper) {
  const text = JSON.stringify(paper);
  try {
    localStorage.setItem(keyOf(doc), text);
    unsaved.delete(keyOf(doc));
  } catch {
    unsaved.set(keyOf(doc), text);
  }
  for (const listener of listeners) listener();
}
