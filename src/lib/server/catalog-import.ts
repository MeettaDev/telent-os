import "server-only";
import { z } from "zod";
import {
  checkImport,
  universityNames,
  type ImportLookups,
  type ImportPlan,
} from "@/features/universities/import/check";
import {
  checkMapping,
  guessMapping,
} from "@/features/universities/import/columns";
import type { ExportUniversity } from "@/features/universities/import/export-rows";
import { readImportFile } from "@/features/universities/import/sheet-io";
import {
  IMPORT_MAX_BYTES,
  IMPORT_MAX_ROWS,
  type ImportColumnsResult,
  type ImportFailure,
  type ImportSheet,
  type ImportUniversitiesResult,
  type PreviewUniversityImportResult,
} from "@/features/universities/import/types";
import { freeProgramId, programIdBase } from "./offerings";
import {
  programSnapshot,
  runDb,
  storedProgram,
  universitySnapshot,
  type RunSql,
} from "./catalog-history";
import { db } from "./db";
import { isUniqueViolation, prop } from "./pg-errors";
import { Prisma } from "./generated/prisma/client";

// 17.5 bulk university upload (new universities only) and the catalog export read.

const sql = Prisma.sql;

type WriteOutcome =
  | { universities: number; programs: number }
  | { error: "NAME_EXISTS"; name: string }
  | { error: "WRITE_FAILED" };

export type ImportStore = {
  /** Database facts the checks need; names = the file's university names. */
  lookups(names: string[]): Promise<ImportLookups>;
  /** Everything in one transaction: all of it is written, or none of it. */
  write(plan: ImportPlan, userId: number): Promise<WriteOutcome>;
};

type Transaction = <T>(work: (run: RunSql) => Promise<T>) => Promise<T>;

/** Thrown inside the transaction to roll it back with a result. */
class Abort extends Error {
  constructor(
    readonly outcome: Exclude<WriteOutcome, { universities: number }>,
  ) {
    super(outcome.error);
  }
}

const textList = (rows: unknown[], key: string) =>
  z
    .array(z.object({ [key]: z.string() }))
    .parse(rows)
    .map((row) => String(row[key]));

export function createImportStore(deps: {
  run: RunSql;
  transaction: Transaction;
}): ImportStore {
  return {
    async lookups(names) {
      const [existing, routes, visas, fields, departments] = await Promise.all([
        deps.run(sql`SELECT university_name::text AS name FROM universities
          WHERE lower(university_name) = ANY(${names.map((n) => n.toLowerCase())}::text[])`),
        deps.run(sql`SELECT id FROM routes`),
        deps.run(sql`SELECT id, code::text FROM visas`),
        deps.run(sql`SELECT field::text FROM fields`),
        deps.run(sql`SELECT name::text FROM departments`),
      ]);
      return {
        existingNames: textList(existing, "name"),
        routes: textList(routes, "id"),
        visas: z
          .array(z.object({ id: z.string(), code: z.string() }))
          .parse(visas),
        fields: textList(fields, "field"),
        departments: textList(departments, "name"),
      };
    },

    async write(plan, userId) {
      try {
        return await deps.transaction((run) => writePlan(run, plan, userId));
      } catch (error) {
        if (error instanceof Abort) return error.outcome;
        // A same-case name added between our check and the insert: the unique key caught it.
        if (isUniqueViolation(error) && isUniversityNameKey(error)) {
          const name = await takenName(deps.run, plan).catch(() => null);
          return {
            error: "NAME_EXISTS",
            name: name ?? plan[0]?.fields.name ?? "",
          };
        }
        console.error("catalog.university_import failed", {
          name: prop(error, "name"),
          code: prop(error, "code"),
        });
        return { error: "WRITE_FAILED" };
      }
    },
  };
}

/** Whether a unique violation is on universities.university_name (driver or Prisma adapter). */
function isUniversityNameKey(error: unknown): boolean {
  const cause = prop(prop(prop(error, "meta"), "driverAdapterError"), "cause");
  const constraint = prop(cause, "constraint");
  const named = [prop(error, "constraint"), prop(constraint, "index")];
  const fields = [
    prop(constraint, "fields"),
    prop(prop(error, "meta"), "target"),
  ];
  return (
    named.includes("universities_university_name_key") ||
    fields.some(
      (list) => Array.isArray(list) && list.includes("university_name"),
    )
  );
}

/** After a rollback: the first planned university whose name (any case) is now taken. */
async function takenName(
  run: RunSql,
  plan: ImportPlan,
): Promise<string | null> {
  const lowered = plan.map((u) => u.fields.name.toLowerCase());
  const taken = textList(
    await run(sql`SELECT lower(university_name) AS name FROM universities
      WHERE lower(university_name) = ANY(${lowered}::text[])`),
    "name",
  );
  return (
    plan.find((u) => taken.includes(u.fields.name.toLowerCase()))?.fields
      .name ?? null
  );
}

const counted = z.array(z.object({ n: z.number().int() })).length(1);

/**
 * The whole plan in 8 set-based statements (one per table, not one per row), with the same rows the
 * 17.3 writer makes: universities and programs at version 1 with the editor, program ids from
 * programIdBase/freeProgramId, departments linked by name any case (created when new) with the
 * import's id scheme, fields, and one history row per created record (before = NULL, after = the
 * 17.4 snapshot). Programs start unconfirmed.
 * shortcut: a department or program id created by another save at the same moment makes a unique key
 * fail and the whole upload returns WRITE_FAILED; staff retry by hand.
 */
async function writePlan(run: RunSql, plan: ImportPlan, userId: number) {
  // 1. Names already taken (any case), checked inside the transaction.
  const lowered = plan.map((u) => u.fields.name.toLowerCase());
  const taken = textList(
    await run(sql`SELECT lower(university_name) AS name FROM universities
      WHERE lower(university_name) = ANY(${lowered}::text[])`),
    "name",
  );
  const clash = plan.find((u) => taken.includes(u.fields.name.toLowerCase()));
  if (clash) throw new Abort({ error: "NAME_EXISTS", name: clash.fields.name });

  // 2. Universities and their history rows.
  const col = <T>(pick: (u: ImportPlan[number]) => T) => plan.map(pick);
  const savedUniversities = z
    .array(z.object({ id: z.string(), name: z.string() }))
    .parse(
      await run(sql`
        WITH saved AS (
          INSERT INTO universities (university_name, name_ko, city, region, ownership,
            regional_visa_university, version, updated_by, updated_at)
          SELECT name, name_ko, city, region, ownership, regional_visa, 1, ${userId}::int, now()
          FROM unnest(${col((u) => u.fields.name)}::text[], ${col((u) => u.fields.nameKo)}::text[],
            ${col((u) => u.fields.city)}::text[], ${col((u) => u.fields.region)}::text[],
            ${col((u) => u.fields.ownership)}::text[], ${col((u) => u.fields.regionalVisa)}::boolean[])
            AS t(name, name_ko, city, region, ownership, regional_visa)
          RETURNING *
        ), history AS (
          INSERT INTO university_histories (university_id, before, after, changed_by)
          SELECT s.id, NULL::jsonb, ${universitySnapshot("s")}, ${userId}::int FROM saved s
        )
        SELECT id::text, university_name::text AS name FROM saved`),
    );
  const universityId = new Map(savedUniversities.map((u) => [u.name, u.id]));

  // 3. Program ids: one read of the ids in use, then the first free one per program.
  const programs = plan.flatMap((u) =>
    u.programs.map((p) => ({
      ...p,
      universityId: universityId.get(u.fields.name) ?? "",
      base: programIdBase(u.fields.name, p.routeId, p.name),
    })),
  );
  if (programs.some((p) => p.universityId === ""))
    throw new Abort({ error: "WRITE_FAILED" });
  const patterns = [...new Set(programs.map((p) => `${p.base}%`))];
  const usedIds = new Set(
    textList(
      await run(sql`SELECT id FROM programs WHERE id LIKE ANY(${patterns}::text[])
        UNION SELECT id FROM university_programs WHERE id LIKE ANY(${patterns}::text[])`),
      "id",
    ),
  );
  const ids = programs.map((p) => {
    const id = freeProgramId(p.base, usedIds);
    usedIds.add(id);
    return id;
  });

  if (programs.length) {
    // 4. Programs (names, then offerings with length and seats).
    const pcol = <T>(pick: (p: (typeof programs)[number]) => T) =>
      programs.map(pick);
    await run(sql`
      WITH input AS (
        SELECT * FROM unnest(${ids}::text[], ${pcol((p) => p.universityId)}::text[],
          ${pcol((p) => p.name)}::text[], ${pcol((p) => p.routeId)}::text[], ${pcol((p) => p.visaId)}::text[],
          ${pcol((p) => p.degree)}::text[], ${pcol((p) => p.topikRequirement)}::text[],
          ${pcol((p) => p.minTopik)}::numeric[], ${pcol((p) => p.bankProofKrw)}::bigint[],
          ${pcol((p) => p.tuitionKrw)}::bigint[], ${pcol((p) => p.applicationFeeKrw)}::bigint[],
          ${pcol((p) => p.deadline)}::date[], ${pcol((p) => p.rounds)}::text[], ${pcol((p) => p.selection)}::text[],
          ${pcol((p) => p.source)}::text[], ${pcol((p) => p.note)}::text[], ${pcol((p) => p.length)}::text[],
          ${pcol((p) => p.seats)}::int[])
          AS t(id, university_id, name, route_id, visa_id, degree, topik_requirement, min_topik,
            bank_proof_krw, tuition_krw, application_fee_krw, application_deadline, application_rounds,
            selection, source, note, length, seats)
      ), named AS (
        INSERT INTO programs (id, name) SELECT id, name FROM input RETURNING id
      )
      INSERT INTO university_programs (id, university_id, program_id, route_id, visa_id, degree,
        topik_requirement, min_topik, bank_proof_krw, tuition_krw, application_fee_krw,
        application_deadline, application_rounds, selection, source, note, confirmed, checked_at,
        length, seats, version, updated_by, updated_at)
      SELECT i.id, i.university_id::bigint, n.id, i.route_id, i.visa_id, i.degree, i.topik_requirement,
        i.min_topik, i.bank_proof_krw, i.tuition_krw, i.application_fee_krw, i.application_deadline,
        i.application_rounds, i.selection, i.source, i.note, false, NULL, i.length, i.seats,
        1, ${userId}::int, now()
      FROM input i JOIN named n ON n.id = i.id`);

    // 5. Departments not in the table yet (any case; the first spelling in the file).
    const departmentNames = new Map<string, string>();
    for (const p of programs)
      for (const name of p.departments)
        if (!departmentNames.has(name.toLowerCase()))
          departmentNames.set(name.toLowerCase(), name);
    // 26.5: a random id, not one from the name: a renamed department keeps its old name's id.
    await run(sql`
      INSERT INTO departments (id, name)
      SELECT 'dep-' || left(md5(gen_random_uuid()::text), 16), w.name
      FROM unnest(${[...departmentNames.values()]}::text[]) AS w(name)
      WHERE NOT EXISTS (SELECT 1 FROM departments d WHERE lower(d.name) = lower(w.name))`);

    // 6. Department links (random ids); every pair must land.
    const linkPrograms = programs.flatMap((p, i) =>
      p.departments.map(() => ids[i]),
    );
    const linkNames = programs.flatMap((p) => p.departments);
    const links = counted.parse(
      await run(sql`
        WITH linked AS (
          INSERT INTO university_program_departments (id, university_program_id, department_id)
          -- 26.5: a random id, not one from the name; only the (offering, department) pair conflicts.
          SELECT 'upd-' || left(md5(gen_random_uuid()::text), 16), w.program_id, d.id
          FROM unnest(${linkPrograms}::text[], ${linkNames}::text[]) AS w(program_id, name)
            CROSS JOIN LATERAL (SELECT d.id, d.name FROM departments d
              WHERE lower(d.name) = lower(w.name) ORDER BY d.name = w.name DESC, d.id LIMIT 1) d
          ON CONFLICT (university_program_id, department_id) DO NOTHING
          RETURNING 1
        )
        SELECT count(*)::int AS n FROM linked`),
    )[0].n;
    if (links !== linkNames.length) throw new Abort({ error: "WRITE_FAILED" });

    // 7. Fields; every code must exist.
    const fieldPrograms = programs.flatMap((p, i) =>
      p.fields.map(() => ids[i]),
    );
    const fieldCodes = programs.flatMap((p) => p.fields);
    const fielded = counted.parse(
      await run(sql`
        WITH fielded AS (
          INSERT INTO university_program_fields (university_program_id, field_id)
          SELECT w.program_id, f.id
          FROM unnest(${fieldPrograms}::text[], ${fieldCodes}::text[]) AS w(program_id, code)
            JOIN fields f ON f.field = w.code
          RETURNING 1
        )
        SELECT count(*)::int AS n FROM fielded`),
    )[0].n;
    if (fielded !== fieldCodes.length)
      throw new Abort({ error: "WRITE_FAILED" });

    // 8. One history row per program, from the rows as now stored.
    await run(sql`
      INSERT INTO university_histories (university_id, university_program_id, before, after, changed_by)
      SELECT s.university_id, s.id, NULL::jsonb, ${programSnapshot("s", storedProgram("s"))}, ${userId}::int
      FROM university_programs s WHERE s.id = ANY(${ids}::text[])
      ORDER BY array_position(${ids}::text[], s.id)`);
  }
  return { universities: plan.length, programs: programs.length };
}

export const dbImportStore = createImportStore({
  run: runDb,
  // About 8 statements whatever the size; the margin covers a slow connection.
  transaction: (work) =>
    db.$transaction((tx) => work((query) => tx.$queryRaw<unknown[]>(query)), {
      maxWait: 10_000,
      timeout: 60_000,
    }),
});

/** The Map stage shows a short sample per column. */
const SAMPLE_MAX = 100;

type FileResult = { ok: true; sheet: ImportSheet } | ImportFailure;

async function readFile(formData: FormData): Promise<FileResult> {
  const file = formData.get("file");
  // A form entry is a File or text.
  if (file === null || typeof file === "string")
    return { ok: false, error: "FILE_MISSING" };
  if (file.size > IMPORT_MAX_BYTES)
    return { ok: false, error: "FILE_TOO_LARGE" };
  const read = await readImportFile(
    file.name,
    new Uint8Array(await file.arrayBuffer()),
  );
  if (!read.ok) return read;
  if (read.sheet.rows.length > IMPORT_MAX_ROWS)
    return { ok: false, error: "TOO_MANY_ROWS" };
  return read;
}

type Checked = ({ ok: true } & ReturnType<typeof checkImport>) | ImportFailure;

async function check(formData: FormData, store: ImportStore): Promise<Checked> {
  const file = await readFile(formData);
  if (!file.ok) return file;
  const raw = formData.get("mapping");
  let value: unknown;
  try {
    value = typeof raw === "string" ? JSON.parse(raw) : undefined;
  } catch {
    value = undefined;
  }
  const mapping = checkMapping(value, file.sheet.headers.length);
  if (!mapping.ok) return mapping;
  return {
    ok: true,
    ...checkImport(
      file.sheet,
      mapping.mapping,
      await store.lookups(universityNames(file.sheet, mapping.mapping)),
    ),
  };
}

/** The 17.5 Server Actions' logic; actions.ts binds requireStaff, the store and the log. */
export function createImportActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  store: ImportStore;
  log: (line: string) => void;
}) {
  return {
    /** The Map stage: headers, a sample value and our guess per column. Reads no database. */
    async readColumns(formData: FormData): Promise<ImportColumnsResult> {
      await deps.requireStaff();
      const file = await readFile(formData);
      if (!file.ok) return file;
      const { headers, rows } = file.sheet;
      const guesses = guessMapping(headers);
      return {
        ok: true,
        rowCount: rows.length,
        columns: headers.map((header, i) => {
          const cell = rows.find(
            ({ cells }) => String(cells[i] ?? "").trim() !== "",
          )?.cells[i];
          const sample = Array.isArray(cell) ? cell.join("; ") : (cell ?? "");
          return {
            header: header.slice(0, SAMPLE_MAX),
            sample:
              sample.length > SAMPLE_MAX
                ? `${sample.slice(0, SAMPLE_MAX)}…`
                : sample,
            guess: guesses[i],
          };
        }),
      };
    },

    /** File + mapping → the preview. Writes nothing. */
    async preview(formData: FormData): Promise<PreviewUniversityImportResult> {
      await deps.requireStaff();
      const checked = await check(formData, deps.store);
      if (!checked.ok) return checked;
      return { ok: true, ...checked.preview };
    },

    /** Checks the same file and mapping again, then writes all of it or nothing. */
    async importUniversities(
      formData: FormData,
    ): Promise<ImportUniversitiesResult> {
      const { userId } = await deps.requireStaff();
      const checked = await check(formData, deps.store);
      if (!checked.ok) return checked;
      if (checked.preview.counts.errors > 0)
        return { ok: false, error: "HAS_ERRORS", preview: checked.preview };
      const saved = await deps.store.write(checked.plan, userId);
      if ("error" in saved) return { ok: false, ...saved };
      // The writer stored one history row per record; this line is the operational log.
      deps.log(
        `catalog.university_import actor=${userId} universities=${saved.universities} programs=${saved.programs}`,
      );
      return { ok: true, ...saved };
    },
  };
}

// ---- export ----

const amount = z
  .string()
  .nullable()
  .transform((value) => (value === null ? null : Number(value)));
const exportUniversityRow = z.object({
  id: z.string(),
  name: z.string(),
  nameKo: z.string().nullable(),
  city: z.string().nullable(),
  region: z.string().nullable(),
  ownership: z.string().nullable(),
  regionalVisa: z.boolean(),
});
const exportProgramRow = z.object({
  universityId: z.string(),
  name: z.string(),
  routeId: z.string().nullable(),
  visa: z.string().nullable(),
  degree: z.string().nullable(),
  departments: z.array(z.string()),
  fields: z.array(z.string()),
  topikRequirement: z.string().nullable(),
  minTopik: amount,
  bankProofKrw: amount,
  tuitionKrw: amount,
  applicationFeeKrw: amount,
  deadline: z.string().nullable(),
  rounds: z.string().nullable(),
  selection: z.string().nullable(),
  length: z.string().nullable(),
  seats: z.number().int().nullable(),
  source: z.string().nullable(),
  note: z.string().nullable(),
});

/** Every university (A to Z) with its live programs (route order, then name); retired ones left out. */
export async function readExportCatalog(
  run: RunSql = runDb,
): Promise<ExportUniversity[]> {
  const [universities, programs] = await Promise.all([
    run(sql`
      SELECT u.id::text, u.university_name::text AS name, u.name_ko AS "nameKo", u.city, u.region,
        u.ownership, coalesce(u.regional_visa_university, false) AS "regionalVisa"
      FROM universities u ORDER BY lower(u.university_name), u.id`),
    run(sql`
      SELECT p.university_id::text AS "universityId", n.name::text AS name, p.route_id AS "routeId",
        v.code::text AS visa, p.degree,
        ARRAY(SELECT d.name::text FROM university_program_departments pd
          JOIN departments d ON d.id = pd.department_id WHERE pd.university_program_id = p.id
          ORDER BY d.name) AS departments,
        ARRAY(SELECT f.field::text FROM university_program_fields pf
          JOIN fields f ON f.id = pf.field_id WHERE pf.university_program_id = p.id
          ORDER BY f.field) AS fields,
        p.topik_requirement AS "topikRequirement", p.min_topik::text AS "minTopik",
        p.bank_proof_krw::text AS "bankProofKrw", p.tuition_krw::text AS "tuitionKrw",
        p.application_fee_krw::text AS "applicationFeeKrw", p.application_deadline::text AS deadline,
        p.application_rounds AS rounds, p.selection, p.length, p.seats, p.source, p.note
      FROM university_programs p JOIN programs n ON n.id = p.program_id
        LEFT JOIN visas v ON v.id = p.visa_id LEFT JOIN routes r ON r.id = p.route_id
      WHERE p.retired_at IS NULL
      ORDER BY r.sort_order NULLS LAST, lower(n.name), p.id`),
  ]);
  const byUniversity = new Map<string, ExportUniversity["programs"]>();
  for (const { universityId, ...program } of z
    .array(exportProgramRow)
    .parse(programs)) {
    const list = byUniversity.get(universityId) ?? [];
    list.push(program);
    byUniversity.set(universityId, list);
  }
  return z
    .array(exportUniversityRow)
    .parse(universities)
    .map(({ id, ...university }) => ({
      ...university,
      programs: byUniversity.get(id) ?? [],
    }));
}

/** Visa codes in the live visas table (the example files use one). */
export async function listVisaCodes(run: RunSql = runDb): Promise<string[]> {
  return textList(
    await run(sql`SELECT code::text FROM visas ORDER BY code`),
    "code",
  );
}
