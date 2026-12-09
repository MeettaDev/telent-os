"use client";

import { useCallback, useEffect } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";

import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZES,
  type PageSize,
} from "@/common/components/Pagination";
import { routeGroups, type RouteGroup } from "@/features/students/types/list";
import { actorSchema } from "@/features/students/types/student";

export type StudentsTurn = (typeof STUDENT_TURNS)[number];

/** The Owner pills: undefined = everyone. */
export type StudentsOwner = "me" | "none" | undefined;

export const STUDENT_TURNS = ["all", ...actorSchema.options] as const;
export const MAX_SEARCH_LENGTH = 100; // the API rejects longer searches

/** The one place search text is cleaned: control characters (tab, newline) as spaces, trimmed, composed Unicode (Myanmar), as Universities does. */
export const normalizeSearch = (value: string) =>
  value
    .replace(/[\u0000-\u001f\u007f]+/g, " ")
    .trim()
    .normalize("NFC");

export type StudentsView = "board" | "list";

export type ListState = {
  view: StudentsView;
  route: RouteGroup | undefined;
  confirm: boolean;
  deadline: boolean;
  page: number;
  pageSize: PageSize;
  q: string;
  turn: StudentsTurn;
  attention: boolean;
  changes: boolean;
  plans: boolean;
  review: boolean;
  deactivated: boolean;
  owner: StudentsOwner;
};

/**
 * The query string after a state change. Any filter or search change goes back to page 1 (the
 * view switch keeps it); the status chips (`filter`, `attention`) clear each other.
 */
export function nextStudentsQuery(search: string, patch: Partial<ListState>) {
  const next = new URLSearchParams(search);
  const set = (key: string, value: string, fallback: string) =>
    value === fallback ? next.delete(key) : next.set(key, value);
  if (patch.page !== undefined) set("page", String(patch.page), "1");
  else if (Object.keys(patch).some((key) => key !== "view")) next.delete("page");
  if (patch.view !== undefined) set("view", patch.view, "board");
  if (patch.pageSize !== undefined)
    set("pageSize", String(patch.pageSize), String(DEFAULT_PAGE_SIZE));
  if (patch.q !== undefined) set("q", normalizeSearch(patch.q), "");
  if (patch.turn !== undefined) {
    set("filter", patch.turn, "all");
    if (patch.turn !== "all") next.delete("attention");
  }
  if (patch.attention !== undefined) {
    set("attention", patch.attention ? "1" : "", "");
    if (patch.attention) next.delete("filter");
  }
  if (patch.changes !== undefined) set("changes", patch.changes ? "1" : "", "");
  if (patch.plans !== undefined) set("plans", patch.plans ? "1" : "", "");
  if (patch.review !== undefined)
    set("review", patch.review ? "waiting" : "", "");
  if (patch.deactivated !== undefined)
    set("deactivated", patch.deactivated ? "1" : "", "");
  if (patch.confirm !== undefined) set("confirm", patch.confirm ? "1" : "", "");
  if (patch.deadline !== undefined)
    set("deadline", patch.deadline ? "week" : "", "");
  if ("owner" in patch) {
    if (patch.owner) next.set("owner", patch.owner);
    else next.delete("owner");
  }
  if ("route" in patch) {
    if (patch.route) next.set("route", patch.route);
    else next.delete("route");
  }
  return next.toString();
}

/**
 * Students list state lives in the URL: `?view=list&page=&pageSize=&q=&filter=&attention=1&changes=1&plans=1&review=waiting&deactivated=1&owner=me|none&route=&confirm=1&deadline=week`. Invalid values fall back to
 * the defaults, which are left out of the URL. Written with `router.replace`; a new search, turn
 * or page size goes back to page 1.
 */
export function useStudentsUrlState() {
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();

  const page = Number(params.get("page"));
  const size = Number(params.get("pageSize"));
  const attention = params.get("attention") === "1";
  // Status chips are one single-select group: an old link with both shows No next action.
  // `filter=noOne` has no chip (and old links may carry it): it reads as All and is dropped.
  const rawTurn = params.get("filter") ?? "all";
  const turn = attention || rawTurn === "noOne" ? "all" : rawTurn;
  const route = params.get("route");
  const changes = params.get("changes") === "1";
  const plans = params.get("plans") === "1";
  const review = params.get("review") === "waiting";
  const deactivated = params.get("deactivated") === "1";
  const owner = params.get("owner");
  const q = normalizeSearch(params.get("q") ?? "");
  const state: ListState = {
    view: params.get("view") === "list" ? "list" : "board",
    route: routeGroups.find((value) => value === route),
    confirm: params.get("confirm") === "1",
    deadline: params.get("deadline") === "week",
    page: Number.isInteger(page) && page > 1 ? page : 1,
    pageSize: PAGE_SIZES.find((value) => value === size) ?? DEFAULT_PAGE_SIZE,
    // A search over the limit in the URL is invalid: fall back to no search.
    q: q.length <= MAX_SEARCH_LENGTH ? q : "",
    turn: (STUDENT_TURNS as readonly string[]).includes(turn)
      ? (turn as StudentsTurn)
      : "all",
    attention,
    changes,
    plans,
    review,
    deactivated,
    owner: owner === "me" || owner === "none" ? owner : undefined,
  };

  const update = useCallback(
    (patch: Partial<ListState>) => {
      // Read the live URL so a debounced write never undoes a newer change.
      const query = nextStudentsQuery(window.location.search, patch);
      router.replace(query ? `${pathname}?${query}` : pathname, {
        scroll: false,
      });
    },
    [pathname, router],
  );

  // An old link with `attention=1` plus `filter`, or with `filter=noOne`, drops `filter` from the URL.
  const staleFilter = params.has("filter") && (attention || rawTurn === "noOne");
  useEffect(() => {
    if (staleFilter) update({ turn: "all" });
  }, [staleFilter, update]);

  return { ...state, update };
}
