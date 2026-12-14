"use client";

import { useMemo } from "react";
import type { Locale } from "@/common/i18n/dictionaries";
import { useLocale } from "@/providers/locale-provider";
import type { RouteNames } from "./catalog-schemas";
import { label } from "./format";
import { useRouteNameRows } from "./queries";

type NameRow = Omit<RouteNames["routes"][number], "active">;

/**
 * Every route's display name for one language: the stored name (Myanmar falls back to the
 * English one when empty), else the dictionary name, else nothing (callers fall back to the code).
 */
export function buildRouteNames(
  rows: readonly NameRow[],
  dictionaryRoutes: Readonly<Record<string, string>>,
  locale: Locale,
): Record<string, string> {
  const names: Record<string, string> = { ...dictionaryRoutes };
  for (const row of rows) {
    const en = row.nameEn?.trim();
    const mm = row.nameMm?.trim();
    const stored = locale === "my" ? mm || en : en;
    if (stored) names[row.id] = stored;
  }
  return names;
}

/**
 * Route names from the database for the current language. `routes` is a map by route id;
 * `routeName(id)` is `label()` over it: a route in neither the database nor the dictionary
 * shows its code, no id shows a dash. Until the names load, the dictionary names show.
 */
export function useRouteNames() {
  const { dictionary, locale } = useLocale();
  const { data, isPending } = useRouteNameRows();
  const dictionaryRoutes: Record<string, string> =
    dictionary.universityWorkspace.routes;
  const rows = data?.routes;
  const routes = useMemo(
    () => buildRouteNames(rows ?? [], dictionaryRoutes, locale),
    [rows, dictionaryRoutes, locale],
  );
  return {
    routes,
    routeName: (id: string | null | undefined) => label(routes, id ?? null),
    /** Every route, active or not, in sort order. */
    rows: rows ?? [],
    isPending,
  };
}

/**
 * Routes for a dropdown, from the database, in sort order. An inactive route is listed (marked
 * "(inactive)", at the end) only when it is `currentRouteId`, or for every inactive route when
 * `allInactive` is set (the Programs filter).
 */
export function useRouteOptions(
  currentRouteId: string | null = null,
  allInactive = false,
) {
  const { dictionary } = useLocale();
  const { routes, rows, isPending } = useRouteNames();
  const inactive = new Set(
    rows.filter((row) => !row.active).map((row) => row.id),
  );
  const ids = (
    rows.length ? rows.map((row) => row.id) : Object.keys(routes)
  ).filter((id) => allInactive || !inactive.has(id) || id === currentRouteId);
  const option = (id: string) => ({
    value: id,
    label: inactive.has(id)
      ? dictionary.universityWorkspace.routeEditor.inactiveOption.replace(
          "{name}",
          routes[id] ?? id,
        )
      : (routes[id] ?? id),
  });
  return {
    options: [
      ...ids.filter((id) => !inactive.has(id)).map(option),
      ...ids.filter((id) => inactive.has(id)).map(option),
    ],
    isPending,
  };
}
