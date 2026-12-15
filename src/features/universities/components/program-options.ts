import type { Locale } from "@/common/i18n/dictionaries";
import { programName } from "../program-types";

type Named = { nameEn: string; nameMm: string | null };

/**
 * The Program select of the offering dialog: every active program that a route has, the current pick even
 * when inactive (its name comes from the routes or the types list), and "none" when a route has no program.
 */
export function programOptions(
  routes: { program: ({ id: string } & Named) | null }[],
  types: ({ id: string; active: boolean } & Named)[],
  current: string,
  locale: Locale,
  noProgramLabel: string,
) {
  const withRoutes = new Set(routes.map((r) => r.program?.id ?? "none"));
  const names = new Map<string, string>();
  for (const r of routes)
    if (r.program) names.set(r.program.id, programName(r.program, locale));
  for (const row of types) names.set(row.id, programName(row, locale));
  const offered = (id: string) =>
    types.some((row) => row.id === id && row.active && withRoutes.has(id));
  return [
    ...types
      .filter((row) => row.active && withRoutes.has(row.id))
      .map((row) => ({ value: row.id, label: programName(row, locale) })),
    ...(current && current !== "none" && !offered(current) && names.has(current)
      ? [{ value: current, label: names.get(current)! }]
      : []),
    ...(withRoutes.has("none")
      ? [{ value: "none", label: noProgramLabel }]
      : []),
  ];
}
