"use client";

import { useEffect } from "react";

/**
 * Keeps `--inbox-vh` equal to the visible height. On iPhone and iPad the on-screen keyboard does
 * not shrink the page (`dvh` stays tall), so without this the composer would sit under the keyboard.
 * Everywhere else the variable simply equals the window height.
 */
export function useViewportHeight() {
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const root = document.documentElement;
    const update = () => {
      root.style.setProperty("--inbox-vh", `${Math.round(viewport.height)}px`);
      // iOS scrolls the page up to show a focused field; the layout already fits, so undo it.
      if (window.scrollY !== 0) window.scrollTo(0, 0);
    };
    update();
    viewport.addEventListener("resize", update);
    viewport.addEventListener("scroll", update);
    return () => {
      viewport.removeEventListener("resize", update);
      viewport.removeEventListener("scroll", update);
      root.style.removeProperty("--inbox-vh");
    };
  }, []);
}
