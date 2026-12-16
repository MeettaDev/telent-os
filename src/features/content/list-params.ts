import { contentListQuerySchema, type ContentListQuery } from "./schemas";

// Table state in the URL: the same parsing as the list API, so a bad value falls back to its default.
export const parseContentParams = (source: Iterable<[string, string]>) =>
  contentListQuerySchema.parse(Object.fromEntries(source));

/** The page URL for a table state; defaults (page 1, no search, kind all, status all) are left out. */
export function contentHref(pathname: string, state: ContentListQuery) {
  const search = new URLSearchParams();
  if (state.page !== 1) search.set("page", String(state.page));
  if (state.q) search.set("q", state.q);
  if (state.kind !== "all") search.set("kind", state.kind);
  if (state.status !== "all") search.set("status", state.status);
  const query = search.toString();
  return query ? `${pathname}?${query}` : pathname;
}
