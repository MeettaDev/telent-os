import "server-only";
import { z } from "zod";
import { FILTER_PARTS } from "@/features/task-templates/select";
import {
  catalogOptionsSchema,
  type Applies,
  type CatalogOptions,
  type Warning,
} from "@/features/task-templates/schemas";
import type { Filter } from "@/features/task-templates/tree-schema";
import { db } from "./db";

// 18.4 Applies to against the live catalog: labels and warnings for the page, the id check the
// actions run before saving, and the picker's options. Callers do the role check.

type Ref = "route" | "visa" | "university" | "program";
/** Each filter part's catalog kind, and the id list it is read with. */
const PART: Record<
  (typeof FILTER_PARTS)[number],
  { ref: Ref; list: keyof CatalogIds }
> = {
  routeId: { ref: "route", list: "routes" },
  visaId: { ref: "visa", list: "visas" },
  universityId: { ref: "university", list: "universities" },
  universityProgramId: { ref: "program", list: "programs" },
};

export type CatalogIds = {
  routes: string[];
  visas: string[];
  universities: string[];
  programs: string[];
};

export type CatalogReader = {
  /** Routes, visas, universities and university programs by id, in one read. */
  catalog(ids: CatalogIds): Promise<unknown[]>;
};

export const dbCatalog: CatalogReader = {
  catalog: ({ routes, visas, universities, programs }) => db.$queryRaw<
    unknown[]
  >`
    SELECT 'route' AS kind, id, label_key::text AS label, NULL::text AS university,
        NULL::text AS "universityId", NULL::text AS "routeId", NULL::text AS "visaId", active
      FROM routes WHERE id = ANY(${routes}::text[])
    UNION ALL
    SELECT 'visa', id, code::text, NULL, NULL, NULL, NULL, active
      FROM visas WHERE id = ANY(${visas}::text[])
    UNION ALL
    SELECT 'university', id::text, university_name::text, NULL, NULL, NULL, NULL, true
      FROM universities WHERE id::text = ANY(${universities}::text[])
    UNION ALL
    SELECT 'program', p.id, n.name::text, u.university_name::text, p.university_id::text,
        p.route_id, p.visa_id, p.retired_at IS NULL
      FROM university_programs p JOIN programs n ON n.id = p.program_id
      JOIN universities u ON u.id = p.university_id
      WHERE p.id = ANY(${programs}::text[])`,
};

const catalogRow = z.object({
  kind: z.enum(["route", "visa", "university", "program"]),
  id: z.string(),
  label: z.string().nullable(),
  /** A program's university name and id, route and visa. */
  university: z.string().nullable(),
  universityId: z.string().nullable(),
  routeId: z.string().nullish(),
  visaId: z.string().nullish(),
  /** Route or visa active; program not retired; universities always. */
  active: z.boolean(),
});
type CatalogRow = z.infer<typeof catalogRow>;

/** The catalog rows for every id in these filters (no read when there are none). */
export async function readCatalog(
  reader: CatalogReader,
  filters: readonly Filter[],
) {
  const ids: CatalogIds = {
    routes: [],
    visas: [],
    universities: [],
    programs: [],
  };
  for (const filter of filters)
    for (const part of FILTER_PARTS) {
      const id = filter[part];
      if (id !== undefined && !ids[PART[part].list].includes(id))
        ids[PART[part].list].push(id);
    }
  const rows = filters.length
    ? z.array(catalogRow).parse(await reader.catalog(ids))
    : [];
  const byKey = new Map(rows.map((row) => [`${row.kind}:${row.id}`, row]));
  return (kind: CatalogRow["kind"], id: string | undefined) =>
    id === undefined ? undefined : byKey.get(`${kind}:${id}`);
}
export type Find = Awaited<ReturnType<typeof readCatalog>>;

/**
 * Whether every id in these conditions may be saved: route and visa active, university exists,
 * program not retired, and a condition's program belongs to its university.
 */
export async function appliesValid(
  reader: CatalogReader,
  filters: readonly Filter[],
) {
  const find = await readCatalog(reader, filters);
  return filters.every((filter) => {
    const program = find("program", filter.universityProgramId);
    return (
      FILTER_PARTS.every((part) => {
        const id = filter[part];
        return id === undefined || find(PART[part].ref, id)?.active === true;
      }) &&
      (filter.universityId === undefined ||
        program === undefined ||
        program.universityId === filter.universityId)
    );
  });
}

const INACTIVE: Record<Ref, "inactive" | "retired" | null> = {
  route: "inactive",
  visa: "inactive",
  university: null,
  program: "retired",
};

/** A route or visa inactive, a program retired, or any id missing, per condition. */
export function referenceWarnings(find: Find, list: Filter[]): Warning[] {
  return list.flatMap((filter, index) =>
    FILTER_PARTS.flatMap((part): Warning[] => {
      const id = filter[part];
      if (id === undefined) return [];
      const { ref } = PART[part];
      const row = find(ref, id);
      const reason = !row ? "missing" : row.active ? null : INACTIVE[ref];
      return reason
        ? [{ code: "INACTIVE_REFERENCE", filter: index, ref, id, reason }]
        : [];
    }),
  );
}

/** Each condition with its ids labelled from the catalog (`found: false` when gone). */
export function resolve(find: Find, list: Filter[]): Applies {
  return list.map(({ routeId, visaId, universityId, universityProgramId }) => {
    const visa = find("visa", visaId);
    const university = find("university", universityId);
    const program = find("program", universityProgramId);
    return {
      route:
        routeId === undefined
          ? null
          : { id: routeId, found: Boolean(find("route", routeId)) },
      visa:
        visaId === undefined
          ? null
          : { id: visaId, code: visa?.label ?? null, found: Boolean(visa) },
      university:
        universityId === undefined
          ? null
          : {
              id: universityId,
              name: university?.label ?? null,
              found: Boolean(university),
            },
      program:
        universityProgramId === undefined
          ? null
          : {
              id: universityProgramId,
              universityName: program?.university ?? null,
              programName: program?.label ?? null,
              retired: program ? !program.active : false,
              found: Boolean(program),
            },
    };
  });
}

export type CatalogOptionsReader = {
  routes(): Promise<unknown[]>;
  visas(): Promise<unknown[]>;
  /** Each with its programs (retired ones flagged). */
  universities(): Promise<unknown[]>;
};

const dbOptionsReader: CatalogOptionsReader = {
  routes: () => db.$queryRaw<unknown[]>`
    SELECT id, label_key AS "labelKey", active FROM routes ORDER BY sort_order NULLS LAST, id`,
  visas: () =>
    db.$queryRaw<
      unknown[]
    >`SELECT id, code::text AS code, active FROM visas ORDER BY code`,
  universities: () => db.$queryRaw<unknown[]>`
    SELECT u.id::text AS id, u.university_name::text AS name,
      COALESCE(json_agg(json_build_object('id', p.id, 'name', n.name,
        'retired', p.retired_at IS NOT NULL) ORDER BY n.name) FILTER (WHERE p.id IS NOT NULL),
        '[]'::json) AS programs
    FROM universities u
      LEFT JOIN university_programs p ON p.university_id = u.id
      LEFT JOIN programs n ON n.id = p.program_id
    GROUP BY u.id ORDER BY u.university_name`,
};

/** Every route, visa, university and program the picker offers (small: loaded once). */
export async function getCatalogOptions(
  reader: CatalogOptionsReader = dbOptionsReader,
): Promise<CatalogOptions> {
  const [routes, visas, universities] = await Promise.all([
    reader.routes(),
    reader.visas(),
    reader.universities(),
  ]);
  return catalogOptionsSchema.parse({ routes, visas, universities });
}
