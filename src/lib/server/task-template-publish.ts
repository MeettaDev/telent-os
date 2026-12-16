import "server-only";
import { z } from "zod";
import {
  changeSummary,
  publishProblems,
} from "@/features/task-templates/publish";
import type {
  History,
  PublishCheck,
  RevisionPage,
} from "@/features/task-templates/schemas";
import {
  publishDraftInputSchema,
  stageHosts,
  templateTreeSchema,
  type PublishDraftInput,
  type PublishResult,
  type TemplateTree,
} from "@/features/task-templates/tree-schema";
import { dbTransact, runDb, type RunSql, type Transact } from "./sql";
import { isUniqueViolation, prop } from "./pg-errors";
import { Prisma } from "./generated/prisma/client";
import {
  dbCatalog,
  readCatalog,
  type CatalogReader,
} from "./task-template-applies";
import type { DraftWriter } from "./task-template-draft";
import { buildStages } from "./task-templates";

// 18.5 publish and history. Publishing turns the shared draft into the next revision and
// rewrites the four live template tables from it, in one transaction under the template's
// advisory lock. Reads leave the role check to callers (staffJson); the action checks first.

const sql = Prisma.sql;

export type PublishStore = CatalogReader & {
  /** Every published revision, oldest first, with its publisher's name (null = seeded). */
  published(): Promise<unknown[]>;
  /** The draft at `version` becomes revision master + 1; STALE_VERSION when either moved. */
  publish(input: {
    version: number;
    expectedRevision: number;
    userId: number;
    /** 35.5: stage key → host (tasks_template.stage); a staff key is also stored as stage_key. */
    hosts: Record<string, string>;
  }): Promise<number | "STALE_VERSION">;
};

const STALE = Symbol("stale");

/** Lock timeout (55P03), statement or transaction timeout (57014), Prisma's transaction timeout (P2028). */
const isTimeout = (error: unknown) =>
  ["55P03", "57014", "P2028"].some(
    (code) =>
      prop(error, "code") === code ||
      prop(
        prop(prop(prop(error, "meta"), "driverAdapterError"), "cause"),
        "originalCode",
      ) === code,
  );

/** The store on any SQL runner and transaction (the database, or PGlite in a check). */
export function createPublishStore(
  run: RunSql,
  transact: Transact,
  catalog: CatalogReader["catalog"],
): PublishStore {
  return {
    catalog,
    published: () =>
      run(sql`
        SELECT r.revision, r.tree, r.published_at AS "publishedAt",
          u.name::text AS "publishedByName"
        FROM task_template_revisions r LEFT JOIN users u ON u.id = r.published_by
        WHERE r.revision IS NOT NULL ORDER BY r.revision`),
    async publish({ version, expectedRevision, userId, hosts }) {
      const revisionRow = z.array(z.object({ revision: z.number().int() }));
      try {
        return await transact(async (tx) => {
          await tx(
            sql`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext('meetta-task-template'))) l`,
          );
          const [master] = revisionRow.parse(
            await tx(sql`
              UPDATE task_template_master SET revision = revision + 1, updated_at = now()
              WHERE id = 1 AND revision = ${expectedRevision}::int RETURNING revision`),
          );
          if (!master) throw STALE;
          const next = master.revision;
          const [draft] = revisionRow.parse(
            await tx(sql`
              UPDATE task_template_revisions
              SET revision = ${next}::int, published_by = ${userId}::int, published_at = now(),
                tree = jsonb_set(tree, '{revision}', to_jsonb(${next}::int))
              WHERE revision IS NULL AND version = ${version}::int RETURNING revision`),
          );
          if (!draft) throw STALE;
          // Nothing else references these tables; delete children first, insert parents first.
          await tx(sql`DELETE FROM task_papers_template`);
          await tx(sql`DELETE FROM task_steps_template`);
          await tx(sql`DELETE FROM tasks_template`);
          const from = sql`FROM task_template_revisions r,
            jsonb_array_elements(r.tree->'tasks') t`;
          await tx(sql`
            INSERT INTO tasks_template (task_key, stage, stage_key, sort_order, actor, completion,
              required, content, config, prerequisites)
            SELECT t->>'key', (${JSON.stringify(hosts)}::jsonb->>(t->>'stage'))::journey_stage,
              CASE WHEN t->>'stage' LIKE 'stage-%' THEN t->>'stage' END, (t->>'sortOrder')::int,
              (t->>'actor')::workflow_actor, (t->>'completion')::completion_mode,
              (t->>'required')::boolean, t->'content', t->'config', t->'prerequisites'
            ${from} WHERE r.revision = ${next}::int`);
          await tx(sql`
            INSERT INTO task_steps_template (step_key, task_key, parent_step_key, kind,
              sort_order, actor, completion, required, content, config, prerequisites,
              applicability)
            SELECT s->>'key', t->>'key', s->>'parentKey', (s->>'kind')::workflow_kind,
              (s->>'sortOrder')::int, (s->>'actor')::workflow_actor,
              (s->>'completion')::completion_mode, (s->>'required')::boolean,
              s->'content', s->'config', s->'prerequisites', s->'applicability'
            ${from}, jsonb_array_elements(t->'steps') s WHERE r.revision = ${next}::int`);
          await tx(sql`
            INSERT INTO task_papers_template (step_key, paper_code, requirement, config,
              applicability)
            SELECT s->>'key', p->>'code', (p->>'requirement')::paper_requirement,
              p->'config', p->'applicability'
            ${from}, jsonb_array_elements(t->'steps') s, jsonb_array_elements(s->'papers') p
            WHERE r.revision = ${next}::int`);
          return next;
        });
      } catch (error) {
        // A concurrent publish took the revision, or the lock wait timed out: a conflict.
        if (error === STALE || isUniqueViolation(error) || isTimeout(error))
          return "STALE_VERSION";
        throw error;
      }
    },
  };
}

export const dbPublishStore = createPublishStore(
  runDb,
  dbTransact,
  dbCatalog.catalog,
);

const publishedRow = z.object({
  revision: z.number().int(),
  tree: z.unknown().transform((tree) => templateTreeSchema.parse(tree)),
  publishedAt: z.date(),
  publishedByName: z.string().nullable(),
});

// shortcut: loads every published tree (history, keys, base); fine for tens of revisions,
// store change counts and keys per revision when history grows past ~50.
async function loadPublished(store: PublishStore) {
  return z.array(publishedRow).parse(await store.published());
}

/** The problems that block this tree, against the published revisions and the live catalog. */
async function problemsFor(
  tree: TemplateTree,
  store: PublishStore,
  writer: Pick<DraftWriter, "publishedKeys">,
  published: z.infer<typeof publishedRow>[],
  /** Tests pass a short list; PROTECTED_KEYS otherwise. */
  protectedKeys?: readonly string[],
) {
  const steps = tree.tasks.flatMap((task) => task.steps);
  const find = await readCatalog(
    store,
    steps.flatMap((step) => [
      ...step.applicability,
      ...step.papers.flatMap((paper) => paper.applicability),
    ]),
  );
  return publishProblems(tree, {
    base: published.find((row) => row.revision === tree.revision)?.tree ?? null,
    publishedKeys: new Set(await writer.publishedKeys()),
    catalog: find,
    protectedKeys,
  });
}

/** The publish dialog's model; null without a draft. A corrupt stored draft is a 500. */
export async function getPublishCheck(
  writer: Pick<DraftWriter, "draft" | "publishedKeys">,
  store: PublishStore = dbPublishStore,
  protectedKeys?: readonly string[],
): Promise<PublishCheck | null> {
  const draft = await writer.draft();
  if (!draft) return null;
  const tree = templateTreeSchema.parse(draft.tree);
  const published = await loadPublished(store);
  const live = published.at(-1);
  if (!live) return null;
  return {
    version: draft.version,
    liveRevision: live.revision,
    problems: await problemsFor(tree, store, writer, published, protectedKeys),
    changes: changeSummary(live.tree, tree),
  };
}

/** Every published revision, newest first, with its change count against the one before. */
export async function getHistory(
  store: PublishStore = dbPublishStore,
): Promise<History> {
  const published = await loadPublished(store);
  return {
    revisions: published
      .map((row, i) => ({
        revision: row.revision,
        publishedAt: row.publishedAt.toISOString(),
        publishedByName: row.publishedByName,
        changes:
          i === 0 ? 0 : changeSummary(published[i - 1].tree, row.tree).length,
      }))
      .reverse(),
  };
}

/** One published revision read-only, in the master page's layout; null for an unknown number. */
export async function getRevisionPage(
  revision: string,
  store: PublishStore = dbPublishStore,
): Promise<RevisionPage | null> {
  if (!/^[1-9]\d{0,8}$/.test(revision)) return null;
  const published = await loadPublished(store);
  const row = published.find((r) => r.revision === Number(revision));
  if (!row) return null;
  return {
    revision: row.revision,
    publishedAt: row.publishedAt.toISOString(),
    stages: await buildStages(store, row.tree),
  };
}

/** The 18.5 publish action's logic; actions.ts binds requireStaff, the writer, the store and the log. */
export function createPublishActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  writer: Pick<DraftWriter, "draft" | "publishedKeys">;
  store: PublishStore;
  log: (line: string) => void;
  protectedKeys?: readonly string[];
}) {
  return {
    /** Recomputes the problems on the server; a retry after success meets NO_DRAFT. */
    async publishDraft(input: PublishDraftInput): Promise<PublishResult> {
      const { userId } = await deps.requireStaff();
      const parsed = publishDraftInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const { version } = parsed.data;
      const draft = await deps.writer.draft();
      if (!draft) return { ok: false, error: "NO_DRAFT" };
      if (draft.version !== version)
        return { ok: false, error: "STALE_VERSION" };
      const tree = templateTreeSchema.safeParse(draft.tree);
      if (!tree.success) return { ok: false, error: "INVALID" };
      const published = await loadPublished(deps.store);
      const problems = await problemsFor(
        tree.data,
        deps.store,
        deps.writer,
        published,
        deps.protectedKeys,
      );
      if (problems.length > 0)
        return {
          ok: false,
          error: "PUBLISH_BLOCKED",
          problems: problems.length,
        };
      const live = published.at(-1);
      if (!live) return { ok: false, error: "STALE_VERSION" };
      // The revision the checks ran against: a master that moved since is a conflict.
      const revision = await deps.store.publish({
        version,
        expectedRevision: live.revision,
        userId,
        // The draft at `version` is the tree checked here; the publish refuses any other version.
        hosts: stageHosts(tree.data),
      });
      if (revision === "STALE_VERSION")
        return {
          ok: false,
          error: (await deps.writer.draft()) ? "STALE_VERSION" : "NO_DRAFT",
        };
      deps.log(
        `task_template.publish actor=${userId} version=${version} revision=${revision}`,
      );
      return { ok: true, revision };
    },
  };
}
