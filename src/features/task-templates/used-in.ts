import { referenceName } from "./labels";
import { stageApplicability } from "./select";
import type { AppliesFilter, PageItem } from "./schemas";

const REFS = ["route", "visa", "university", "program"] as const;

/** A stage's "used in" line: everyone, no items, or the first two names (routes, visas, universities, programs) plus "+N". */
export function usedInText(
  items: readonly Pick<PageItem, "applies">[],
  routes: object,
  s: { usedAll: string; usedNone: string; usedMore: string },
) {
  const filters = stageApplicability(items);
  if (filters === null) return s.usedNone;
  if (filters.length === 0) return s.usedAll;
  // A program's label already names its university.
  const names = [
    ...new Set(
      REFS.flatMap((ref) =>
        filters.flatMap((f: AppliesFilter) =>
          f[ref] && !(ref === "university" && f.program)
            ? [referenceName(f, ref, routes)]
            : [],
        ),
      ),
    ),
  ];
  return [
    names.slice(0, 2).join(" · "),
    names.length > 2 && s.usedMore.replace("{count}", String(names.length - 2)),
  ]
    .filter(Boolean)
    .join(" ");
}
