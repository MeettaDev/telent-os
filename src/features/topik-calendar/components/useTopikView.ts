"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

export type TopikView = "topiks" | "students";

/** The view chip lives in the URL (`?view=students`; `topiks` is the default and left out). Written with `router.replace`. */
export function useTopikView() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const view: TopikView = params.get("view") === "students" ? "students" : "topiks";

  const setView = useCallback(
    (next: TopikView) => {
      // Read the live URL so other params (session filter, page) are kept untouched.
      const search = new URLSearchParams(window.location.search);
      if (next === "topiks") search.delete("view");
      else search.set("view", next);
      const query = search.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, { scroll: false });
    },
    [pathname, router],
  );

  return { view, setView };
}
