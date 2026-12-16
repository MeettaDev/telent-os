import type { AppliesFilter } from "./schemas";
import type { Filter, TemplateTree } from "./tree-schema";

// The Applies-to rule (18 grill decision #4), client-safe: the draft preview uses it now and
// area 05 copies a student's checklist with it. Mobile's selectTemplates plus universityId.

/** A student's plan. A sample plan may leave out the program (and so the university). */
export type Plan = {
  routeId: string;
  visaId: string;
  universityId?: string;
  universityProgramId?: string;
};

/** The parts of an Applies-to condition, in display order. */
export const FILTER_PARTS = [
  "routeId",
  "visaId",
  "universityId",
  "universityProgramId",
] as const;

/** All set parts of one condition match; any condition is enough; [] (or a {}) = everyone. */
export function matches(filters: readonly Filter[], plan: Plan) {
  return (
    filters.length === 0 ||
    filters.some((filter) =>
      FILTER_PARTS.every(
        (part) => filter[part] === undefined || filter[part] === plan[part],
      ),
    )
  );
}

/**
 * The same tree with only what this plan gets: steps whose own conditions match and whose parent
 * stays; tasks with at least one top-level step left; papers that match within a kept step.
 */
export function selectForPlan(tree: TemplateTree, plan: Plan): TemplateTree {
  return {
    revision: tree.revision,
    tasks: tree.tasks.flatMap((task) => {
      const roots = new Set(
        task.steps
          .filter((s) => s.parentKey === null && matches(s.applicability, plan))
          .map((s) => s.key),
      );
      if (roots.size === 0) return [];
      const steps = task.steps
        .filter((s) =>
          s.parentKey === null
            ? roots.has(s.key)
            : roots.has(s.parentKey) && matches(s.applicability, plan),
        )
        .map((s) => ({
          ...s,
          papers: s.papers.filter((p) => matches(p.applicability, plan)),
        }));
      return [{ ...task, steps }];
    }),
  };
}

const conditionKey = (f: Filter) =>
  JSON.stringify(FILTER_PARTS.map((part) => f[part]));

/** Drops repeated conditions; a list with a {} is everyone ([]). */
export function normalizeApplies(filters: readonly Filter[]): Filter[] {
  if (filters.some((f) => FILTER_PARTS.every((part) => f[part] === undefined)))
    return [];
  const seen = new Map<string, Filter>();
  for (const f of filters)
    if (!seen.has(conditionKey(f))) seen.set(conditionKey(f), f);
  return [...seen.values()];
}

/** An item spread over several top-level steps applies where any of them does. */
export function itemApplicability(
  steps: readonly { applicability: readonly Filter[] }[],
): Filter[] {
  const lists = steps.map((s) => normalizeApplies(s.applicability));
  if (lists.some((list) => list.length === 0)) return [];
  return normalizeApplies(lists.flat());
}

const APPLIES_PARTS = ["route", "visa", "university", "program"] as const;
const appliesKey = (f: AppliesFilter) =>
  JSON.stringify(APPLIES_PARTS.map((part) => f[part]?.id ?? null));

/**
 * A stage's "used in" (35.1), over its items' resolved applies: null = no items; [] = everyone
 * (an item for everyone); else every item's conditions once each, in first-seen order.
 */
export function stageApplicability(
  items: readonly { applies: readonly AppliesFilter[] }[],
): AppliesFilter[] | null {
  if (items.length === 0) return null;
  const all = items.map((i) => i.applies);
  if (all.some((applies) => applies.length === 0)) return [];
  const seen = new Map<string, AppliesFilter>();
  for (const f of all.flat()) {
    if (APPLIES_PARTS.every((part) => f[part] === null)) return [];
    if (!seen.has(appliesKey(f))) seen.set(appliesKey(f), f);
  }
  return [...seen.values()];
}

/** Both conditions as one, or null when no student can meet both. */
function merge(
  a: Filter,
  b: Filter,
  universityOf: (programId: string) => string | undefined,
): Filter | null {
  const merged: Filter = { ...a };
  for (const part of FILTER_PARTS) {
    const value = b[part];
    if (value === undefined) continue;
    if (merged[part] !== undefined && merged[part] !== value) return null;
    merged[part] = value;
  }
  const programUniversity =
    merged.universityProgramId === undefined
      ? undefined
      : universityOf(merged.universityProgramId);
  if (
    merged.universityId !== undefined &&
    programUniversity !== undefined &&
    programUniversity !== merged.universityId
  )
    return null;
  return merged;
}

/**
 * Whether some student can meet every list at once (an item's, its step's, a paper's). An
 * unknown program can't be placed in a university, so it never counts as a conflict.
 */
export function canAllMatch(
  lists: readonly (readonly Filter[])[],
  universityOf: (programId: string) => string | undefined,
) {
  let combos: Filter[] = [{}];
  for (const list of lists) {
    if (list.length === 0) continue;
    const merged = new Map<string, Filter>();
    for (const a of combos)
      for (const b of list) {
        const m = merge(a, b, universityOf);
        if (m) merged.set(conditionKey(m), m);
      }
    combos = [...merged.values()];
    if (combos.length === 0) return false;
  }
  return true;
}
