import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  templateTreeSchema,
  type SaveTextInput,
  type TemplateTree,
  type TextInput,
} from "@/features/task-templates/tree-schema";
import { sampleTree, text } from "@/features/task-templates/tree-test-utils";
import { createTestAuth, insertUser, signIn } from "./auth-test-utils";
import type { DraftWriter, TemplateDraftActions } from "./task-template-draft";

// The 18.2 draft action logic, bound to a real Better Auth session and an in-memory
// task_template_revisions whose writer keeps the database's rules (one draft, version check,
// versions issued once from a counter like the id sequence, published rows untouched).
// The SQL was checked against PGlite by hand; no PGlite test is committed (not a direct dependency).

type Row = {
  revision: number | null;
  tree: TemplateTree;
  version: number;
  updatedBy: number;
};

let t: Awaited<ReturnType<typeof createTestAuth>>;
let requestHeaders: Headers;
let rows: Row[];
let logged: string[];
let actions: TemplateDraftActions;
/** The id sequence the real writer draws versions from. */
let issued: number;

const draftRow = () => rows.find((row) => row.revision === null);

const writer: DraftWriter = {
  async start(userId) {
    const existing = draftRow();
    if (existing) return { version: existing.version, created: false };
    const latest = rows
      .filter((row) => row.revision !== null)
      .sort((a, b) => (b.revision ?? 0) - (a.revision ?? 0))[0];
    if (!latest) return "NOT_FOUND";
    const version = ++issued;
    rows.push({
      revision: null,
      tree: structuredClone(latest.tree),
      version,
      updatedBy: userId,
    });
    return { version, created: true };
  },
  async draft() {
    const row = draftRow();
    return row
      ? { tree: structuredClone(row.tree), version: row.version }
      : null;
  },
  async saveTree({ expectedVersion, tree, userId }) {
    const row = draftRow();
    if (!row) return "NO_DRAFT";
    if (row.version !== expectedVersion) return "STALE_VERSION";
    Object.assign(row, { tree, version: ++issued, updatedBy: userId });
    return { version: row.version };
  },
  async discard(expectedVersion) {
    const row = draftRow();
    if (!row) return "NO_DRAFT";
    if (row.version !== expectedVersion) return "STALE_VERSION";
    rows = rows.filter((other) => other !== row);
    return "DELETED";
  },
};

/** Revision 1 (the sample) plus a Documents task with several steps and a placeholder title. */
function revisionOne(): TemplateTree {
  const tree = sampleTree();
  const topik = structuredClone(tree.tasks[0]);
  topik.key = "topik";
  topik.content = {
    title: { en: "TOPIK Level {{level}}", mm: "TOPIK အဆင့် {{level}}" },
    guidance: [
      { en: "Aim for {{level}}", mm: "{{level}} ရည်မှန်း" },
      text("Plain line"),
    ],
  };
  topik.steps = [
    { ...topik.steps[0], key: "topik:study", papers: [] },
    { ...topik.steps[0], key: "topik:take", sortOrder: 2, papers: [] },
  ];
  // A single upload with placeholders (as the live application form has).
  const form = structuredClone(tree.tasks[0]);
  form.key = "application-form";
  form.sortOrder = 3;
  form.content = {
    title: text("Application form"),
    description: {
      en: "The latest form from {{school}}",
      mm: "{{school}} မှ နောက်ဆုံးပုံစံ",
    },
    guidance: [{ en: "Ask {{school}} first", mm: "" }],
  };
  form.steps = [
    {
      ...form.steps[0],
      key: "application-form:upload",
      content: form.content,
      papers: [],
    },
  ];
  tree.tasks.push(topik, form);
  return templateTreeSchema.parse(tree);
}

beforeEach(async () => {
  t = await createTestAuth();
  requestHeaders = new Headers();
  rows = [{ revision: 1, tree: revisionOne(), version: 1, updatedBy: 1 }];
  issued = 1;
  logged = [];
  const { createStaffGuards } = await import("./staff");
  const { createTemplateDraftActions } = await import("./task-template-draft");
  actions = createTemplateDraftActions({
    requireStaff: createStaffGuards(() =>
      t.auth.api.getSession({ headers: requestHeaders }),
    ).requireStaff,
    writer,
    log: (line) => void logged.push(line),
  });
});

async function signInAs(role: string, email = `${role}@meetta.test`) {
  const user = await insertUser(t.auth, {
    email,
    role,
    password: "correct-horse",
  });
  requestHeaders = await signIn(t.auth, email, "correct-horse");
  return Number(user.id);
}

async function redirectTarget(run: () => Promise<unknown>) {
  try {
    await run();
  } catch (error) {
    const digest =
      error instanceof Error ? Reflect.get(error, "digest") : undefined;
    if (typeof digest === "string" && digest.startsWith("NEXT_REDIRECT"))
      return digest.split(";")[2];
    throw error;
  }
  return null;
}

const passportText: TextInput = {
  title: text("Passport copy (new)"),
  description: text("Photo page"),
  guidance: [text("PV only")],
};
/** The first draft's version: the next one the sequence issues after revision 1's. */
const V = 2;
const save = (input: Partial<SaveTextInput> = {}) =>
  actions.saveText({
    version: V,
    target: { taskKey: "passport-copy", stepKey: "passport-copy:upload" },
    text: passportText,
    ...input,
  });
const form = (text: TextInput, version = V) =>
  actions.saveText({
    version,
    target: { taskKey: "application-form" },
    text,
  });
const formText = (): TextInput => {
  const { title, description, guidance } = revisionOne().tasks[3].content;
  return { title, description: description ?? null, guidance: guidance ?? [] };
};
const draftTree = () => draftRow()?.tree;
const published = () => rows.find((row) => row.revision === 1)?.tree;
const invalid = { ok: false, error: "INVALID" };

async function startedDraft(role = "admin") {
  const userId = await signInAs(role);
  assert.deepEqual(await actions.startDraft(), {
    ok: true,
    version: V,
    created: true,
  });
  logged = [];
  return userId;
}

test("signed-out and student callers are sent to /login and nothing is written", async () => {
  for (const role of [null, "student"]) {
    if (role) {
      // Students can't sign in to the admin; demote a signed-in session instead.
      await signInAs("admin");
      const row = t.store.user.find((u) => u.email === "admin@meetta.test");
      assert.ok(row);
      row.role = role;
    }
    for (const run of [
      () => actions.startDraft(),
      () => actions.discardDraft({ version: V }),
      () => save(),
    ])
      assert.equal(await redirectTarget(run), "/login", String(role));
  }
  assert.equal(rows.length, 1);
  assert.deepEqual(logged, []);
});

test("startDraft copies the latest published revision for the session user; a retry joins the same draft", async () => {
  const revisionTwo = revisionOne();
  revisionTwo.revision = 2;
  revisionTwo.tasks[0].content.title = text("From revision 2");
  rows.push({ revision: 2, tree: revisionTwo, version: 1, updatedBy: 1 });
  const userId = await signInAs("super_admin");
  assert.deepEqual(await actions.startDraft(), {
    ok: true,
    version: V,
    created: true,
  });
  assert.deepEqual(await actions.startDraft(), {
    ok: true,
    version: V,
    created: false,
  });
  assert.equal(rows.length, 3);
  // Never trusted from input: the author comes from the session.
  assert.equal(draftRow()?.updatedBy, userId);
  assert.deepEqual(draftTree(), revisionTwo);
  assert.deepEqual(logged, [
    `task_template.draft_start actor=${userId} version=${V} created=true`,
    `task_template.draft_start actor=${userId} version=${V} created=false`,
  ]);
});

test("startDraft with nothing published is NOT_FOUND", async () => {
  rows = [];
  await signInAs("admin");
  assert.deepEqual(await actions.startDraft(), {
    ok: false,
    error: "NOT_FOUND",
  });
});

test("a new draft's version is above every earlier draft's, so a client of a discarded draft can't write into it", async () => {
  await startedDraft();
  assert.deepEqual(await save(), { ok: true, version: V + 1 });
  assert.deepEqual(await actions.discardDraft({ version: V + 1 }), {
    ok: true,
  });
  const next = await actions.startDraft();
  assert.ok(next.ok);
  assert.ok(next.version > V + 1);
  // Clients still holding either version of the discarded draft are refused.
  for (const version of [V, V + 1])
    assert.deepEqual(await save({ version }), {
      ok: false,
      error: "STALE_VERSION",
    });
  assert.deepEqual(draftTree(), revisionOne());
});

test("saveText on a sub-item changes only that step, issues a new version and records the session user", async () => {
  await startedDraft();
  const editor = await signInAs("admin", "editor@meetta.test");
  const result = await actions.saveText({
    version: V,
    target: { taskKey: "university-application", stepKey: "school-interview" },
    text: { title: text("Interview day"), description: null, guidance: [] },
  });
  assert.deepEqual(result, { ok: true, version: V + 1 });
  const expected = revisionOne();
  expected.tasks[1].steps[1].content = { title: text("Interview day") };
  assert.deepEqual(draftTree(), expected);
  assert.equal(draftRow()?.updatedBy, editor);
  assert.deepEqual(published(), revisionOne());
  assert.deepEqual(logged, [
    `task_template.save_text actor=${editor} task=university-application step=school-interview version=${V + 1}`,
  ]);
});

test("saveText: description null and guidance [] remove them from the stored content", async () => {
  await startedDraft();
  await actions.saveText({
    version: V,
    target: {
      taskKey: "university-application",
      stepKey: "application-submit",
    },
    text: { title: text("Submit"), description: null, guidance: [] },
  });
  assert.deepEqual(draftTree()?.tasks[1].steps[0].content, {
    title: text("Submit"),
  });
});

test("saveText on a single-upload item writes the task and its one step, with or without the step key", async () => {
  await startedDraft();
  const stored = {
    title: text("Passport copy (new)"),
    description: text("Photo page"),
    guidance: [text("PV only")],
  };
  assert.deepEqual(await save(), { ok: true, version: V + 1 });
  assert.deepEqual(draftTree()?.tasks[0].content, stored);
  assert.deepEqual(draftTree()?.tasks[0].steps[0].content, stored);
  const again = { ...passportText, title: text("Passport") };
  assert.deepEqual(
    await save({
      version: V + 1,
      target: { taskKey: "passport-copy" },
      text: again,
    }),
    { ok: true, version: V + 2 },
  );
  assert.equal(draftTree()?.tasks[0].content.title.en, "Passport");
  assert.equal(draftTree()?.tasks[0].steps[0].content.title.en, "Passport");
});

test("saveText on a Documents task with several steps writes the task only", async () => {
  await startedDraft();
  const result = await actions.saveText({
    version: V,
    target: { taskKey: "topik" },
    text: {
      title: { en: "TOPIK {{level}}", mm: "TOPIK {{level}}" },
      description: null,
      guidance: [
        text("Plain line"),
        { en: "Reach {{level}}", mm: "{{level}}" },
      ],
    },
  });
  assert.deepEqual(result, { ok: true, version: V + 1 });
  const topik = draftTree()?.tasks[2];
  assert.equal(topik?.content.title.en, "TOPIK {{level}}");
  assert.deepEqual(
    topik?.steps.map((step) => step.content),
    revisionOne().tasks[2].steps.map((step) => step.content),
  );
});

test("saveText rejects a field whose {{placeholders}} differ from the stored text", async () => {
  await startedDraft();
  const topik = (
    title: TextInput["title"],
    guidance = revisionOne().tasks[2].content.guidance ?? [],
  ) =>
    actions.saveText({
      version: V,
      target: { taskKey: "topik" },
      text: { title, description: null, guidance },
    });
  assert.deepEqual(
    await topik({ en: "TOPIK Level", mm: "TOPIK {{level}}" }),
    invalid,
  );
  assert.deepEqual(
    await topik({ en: "TOPIK {{level}}", mm: "TOPIK" }),
    invalid,
  );
  assert.deepEqual(
    await topik({ en: "TOPIK {{level}} {{school}}", mm: "TOPIK {{level}}" }),
    invalid,
  );
  assert.deepEqual(
    await topik({ en: "TOPIK {{level}}", mm: "{{level}}" }, [
      text("Plain line"),
    ]),
    invalid,
  );
  // A placeholder can't appear where the stored text had none.
  assert.deepEqual(
    await save({ text: { ...passportText, description: text("{{school}}") } }),
    invalid,
  );
  assert.equal(draftRow()?.version, V);
  assert.deepEqual(logged, []);
});

test("placeholders: an empty Myanmar always passes; a filled one keeps the Myanmar set (English's when it was empty)", async () => {
  await startedDraft();
  const base = formText();
  assert.ok(base.description);
  // Clearing the Myanmar description falls back to English.
  const cleared = await form({
    ...base,
    description: { ...base.description, mm: "" },
  });
  assert.deepEqual(cleared, { ok: true, version: V + 1 });
  // The guidance had no Myanmar: filling it must use English's placeholders.
  const filled = await form(
    {
      ...base,
      guidance: [{ en: "Ask {{school}} first", mm: "{{school}} ကိုမေး" }],
    },
    V + 1,
  );
  assert.deepEqual(filled, { ok: true, version: V + 2 });
  assert.deepEqual(
    await form(
      {
        ...base,
        guidance: [{ en: "Ask {{school}} first", mm: "{{course}} ကိုမေး" }],
      },
      V + 2,
    ),
    invalid,
  );
  // The stored description's Myanmar is empty now: a filled one must match English's set.
  assert.deepEqual(
    await form(
      { ...base, description: { ...base.description, mm: "{{course}}" } },
      V + 2,
    ),
    invalid,
  );
});

test("placeholders: only the exact {{name}} form counts; any other brace form is INVALID", async () => {
  await startedDraft();
  const base = formText();
  assert.ok(base.description);
  for (const en of [
    "The latest form from {{ school }}",
    "The latest form from {{school}} {{",
    "The latest form from {{school}} }}",
    "The latest form from {{school-name}} {{school}}",
  ])
    assert.deepEqual(
      await form({ ...base, description: { ...base.description, en } }),
      invalid,
      en,
    );
  assert.deepEqual(
    await form({
      ...base,
      description: { ...base.description, mm: "{{ school }} မှ" },
    }),
    invalid,
  );
  assert.equal(draftRow()?.version, V);
});

test("placeholders on a single-upload item are checked against both the task's and the step's text", async () => {
  const tree = revisionOne();
  // The step's description has {{school}}; the task's has none.
  tree.tasks[0].steps[0].content = {
    ...tree.tasks[0].steps[0].content,
    description: { en: "From {{school}}", mm: "{{school}}" },
  };
  rows = [{ revision: 1, tree, version: 1, updatedBy: 1 }];
  await startedDraft();
  assert.deepEqual(await save(), invalid);
  assert.deepEqual(
    await save({
      text: {
        ...passportText,
        description: { en: "From {{school}}", mm: "{{school}}" },
      },
    }),
    invalid,
  );
  assert.equal(draftRow()?.version, V);
});

test("Myanmar may be empty in the draft", async () => {
  await startedDraft();
  const result = await save({
    text: {
      title: { en: "Passport", mm: "" },
      description: null,
      guidance: [],
    },
  });
  assert.deepEqual(result, { ok: true, version: V + 1 });
});

test("two staff saving the same version: the second gets STALE_VERSION; a retried save too", async () => {
  await startedDraft();
  assert.deepEqual(await save(), { ok: true, version: V + 1 });
  await signInAs("super_admin");
  const other = await save({ text: { ...passportText, title: text("Other") } });
  assert.deepEqual(other, { ok: false, error: "STALE_VERSION" });
  assert.deepEqual(await save(), { ok: false, error: "STALE_VERSION" });
  assert.equal(draftTree()?.tasks[0].content.title.en, "Passport copy (new)");
  assert.equal(draftRow()?.version, V + 1);
  assert.equal(logged.length, 1);
});

test("saveText: NO_DRAFT without a draft, INVALID for bad input, NOT_FOUND for an unknown target", async () => {
  await signInAs("admin");
  assert.deepEqual(await save(), { ok: false, error: "NO_DRAFT" });
  assert.deepEqual(await actions.startDraft(), {
    ok: true,
    version: V,
    created: true,
  });
  for (const input of [
    { text: { ...passportText, title: text("x".repeat(201)) } },
    { text: { ...passportText, title: { en: " ", mm: "x" } } },
    { text: { ...passportText, extra: 1 } },
    { version: 0 },
    { target: { taskKey: "Passport Copy" } },
  ])
    assert.deepEqual(await save(input as Partial<SaveTextInput>), invalid);
  assert.deepEqual(
    await save({ updatedBy: 9 } as Partial<SaveTextInput>),
    invalid,
  );
  const notFound = { ok: false, error: "NOT_FOUND" };
  assert.deepEqual(await save({ target: { taskKey: "nope" } }), notFound);
  assert.deepEqual(
    await save({
      target: { taskKey: "passport-copy", stepKey: "school-interview" },
    }),
    notFound,
  );
  assert.equal(draftRow()?.version, V);
});

test("saveText: a stored draft tree that breaks the schema is INVALID, not a thrown error", async () => {
  await startedDraft();
  const row = draftRow();
  assert.ok(row);
  Object.assign(row.tree, { extra: true });
  assert.deepEqual(await save(), invalid);
});

test("discardDraft: STALE_VERSION for an old version, then removes the draft only; again NO_DRAFT", async () => {
  const userId = await startedDraft();
  await save();
  assert.deepEqual(await actions.discardDraft({ version: V }), {
    ok: false,
    error: "STALE_VERSION",
  });
  assert.deepEqual(await actions.discardDraft({ version: 0 }), invalid);
  logged = [];
  assert.deepEqual(await actions.discardDraft({ version: V + 1 }), {
    ok: true,
  });
  assert.deepEqual(
    rows.map((row) => row.revision),
    [1],
  );
  assert.deepEqual(published(), revisionOne());
  assert.deepEqual(logged, [
    `task_template.draft_discard actor=${userId} version=${V + 1}`,
  ]);
  assert.deepEqual(await actions.discardDraft({ version: V + 1 }), {
    ok: false,
    error: "NO_DRAFT",
  });
});

// The writer's own branches, on a scripted SQL runner (its SQL ran against PGlite by hand).
test("writer: a CHECK violation (23514) on save is INVALID; start retries once, then STALE_VERSION", async () => {
  const { createDraftWriter } = await import("./task-template-draft");
  const failing = createDraftWriter(async () => {
    throw Object.assign(new Error("new row violates check constraint"), {
      code: "23514",
    });
  });
  assert.equal(
    await failing.saveTree({
      expectedVersion: V,
      tree: revisionOne(),
      userId: 1,
    }),
    "INVALID",
  );
  // Each try: the insert loses to a concurrent draft, which is gone again by the time we read.
  const calls: string[] = [];
  const racing = createDraftWriter(async (query) => {
    const insert = query.sql.includes("INSERT");
    calls.push(insert ? "insert" : "read");
    return insert ? [{ version: null, published: true }] : [];
  });
  assert.equal(await racing.start(1), "STALE_VERSION");
  assert.deepEqual(calls, ["insert", "read", "insert", "read"]);
  const empty = createDraftWriter(async () => [
    { version: null, published: false },
  ]);
  assert.equal(await empty.start(1), "NOT_FOUND");
});
