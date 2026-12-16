import "server-only";
import { z } from "zod";
import {
  addItemInputSchema,
  addPaperInputSchema,
  addSubItemInputSchema,
  deleteNodeInputSchema,
  deletePaperInputSchema,
  discardDraftInputSchema,
  moveNodeInputSchema,
  moveToStageInputSchema,
  addStageInputSchema,
  deleteStageInputSchema,
  moveStageInputSchema,
  updateStageInputSchema,
  movePaperInputSchema,
  saveTextInputSchema,
  setAppliesInputSchema,
  setPaperAppliesInputSchema,
  startDraftInputSchema,
  templateTreeSchema,
  updatePaperInputSchema,
  withinLimits,
  type AddItemInput,
  type AddNodeResult,
  type AddPaperInput,
  type AddPaperResult,
  type AddSubItemInput,
  type DeleteNodeInput,
  type DeletePaperInput,
  type DiscardDraftInput,
  type DiscardDraftResult,
  type DraftError,
  type DraftResult,
  type Filter,
  type MoveNodeInput,
  type MoveToStageInput,
  type MoveToStageResult,
  type AddStageInput,
  type DeleteStageInput,
  type MoveStageInput,
  type UpdateStageInput,
  type MovePaperInput,
  type NodeTarget,
  type SaveTextInput,
  type SetAppliesInput,
  type SetPaperAppliesInput,
  type StartDraftInput,
  type StartDraftResult,
  type TemplateTree,
  type UpdatePaperInput,
} from "@/features/task-templates/tree-schema";
import * as edits from "./task-template-edits";
import { appliesValid, type CatalogReader } from "./task-template-applies";
import { oneRow, runDb, type RunSql } from "./catalog-history";
import { Prisma } from "./generated/prisma/client";
import { isCheckViolation } from "./pg-errors";

const sql = Prisma.sql;
/**
 * Draft versions come from the table's own id sequence, which never goes back (not even when a
 * draft is deleted): every version is issued once, so a client holding a discarded draft's
 * version can never match a later draft. Within one draft they still only grow.
 */
const nextVersion = sql`nextval(pg_get_serial_sequence('task_template_revisions', 'id'))::int`;

// The 18.2 shared draft: the task_template_revisions row with no revision (meetta-v3 owns the table).
// Published rows are never written here (a trigger also refuses it). Staff check first, codes only.

export type DraftWriter = {
  /**
   * Copies the latest published tree into a new draft unless one exists. NOT_FOUND: nothing
   * published; STALE_VERSION: a draft appeared and vanished again while starting.
   */
  start(
    userId: number,
    /** 18.5: copy this revision instead of the latest (NOT_FOUND if it doesn't exist). */
    fromRevision?: number,
  ): Promise<
    { version: number; created: boolean } | "NOT_FOUND" | "STALE_VERSION"
  >;
  draft(): Promise<{ tree: unknown; version: number } | null>;
  /** Only at expectedVersion; issues a new, higher version and records the editor. */
  saveTree(input: {
    expectedVersion: number;
    tree: TemplateTree;
    userId: number;
  }): Promise<{ version: number } | "STALE_VERSION" | "NO_DRAFT" | "INVALID">;
  discard(
    expectedVersion: number,
  ): Promise<"DELETED" | "STALE_VERSION" | "NO_DRAFT">;
  /** 18.5: overwrites the draft's tree with a published revision's, at expectedVersion. */
  replace(input: {
    fromRevision: number;
    expectedVersion: number;
    userId: number;
  }): Promise<{ version: number } | "STALE_VERSION" | "NO_DRAFT" | "NOT_FOUND">;
  /** 18.5: every key any published revision used (treeKeys format: task, step, "<step>/<code>"). */
  publishedKeys(): Promise<string[]>;
};

const versionRow = z.object({ version: z.number().int().nullable() });
const startRow = versionRow.extend({ published: z.boolean() });
const outcomeRow = z.object({ done: z.boolean(), found: z.boolean() });
const savedRow = z.object({
  version: z.number().int().nullable(),
  found: z.boolean(),
});

/** The draft writer on any SQL runner (the database, or PGlite in a check). */
export function createDraftWriter(run: RunSql): DraftWriter {
  const draftVersion = async () =>
    z
      .array(versionRow)
      .parse(
        await run(
          sql`SELECT version FROM task_template_revisions WHERE revision IS NULL`,
        ),
      )[0]?.version ?? null;
  return {
    async start(userId, fromRevision) {
      const source = sql`COALESCE(${fromRevision ?? null}::int,
        (SELECT max(revision) FROM task_template_revisions))`;
      // Two tries: a concurrent start can win the one-draft index and be discarded before we read it.
      for (let attempt = 0; attempt < 2; attempt++) {
        // The one-draft unique index turns a concurrent second start into DO NOTHING.
        const row = oneRow(
          startRow,
          await run(sql`
            WITH ins AS (
              INSERT INTO task_template_revisions (tree, updated_by, version)
              SELECT tree, ${userId}::int,
                ${nextVersion}
              FROM task_template_revisions
              WHERE revision = ${source}
              ON CONFLICT DO NOTHING
              RETURNING version)
            SELECT (SELECT version FROM ins) AS version,
              EXISTS (SELECT 1 FROM task_template_revisions WHERE revision = ${source}) AS published`),
        );
        if (row.version !== null)
          return { version: row.version, created: true };
        if (!row.published) return "NOT_FOUND";
        // Read after the statement: a draft committed concurrently is visible now.
        const existing = await draftVersion();
        if (existing !== null) return { version: existing, created: false };
      }
      return "STALE_VERSION";
    },
    async draft() {
      const [row] = z
        .array(z.object({ tree: z.unknown(), version: z.number().int() }))
        .parse(
          await run(
            sql`SELECT tree, version FROM task_template_revisions WHERE revision IS NULL`,
          ),
        );
      return row ?? null;
    },
    async saveTree({ expectedVersion, tree, userId }) {
      // The tree goes in as text, cast once: a jsonb parameter would be JSON-encoded again.
      const rows = await run(sql`
          WITH updated AS (
            UPDATE task_template_revisions
            SET tree = ${JSON.stringify(tree)}::text::jsonb, version = ${nextVersion},
              updated_by = ${userId}::int, updated_at = now()
            WHERE revision IS NULL AND version = ${expectedVersion}::int
            RETURNING version)
          SELECT (SELECT version FROM updated) AS version,
            EXISTS (SELECT 1 FROM task_template_revisions WHERE revision IS NULL) AS found`).catch(
        (error: unknown) => {
          // The table's CHECKs (tree object, 1 MB) refuse it: a code, never the Postgres message.
          if (isCheckViolation(error)) return null;
          throw error;
        },
      );
      if (rows === null) return "INVALID";
      const row = oneRow(savedRow, rows);
      if (row.version !== null) return { version: row.version };
      return row.found ? "STALE_VERSION" : "NO_DRAFT";
    },
    async replace({ fromRevision, expectedVersion, userId }) {
      const row = oneRow(
        z.object({
          version: z.number().int().nullable(),
          found: z.boolean(),
          source: z.boolean(),
        }),
        await run(sql`
          WITH src AS (
            SELECT tree FROM task_template_revisions WHERE revision = ${fromRevision}::int),
          updated AS (
            UPDATE task_template_revisions
            SET tree = (SELECT tree FROM src), version = ${nextVersion},
              updated_by = ${userId}::int, updated_at = now()
            WHERE revision IS NULL AND version = ${expectedVersion}::int
              AND EXISTS (SELECT 1 FROM src)
            RETURNING version)
          SELECT (SELECT version FROM updated) AS version,
            EXISTS (SELECT 1 FROM task_template_revisions WHERE revision IS NULL) AS found,
            EXISTS (SELECT 1 FROM src) AS source`),
      );
      if (row.version !== null) return { version: row.version };
      if (!row.source) return "NOT_FOUND";
      return row.found ? "STALE_VERSION" : "NO_DRAFT";
    },
    async publishedKeys() {
      const rows = z.array(z.object({ key: z.string() })).parse(
        await run(sql`
          SELECT DISTINCT k.key FROM task_template_revisions r,
            jsonb_array_elements(r.tree->'tasks') t,
            LATERAL (
              SELECT t->>'key' AS key
              UNION ALL SELECT s->>'key' FROM jsonb_array_elements(t->'steps') s
              UNION ALL SELECT (s->>'key') || '/' || (p->>'code')
                FROM jsonb_array_elements(t->'steps') s, jsonb_array_elements(s->'papers') p
            ) k
          WHERE r.revision IS NOT NULL
          -- 35.5: staff stage keys too, so a new stage never takes a key an earlier revision used.
          UNION
          SELECT s->>'key' FROM task_template_revisions r, jsonb_array_elements(r.tree->'stages') s
          WHERE r.revision IS NOT NULL AND s->>'key' LIKE 'stage-%'`),
      );
      return rows.map((row) => row.key);
    },
    async discard(expectedVersion) {
      const row = oneRow(
        outcomeRow,
        await run(sql`
          WITH deleted AS (
            DELETE FROM task_template_revisions
            WHERE revision IS NULL AND version = ${expectedVersion}::int
            RETURNING id)
          SELECT EXISTS (SELECT 1 FROM deleted) AS done,
            EXISTS (SELECT 1 FROM task_template_revisions WHERE revision IS NULL) AS found`),
      );
      if (row.done) return "DELETED";
      return row.found ? "STALE_VERSION" : "NO_DRAFT";
    },
  };
}

export const dbDraftWriter: DraftWriter = createDraftWriter(runDb);

/** The 18.2 Server Actions' logic; actions.ts binds requireStaff, dbDraftWriter and the log. */
export function createTemplateDraftActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  writer: DraftWriter;
  /** The live catalog: Applies-to ids must exist and be active. */
  catalog: CatalogReader;
  log: (line: string) => void;
}) {
  /**
   * Loads the draft at `version`, applies one tree edit to it, re-validates the whole tree
   * (strict schema and size caps) and saves it at that version. A retry of the same call
   * meets STALE_VERSION, so an add never happens twice.
   */
  async function edit<T extends object>(
    version: number,
    userId: number,
    change: (tree: TemplateTree) => T | DraftError | Promise<T | DraftError>,
  ): Promise<
    ({ ok: true; version: number } & T) | { ok: false; error: DraftError }
  > {
    const draft = await deps.writer.draft();
    if (!draft) return { ok: false, error: "NO_DRAFT" };
    if (draft.version !== version) return { ok: false, error: "STALE_VERSION" };
    const stored = templateTreeSchema.safeParse(draft.tree);
    if (!stored.success) return { ok: false, error: "INVALID" };
    const result = await change(stored.data);
    if (typeof result === "string") return { ok: false, error: result };
    if (!withinLimits(stored.data)) return { ok: false, error: "TOO_LARGE" };
    const checked = templateTreeSchema.safeParse(stored.data);
    if (!checked.success) return { ok: false, error: "INVALID" };
    const saved = await deps.writer.saveTree({
      expectedVersion: version,
      tree: checked.data,
      userId,
    });
    if (typeof saved === "string") return { ok: false, error: saved };
    return { ok: true, version: saved.version, ...result };
  }

  /** Staff check first, then the input schema; logs one line after a save. */
  async function run<I extends { version: number }, T extends object>(
    name: string,
    schema: z.ZodType<I>,
    input: unknown,
    change: (
      tree: TemplateTree,
      input: I,
    ) => T | DraftError | Promise<T | DraftError>,
    detail: (input: I, result: T) => string,
    /** Applies-to conditions in the input, checked against the live catalog first. */
    appliesOf?: (input: I) => readonly Filter[],
  ) {
    const { userId } = await deps.requireStaff();
    const parsed = schema.safeParse(input);
    if (!parsed.success)
      return { ok: false as const, error: "INVALID" as const };
    const applies = appliesOf?.(parsed.data) ?? [];
    if (applies.length > 0 && !(await appliesValid(deps.catalog, applies)))
      return { ok: false as const, error: "INVALID" as const };
    const outcome = await edit(parsed.data.version, userId, (tree) =>
      change(tree, parsed.data),
    );
    if (outcome.ok)
      deps.log(
        `task_template.${name} actor=${userId} ${detail(parsed.data, outcome)} version=${outcome.version}`,
      );
    return outcome;
  }

  /** Keys earlier revisions published: new keys never reuse them (read after the staff check). */
  const published = async () => new Set(await deps.writer.publishedKeys());

  const node = ({ target }: { target: NodeTarget }) =>
    `task=${target.taskKey} step=${target.stepKey ?? "-"}`;
  const paper = ({ target }: { target: DeletePaperInput["target"] }) =>
    `task=${target.taskKey} step=${target.stepKey} paper=${target.code}`;

  return {
    async addItem(input: AddItemInput): Promise<AddNodeResult> {
      return run(
        "add_item",
        addItemInputSchema,
        input,
        async (tree, i) => edits.addItem(tree, i, await published()),
        (i, r) => `stage=${i.stage} id=${r.id}`,
        (i) => i.applies,
      );
    },
    async addSubItem(input: AddSubItemInput): Promise<AddNodeResult> {
      return run(
        "add_sub_item",
        addSubItemInputSchema,
        input,
        async (tree, i) => edits.addSubItem(tree, i, await published()),
        (i, r) => `item=${i.itemId} id=${r.id}`,
      );
    },
    async deleteNode(input: DeleteNodeInput): Promise<DraftResult> {
      return run(
        "delete_node",
        deleteNodeInputSchema,
        input,
        (tree, i) => edits.deleteNode(tree, i.target),
        (i) => `${node(i)}`,
      );
    },
    async moveNode(input: MoveNodeInput): Promise<DraftResult> {
      return run(
        "move_node",
        moveNodeInputSchema,
        input,
        edits.moveNode,
        (i) =>
          `${node(i)} ${"toIndex" in i ? `toIndex=${i.toIndex}` : `direction=${i.direction}`}`,
      );
    },
    /** 35.2: an item to the end of another stage; `id` is its page id there. */
    async moveToStage(input: MoveToStageInput): Promise<MoveToStageResult> {
      return run(
        "move_to_stage",
        moveToStageInputSchema,
        input,
        async (tree, i) => edits.moveToStage(tree, i, await published()),
        (i, r) => `${node(i)} stage=${i.stage} id=${r.id}`,
      );
    },
    // ---- 35.3 staff stages ----
    /** `id` is the new stage's key. */
    async addStage(input: AddStageInput): Promise<AddNodeResult> {
      return run(
        "add_stage",
        addStageInputSchema,
        input,
        async (tree, i) => edits.addStage(tree, i, await published()),
        (_i, r) => `stage=${r.id}`,
      );
    },
    async updateStage(input: UpdateStageInput): Promise<DraftResult> {
      return run(
        "update_stage",
        updateStageInputSchema,
        input,
        edits.updateStage,
        (i) => `stage=${i.stage}`,
      );
    },
    async deleteStage(input: DeleteStageInput): Promise<DraftResult> {
      return run(
        "delete_stage",
        deleteStageInputSchema,
        input,
        edits.deleteStage,
        (i) => `stage=${i.stage}`,
      );
    },
    async moveStage(input: MoveStageInput): Promise<DraftResult> {
      return run(
        "move_stage",
        moveStageInputSchema,
        input,
        edits.moveStage,
        (i) => `stage=${i.stage} toIndex=${i.toIndex}`,
      );
    },
    async addPaper(input: AddPaperInput): Promise<AddPaperResult> {
      return run(
        "add_paper",
        addPaperInputSchema,
        input,
        async (tree, i) => edits.addPaper(tree, i, await published()),
        (i, r) =>
          `task=${i.step.taskKey} step=${i.step.stepKey} paper=${r.code}`,
        (i) => i.applies,
      );
    },
    async updatePaper(input: UpdatePaperInput): Promise<DraftResult> {
      return run(
        "update_paper",
        updatePaperInputSchema,
        input,
        edits.updatePaper,
        (i) => `${paper(i)}`,
        (i) => i.applies ?? [],
      );
    },
    async deletePaper(input: DeletePaperInput): Promise<DraftResult> {
      return run(
        "delete_paper",
        deletePaperInputSchema,
        input,
        (tree, i) => edits.deletePaper(tree, i.target),
        (i) => `${paper(i)}`,
      );
    },
    async movePaper(input: MovePaperInput): Promise<DraftResult> {
      return run(
        "move_paper",
        movePaperInputSchema,
        input,
        edits.movePaper,
        (i) => `${paper(i)} direction=${i.direction}`,
      );
    },

    /** An item's conditions; a sub-item is INVALID (it follows its item). */
    async setApplies(input: SetAppliesInput): Promise<DraftResult> {
      return run(
        "set_applies",
        setAppliesInputSchema,
        input,
        edits.setApplies,
        (i) => `${node(i)} conditions=${i.applies.length}`,
        (i) => i.applies,
      );
    },
    async setPaperApplies(input: SetPaperAppliesInput): Promise<DraftResult> {
      return run(
        "set_paper_applies",
        setPaperAppliesInputSchema,
        input,
        edits.setPaperApplies,
        (i) => `${paper(i)} conditions=${i.applies.length}`,
        (i) => i.applies,
      );
    },

    /**
     * Idempotent without input: returns the existing draft's version when there is one.
     * 18.5: `fromRevision` copies that revision (DRAFT_EXISTS when a draft exists); with
     * `replace` and the draft's `version` it overwrites the draft's tree.
     */
    async startDraft(input?: StartDraftInput): Promise<StartDraftResult> {
      const { userId } = await deps.requireStaff();
      const parsed = startDraftInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      if (parsed.data && "replace" in parsed.data) {
        const { fromRevision, version } = parsed.data;
        const replaced = await deps.writer.replace({
          fromRevision,
          expectedVersion: version,
          userId,
        });
        if (typeof replaced === "string") return { ok: false, error: replaced };
        deps.log(
          `task_template.draft_replace actor=${userId} from=${fromRevision} version=${replaced.version}`,
        );
        return { ok: true, version: replaced.version, created: false };
      }
      const fromRevision = parsed.data?.fromRevision;
      const started = await deps.writer.start(userId, fromRevision);
      if (typeof started === "string") return { ok: false, error: started };
      if (fromRevision !== undefined && !started.created)
        return { ok: false, error: "DRAFT_EXISTS" };
      deps.log(
        `task_template.draft_start actor=${userId} version=${started.version} created=${started.created}`,
      );
      return { ok: true, ...started };
    },

    async discardDraft(input: DiscardDraftInput): Promise<DiscardDraftResult> {
      const { userId } = await deps.requireStaff();
      const parsed = discardDraftInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const outcome = await deps.writer.discard(parsed.data.version);
      if (outcome !== "DELETED") return { ok: false, error: outcome };
      deps.log(
        `task_template.draft_discard actor=${userId} version=${parsed.data.version}`,
      );
      return { ok: true };
    },

    /** A single-upload Documents item (one step) writes the task's and the step's text together. */
    async saveText(input: SaveTextInput): Promise<DraftResult> {
      return run("save_text", saveTextInputSchema, input, edits.saveText, (i) =>
        node(i),
      );
    },
  };
}

export type TemplateDraftActions = ReturnType<
  typeof createTemplateDraftActions
>;
