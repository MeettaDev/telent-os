/** Today's URL with one query param set (or removed when empty), keeping the others (`owner`, `q`). */
export function withParam(current: URLSearchParams, key: "owner" | "q", value: string) {
  const params = new URLSearchParams(current);
  if (value) params.set(key, value);
  else params.delete(key);
  const query = params.toString();
  return query ? `?${query}` : "/";
}

/** Queue search: the student name contains the text, ignoring case. */
export const matchesName = (name: string, q: string) =>
  !q || name.toLocaleLowerCase().includes(q.toLocaleLowerCase());
