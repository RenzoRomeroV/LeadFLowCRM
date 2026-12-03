"use client";

import { useCallback, useSyncExternalStore } from "react";
import {
  SIDEBAR_COLLAPSED_KEY,
  readSidebarCollapsed,
  writeSidebarCollapsed,
} from "@/lib/layout/sidebar-collapsed";

/** Same-tab change notification (the native `storage` event only fires in other tabs). */
const CHANGE_EVENT = "crm:sidebar-collapsed-change";

function safeLocalStorage(): Storage | null {
  try {
    return typeof window === "undefined" ? null : window.localStorage;
  } catch {
    return null;
  }
}

function subscribe(onChange: () => void): () => void {
  const onStorage = (e: StorageEvent) => {
    if (e.key === SIDEBAR_COLLAPSED_KEY) onChange();
  };
  window.addEventListener("storage", onStorage);
  window.addEventListener(CHANGE_EVENT, onChange);
  return () => {
    window.removeEventListener("storage", onStorage);
    window.removeEventListener(CHANGE_EVENT, onChange);
  };
}

const getSnapshot = () => readSidebarCollapsed(safeLocalStorage());
// Server (and the first client render) always start expanded, so the
// server HTML and hydration match; the stored preference applies right after.
const getServerSnapshot = () => false;

/**
 * Collapsed/expanded state of the desktop sidebar, remembered per browser and
 * kept in sync across tabs.
 */
export function useSidebarCollapsed(): { collapsed: boolean; toggle: () => void } {
  const collapsed = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot);

  const toggle = useCallback(() => {
    writeSidebarCollapsed(safeLocalStorage(), !getSnapshot());
    window.dispatchEvent(new Event(CHANGE_EVENT));
  }, []);

  return { collapsed, toggle };
}
