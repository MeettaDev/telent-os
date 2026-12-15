type Link = {
  routeId: string | null;
  routeName: string | null;
  programType: { id: string } | null;
};

/** The filter value of a link's program and route; "none" is "No program" / "No route". */
export const programKey = (l: Link) => l.programType?.id ?? "none";
export const routeKey = (l: Link) => l.routeId ?? "none";

/** Route options from the loaded links; with a Program picked, only the routes of that program. */
export function routeOptions(
  links: Link[],
  program: string,
  noRouteLabel: string,
) {
  const shown = program
    ? links.filter((l) => programKey(l) === program)
    : links;
  const options = [
    ...new Map(
      shown.flatMap((l) =>
        l.routeId ? [[l.routeId, l.routeName ?? l.routeId] as const] : [],
      ),
    ),
  ].map(([value, label]) => ({ value, label }));
  if (shown.some((l) => !l.routeId))
    options.push({ value: "none", label: noRouteLabel });
  return options;
}

/** Picking a Program keeps the picked Route only while it belongs to that program. */
export function pickProgram(links: Link[], program: string, route: string) {
  const keep =
    !program ||
    !route ||
    links.some((l) => programKey(l) === program && routeKey(l) === route);
  return { program, route: keep ? route : "" };
}

/** Picking a Route sets Program to that route's program; "No route" and clearing leave Program alone. */
export function pickRoute(links: Link[], route: string, program: string) {
  const match =
    route && route !== "none"
      ? links.find((l) => l.routeId === route)
      : undefined;
  return { route, program: match ? programKey(match) : program };
}
