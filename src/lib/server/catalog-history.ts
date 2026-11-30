import "server-only";
import { z } from "zod";
import {
  HISTORY_PAGE_SIZE,
  PAGE_FIELDS,
  type CatalogUniversityHistoryPage,
  type HistoryQuery,
} from "@/features/universities/catalog-schemas";
import { db } from "./db";
import { Prisma } from "./generated/prisma/client";

// 17.4 university history: the snapshot SQL the catalog writer puts in every save, retire and
// restore statement, and the history card's reader. Plus the small SQL helpers catalog.ts shares.

const sql = Prisma.sql;
type Sql = Prisma.Sql;

const MAX_BIGINT = BigInt("9223372036854775807");

/** A positive Postgres bigint id, or null for anything else. */
export function parseId(id: string): bigint | null {
  if (!/^[1-9]\d{0,18}$/.test(id)) return null;
  const value = BigInt(id);
  return value <= MAX_BIGINT ? value : null;
}

/** The one row a statement returns, parsed. */
export const oneRow = <T extends z.ZodType>(schema: T, rows: unknown[]) =>
  schema.parse(z.array(z.unknown()).length(1).parse(rows)[0]);

/** Runs one SQL statement and returns its rows. */
export type RunSql = (query: Sql) => Promise<unknown[]>;
export const runDb: RunSql = (query) => db.$queryRaw<unknown[]>(query);

/** Raw rows for the history card. */
export type HistoryReader = {
  /** [{ found, total }]: whether the university exists and its history row count. */
  summary(universityId: bigint): Promise<unknown[]>;
  /** One page, newest first. */
  rows(universityId: bigint, limit: number, offset: number): Promise<unknown[]>;
};

/** The history reader on any SQL runner (the database, or a local Postgres in a check). */
export function createHistoryReader(run: RunSql): HistoryReader {
  return {
    summary: (universityId) =>
      run(sql`
        SELECT EXISTS (SELECT 1 FROM universities WHERE id = ${universityId}::bigint) AS found,
          (SELECT count(*)::int FROM university_histories
            WHERE university_id = ${universityId}::bigint) AS total`),
    // users is joined for the editor's name only.
    rows: (universityId, limit, offset) =>
      run(sql`
        SELECT h.id::text, h.university_program_id AS "programId", n.name::text AS "programName",
          h.before, h.after, e.name::text AS "changedByName", h.changed_at AS "changedAt"
        FROM university_histories h
          LEFT JOIN university_programs p ON p.id = h.university_program_id
          LEFT JOIN programs n ON n.id = p.program_id
          LEFT JOIN users e ON e.id = h.changed_by
        WHERE h.university_id = ${universityId}::bigint
        ORDER BY h.changed_at DESC, h.id DESC
        LIMIT ${limit}::int OFFSET ${offset}::int`),
  };
}

const snapshot = z.record(z.string(), z.unknown());
const historyRow = z.object({
  id: z.string(),
  programId: z.string().nullable(),
  programName: z.string().nullable(),
  before: snapshot.nullable(),
  after: snapshot,
  changedByName: z.string().nullable(),
  changedAt: z.date().transform((date) => date.toISOString()),
});

/** One page (10 rows) of a university's history, newest first; null for a bad or unknown id. */
export async function listUniversityHistory(
  id: string,
  query: HistoryQuery,
  reader: HistoryReader = createHistoryReader(runDb),
): Promise<CatalogUniversityHistoryPage | null> {
  const universityId = parseId(id);
  if (universityId === null) return null;
  const pageSize = HISTORY_PAGE_SIZE;
  const [summary, rows] = await Promise.all([
    reader.summary(universityId),
    reader.rows(universityId, pageSize, (query.page - 1) * pageSize),
  ]);
  const { found, total } = oneRow(
    z.object({ found: z.boolean(), total: z.number().int() }),
    summary,
  );
  if (!found) return null;
  return {
    rows: z.array(historyRow).parse(rows),
    total,
    page: query.page,
    pageSize,
  };
}

// History snapshots (17.4) are built from explicit column lists, never row.*, so a column added
// later is not copied silently. Keys are the detail's names. Aliases and columns are constants.
const jsonOf = (alias: string, pairs: readonly (readonly [string, string])[]) =>
  Prisma.raw(
    `jsonb_build_object(${pairs.map(([key, column]) => `'${key}', ${alias}.${column}`).join(", ")})`,
  );

const universitySnapshotColumns = [
  ["name", "university_name"],
  ["nameKo", "name_ko"],
  ["city", "city"],
  ["region", "region"],
  ["ownership", "ownership"],
  ["regionalVisa", "regional_visa_university"],
  ...PAGE_FIELDS.map(({ key, column }) => [key, column] as const),
  ["version", "version"],
] as const;
export const universitySnapshot = (alias: string) =>
  jsonOf(alias, universitySnapshotColumns);

const programSnapshotColumns = [
  ["routeId", "route_id"],
  ["visaId", "visa_id"],
  ["degree", "degree"],
  ["topikRequirement", "topik_requirement"],
  ["minTopik", "min_topik"],
  ["bankProofKrw", "bank_proof_krw"],
  ["tuitionKrw", "tuition_krw"],
  ["applicationFeeKrw", "application_fee_krw"],
  ["deadline", "application_deadline"],
  ["rounds", "application_rounds"],
  ["selection", "selection"],
  ["source", "source"],
  ["note", "note"],
  ["confirmed", "confirmed"],
  ["checkedAt", "checked_at"],
  ["retiredAt", "retired_at"],
  ["version", "version"],
] as const;
/** A program row's columns plus its name, department names and field codes (each A to Z). */
export const programSnapshot = (
  alias: string,
  parts: { name: Sql; departments: Sql; fields: Sql },
) =>
  sql`(${jsonOf(alias, programSnapshotColumns)} || jsonb_build_object('name', ${parts.name},
    'departments', ${parts.departments}, 'fields', ${parts.fields}))`;
/** What the program row under alias has in the statement's snapshot (before this statement's writes). */
export const storedProgram = (alias: string) => {
  const a = Prisma.raw(alias);
  return {
    name: sql`(SELECT n.name::text FROM programs n WHERE n.id = ${a}.program_id)`,
    departments: sql`ARRAY(SELECT d.name::text FROM university_program_departments pd
      JOIN departments d ON d.id = pd.department_id WHERE pd.university_program_id = ${a}.id
      ORDER BY 1)`,
    fields: sql`ARRAY(SELECT f.field::text FROM university_program_fields pf
      JOIN fields f ON f.id = pf.field_id WHERE pf.university_program_id = ${a}.id ORDER BY 1)`,
  };
};
