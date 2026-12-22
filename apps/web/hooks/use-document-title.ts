"use client";

import { useEffect } from "react";

/** Sets the tab title for client-rendered detail pages (static pages use `metadata`). */
export function useDocumentTitle(title: string | null | undefined) {
  useEffect(() => {
    if (title) document.title = `${title} · LeadLens`;
  }, [title]);
}
