"use client";

import { useEffect, type RefObject } from "react";

/**
 * When the message list changes height (the on-screen keyboard opens or closes), keep what the
 * reader sees: at the bottom stays at the bottom, otherwise the same messages stay in view.
 */
export function useKeepBottom(log: RefObject<HTMLDivElement | null>, stick: RefObject<boolean>) {
  useEffect(() => {
    const el = log.current;
    if (!el) return;
    let height = el.clientHeight;
    const observer = new ResizeObserver(() => {
      const delta = height - el.clientHeight;
      height = el.clientHeight;
      if (stick.current) el.scrollTop = el.scrollHeight;
      else if (delta > 0) el.scrollTop += delta;
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [log, stick]);
}
