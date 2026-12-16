"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { ConfirmDialog } from "@/common/components/ConfirmDialog";
import { useLocale } from "@/providers/locale-provider";

/**
 * "Leave without saving?" while `on`: link clicks and closing the page are guarded (the browser Back button isn't,
 * as on every other OS page). Set `leaving.current = true` before a navigation the page makes itself.
 */
export function useLeaveGuard(on: boolean) {
  const t = useLocale().dictionary.content.leave;
  const router = useRouter();
  const leaving = useRef(false);
  const [href, setHref] = useState<string | null>(null);

  useEffect(() => {
    if (!on) return;
    const before = (event: BeforeUnloadEvent) => {
      if (!leaving.current) event.preventDefault();
    };
    const click = (event: MouseEvent) => {
      if (leaving.current || event.defaultPrevented || event.button !== 0)
        return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey)
        return;
      const target = event.target instanceof Element ? event.target : null;
      const link = target?.closest<HTMLAnchorElement>("a[href]");
      if (!link || link.target === "_blank") return;
      if (link.origin !== window.location.origin) return;
      if (
        link.pathname === window.location.pathname &&
        link.search === window.location.search
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      setHref(link.pathname + link.search + link.hash);
    };
    window.addEventListener("beforeunload", before);
    document.addEventListener("click", click, true);
    return () => {
      window.removeEventListener("beforeunload", before);
      document.removeEventListener("click", click, true);
    };
  }, [on]);

  const dialog = (
    <ConfirmDialog
      open={href !== null}
      onOpenChange={(open) => !open && setHref(null)}
      title={t.title}
      description={t.body}
      cancelLabel={t.stay}
      confirmLabel={t.leave}
      onConfirm={() => {
        leaving.current = true;
        const next = href;
        setHref(null);
        if (next) router.push(next);
      }}
    />
  );
  return { leaving, dialog };
}
