import {
  routeListQuerySchema,
  universityListQuerySchema,
} from "./catalog-schemas";

// Table state in the URL: the same parsing as the list API, so a bad value falls back to its default.
type Source = Iterable<[string, string]>;
const fromSource = (source: Source) => Object.fromEntries(source);

export const parseUniversityParams = (source: Source) =>
  universityListQuerySchema.parse(fromSource(source));
export const parseRouteParams = (source: Source) =>
  routeListQuerySchema.parse(fromSource(source));

/** The page URL for a table state; default values (page 1, size 5, no search, filter "all") are left out. */
export function listHref(
  pathname: string,
  state: { page: number; pageSize: number; q?: string; filter?: string },
) {
  const search = new URLSearchParams();
  if (state.page !== 1) search.set("page", String(state.page));
  if (state.pageSize !== 5) search.set("pageSize", String(state.pageSize));
  if (state.q) search.set("q", state.q);
  if (state.filter && state.filter !== "all")
    search.set("filter", state.filter);
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}
