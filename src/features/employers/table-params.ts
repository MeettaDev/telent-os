import { employerListQuerySchema, type EmployerListQuery } from "./schemas";

// Table state in the URL: the same parsing as the list API, so a bad value falls back to its default.
export const parseEmployerParams = (source: Iterable<[string, string]>) =>
  employerListQuerySchema.parse(Object.fromEntries(source));

/** The page URL for a table state; defaults (page 1, size 5, no search, route all, not retired) are left out. */
export function employersHref(pathname: string, state: EmployerListQuery) {
  const search = new URLSearchParams();
  if (state.page !== 1) search.set("page", String(state.page));
  if (state.pageSize !== 5) search.set("pageSize", String(state.pageSize));
  if (state.q) search.set("q", state.q);
  if (state.route !== "all") search.set("route", state.route);
  if (state.retired) search.set("retired", "1");
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}
