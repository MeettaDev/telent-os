export type DepartmentMatch = {
  name: string;
  before: string;
  match: string;
  after: string;
};

/**
 * Existing names that contain `query` (case-insensitive), split around the first match for
 * highlighting. Names in `exclude` (other rows, any case) and an empty query give nothing.
 */
export function matchDepartments(
  names: readonly string[],
  query: string,
  exclude: readonly string[] = [],
  limit = 8,
): DepartmentMatch[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const skip = new Set(exclude.map((name) => name.trim().toLowerCase()));
  const out: DepartmentMatch[] = [];
  for (const name of names) {
    const at = name.toLowerCase().indexOf(q);
    if (at < 0 || skip.has(name.trim().toLowerCase())) continue;
    out.push({
      name,
      before: name.slice(0, at),
      match: name.slice(at, at + q.length),
      after: name.slice(at + q.length),
    });
    if (out.length === limit) break;
  }
  return out;
}

/** True when `query` equals an existing name, ignoring case and outer spaces. */
export const isExistingDepartment = (names: readonly string[], query: string) =>
  names.some(
    (name) => name.trim().toLowerCase() === query.trim().toLowerCase(),
  );
