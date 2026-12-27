"use client";

import { createContext, useContext, type ReactNode } from "react";

import { resolvePermissionCode } from "@/lib/auth/can";
import type { SelfLinks } from "@/lib/self-links";

type PermissionContextValue = {
  isSuper: boolean;
  permissions: string[];
  /** Linked to a student / staff record; the "My …" pages need it (see lib/self-links). */
  selfLinks?: SelfLinks;
};

const PermissionContext = createContext<PermissionContextValue>({
  isSuper: false,
  permissions: [],
});

const SELF_CODES: Record<string, "student" | "staff"> = {
  "student.self.view": "student",
  "staff.self.view": "staff",
};

export function PermissionProvider({
  isSuper,
  permissions,
  selfLinks,
  children,
}: PermissionContextValue & { children: ReactNode }) {
  return (
    <PermissionContext.Provider value={{ isSuper, permissions, selfLinks }}>
      {children}
    </PermissionContext.Provider>
  );
}

/** Whether the teaching pages of one's own are offered; yes while unknown. */
export function useTeachingLinks(): { teaches: boolean; duties: boolean; coordinates: boolean } {
  const { selfLinks } = useContext(PermissionContext);
  return { teaches: selfLinks?.teaches ?? true, duties: selfLinks?.duties ?? true, coordinates: selfLinks?.coordinates ?? true };
}

/** What a student has so far; yes while unknown, and for everybody else. */
export function useStudentLinks(): { clinical: boolean; training: boolean } {
  const { selfLinks } = useContext(PermissionContext);
  return selfLinks?.student ? { clinical: selfLinks.clinical, training: selfLinks.training } : { clinical: true, training: true };
}

export function useCan() {
  const { isSuper, permissions, selfLinks } = useContext(PermissionContext);
  return (code: string): boolean => {
    // "My …" pages only for logins that are a student / staff member.
    const self = SELF_CODES[code];
    if (self && selfLinks && !selfLinks[self]) return false;
    if (isSuper) return true;
    const canonical = resolvePermissionCode(code);
    return permissions.includes(code) || permissions.includes(canonical);
  };
}

export function useCanAny() {
  const can = useCan();
  return (codes: readonly string[]): boolean => codes.some((code) => can(code));
}
