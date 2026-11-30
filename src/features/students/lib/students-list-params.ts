"use client";

import { useCallback } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  type PageSize,
} from "@/common/components/Pagination";
import type { StudentFilter } from "@/features/students/lib/student-workflow";
import { actorSchema } from "@/features/students/types/student";

const filters: readonly string[] = ["all", ...actorSchema.options];

type ListState = {
  page: number;
  pageSize: PageSize;
  q: string;
  filter: StudentFilter;
};

/**
 * Students list state lives in the URL: `?page=&pageSize=&q=&filter=`. Read on load (invalid values
 * fall back to defaults) and written with `router.replace`; defaults are left out. Changing
 * search, filter or page size goes back to page 1.
 */
export function useStudentsListParams() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const page = Number(params.get("page"));
  const size = Number(params.get("pageSize"));
  const filter = params.get("filter") ?? "all";
  const state: ListState = {
    page: Number.isInteger(page) && page > 1 ? page : 1,
    pageSize: PAGE_SIZES.find((value) => value === size) ?? DEFAULT_PAGE_SIZE,
    q: params.get("q") ?? "",
    filter: (filters.includes(filter) ? filter : "all") as StudentFilter,
  };

  const update = useCallback(
    (patch: Partial<ListState>) => {
      // Read the live URL so a debounced write never undoes a newer change.
      const next = new URLSearchParams(window.location.search);
      const set = (key: string, value: string, fallback: string) =>
        value === fallback ? next.delete(key) : next.set(key, value);
      if (patch.page !== undefined) set("page", String(patch.page), "1");
      else next.delete("page");
      if (patch.pageSize !== undefined)
        set("pageSize", String(patch.pageSize), String(DEFAULT_PAGE_SIZE));
      if (patch.q !== undefined) set("q", patch.q.trim(), "");
      if (patch.filter !== undefined) set("filter", patch.filter, "all");
      const query = next.toString();
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router],
  );

  return { ...state, update };
}
