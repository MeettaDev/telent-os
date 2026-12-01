import "server-only";
import { z } from "zod";
import {
  discardDraftInputSchema,
  saveTextInputSchema,
  isSingleItem,
  placeholdersKept,
  templateTreeSchema,
  type Content,
  type DiscardDraftInput,
  type DiscardDraftResult,
  type DraftResult,
  type SaveTextInput,
  type StartDraftResult,
  type TemplateTree,
  type TextInput,
} from "@/features/task-templates/tree-schema";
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
    async start(userId) {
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
              WHERE revision = (SELECT max(revision) FROM task_template_revisions)
              ON CONFLICT DO NOTHING
              RETURNING version)
            SELECT (SELECT version FROM ins) AS version,
              EXISTS (SELECT 1 FROM task_template_revisions WHERE revision IS NOT NULL) AS published`),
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

// Myanmar may be empty in a draft; 18.5's publish must require it.
const toContent = ({ title, description, guidance }: TextInput): Content => ({
  title,
  ...(description && { description }),
  ...(guidance.length > 0 && { guidance }),
});

/** The 18.2 Server Actions' logic; actions.ts binds requireStaff, dbDraftWriter and the log. */
export function createTemplateDraftActions(deps: {
  requireStaff: () => Promise<{ userId: number }>;
  writer: DraftWriter;
  log: (line: string) => void;
}) {
  return {
    /** Idempotent: returns the existing draft's version when there is one. */
    async startDraft(): Promise<StartDraftResult> {
      const { userId } = await deps.requireStaff();
      const started = await deps.writer.start(userId);
      if (typeof started === "string") return { ok: false, error: started };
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
      const { userId } = await deps.requireStaff();
      const parsed = saveTextInputSchema.safeParse(input);
      if (!parsed.success) return { ok: false, error: "INVALID" };
      const { version, target, text } = parsed.data;
      const draft = await deps.writer.draft();
      if (!draft) return { ok: false, error: "NO_DRAFT" };
      if (draft.version !== version)
        return { ok: false, error: "STALE_VERSION" };
      const stored = templateTreeSchema.safeParse(draft.tree);
      if (!stored.success) return { ok: false, error: "INVALID" };
      const tree = stored.data;
      const task = tree.tasks.find((row) => row.key === target.taskKey);
      const step =
        target.stepKey === undefined
          ? undefined
          : task?.steps.find((row) => row.key === target.stepKey);
      if (!task || (target.stepKey !== undefined && !step))
        return { ok: false, error: "NOT_FOUND" };
      const single = isSingleItem(task);
      // A single item writes both texts, so it must keep the placeholders of both.
      const targets = single ? [task, task.steps[0]] : [step ?? task];
      if (!targets.every((node) => placeholdersKept(node.content, text)))
        return { ok: false, error: "INVALID" };
      const content = toContent(text);
      for (const node of targets) node.content = content;
      const checked = templateTreeSchema.safeParse(tree);
      if (!checked.success) return { ok: false, error: "INVALID" };
      const saved = await deps.writer.saveTree({
        expectedVersion: version,
        tree: checked.data,
        userId,
      });
      if (typeof saved === "string") return { ok: false, error: saved };
      deps.log(
        `task_template.save_text actor=${userId} task=${task.key} step=${target.stepKey ?? "-"} version=${saved.version}`,
      );
      return { ok: true, version: saved.version };
    },
  };
}

export type TemplateDraftActions = ReturnType<
  typeof createTemplateDraftActions
>;
