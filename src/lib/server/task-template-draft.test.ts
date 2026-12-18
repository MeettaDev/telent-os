import assert from "node:assert/strict";
import { beforeEach, test } from "node:test";
import {
  TREE_LIMITS,
  templateTreeSchema,
  type AddItemInput,
  type AddSubItemInput,
  type PaperFields,
  type SaveTextInput,
  type SetAppliesInput,
  type TemplateTree,
  type TextInput,
} from "@/features/task-templates/tree-schema";
import { sampleTree, text } from "@/features/task-templates/tree-test-utils";
import { treeKeys } from "@/features/task-templates/publish";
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

const publishedRow = (fromRevision?: number) =>
  rows
    .filter((row) => row.revision !== null)
    .filter(
      (row) => fromRevision === undefined || row.revision === fromRevision,
    )
    .sort((a, b) => (b.revision ?? 0) - (a.revision ?? 0))[0];

const writer: DraftWriter = {
  async start(userId, fromRevision) {
    const latest = publishedRow(fromRevision);
    if (!latest) return "NOT_FOUND";
    const existing = draftRow();
    if (existing) return { version: existing.version, created: false };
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
  async replace({ fromRevision, expectedVersion, userId }) {
    const source = publishedRow(fromRevision);
    const row = draftRow();
    if (!source) return "NOT_FOUND";
    if (!row) return "NO_DRAFT";
    if (row.version !== expectedVersion) return "STALE_VERSION";
    Object.assign(row, {
      tree: structuredClone(source.tree),
      version: ++issued,
      updatedBy: userId,
    });
    return { version: row.version };
  },
  async publishedKeys() {
    return rows
      .filter((row) => row.revision !== null)
      .flatMap((row) => treeKeys(row.tree));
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
    catalog: fakeCatalog,
    log: (line) => void logged.push(line),
  });
});

/** The live catalog the Applies-to checks read: active/inactive routes, a retired program. */
const catalogRows = [
  {
    kind: "route",
    id: "d2",
    label: "routes.d2",
    university: null,
    universityId: null,
    active: true,
  },
  {
    kind: "route",
    id: "old",
    label: "routes.old",
    university: null,
    universityId: null,
    active: false,
  },
  {
    kind: "visa",
    id: "D-2",
    label: "D-2",
    university: null,
    universityId: null,
    active: true,
  },
  {
    kind: "visa",
    id: "D-old",
    label: "D-old",
    university: null,
    universityId: null,
    active: false,
  },
  {
    kind: "university",
    id: "3",
    label: "Hongik",
    university: null,
    universityId: null,
    active: true,
  },
  {
    kind: "university",
    id: "2",
    label: "Sogang",
    university: null,
    universityId: null,
    active: true,
  },
  {
    kind: "program",
    id: "hongik-vd",
    label: "Visual Design",
    university: "Hongik",
    universityId: "3",
    active: true,
  },
  {
    kind: "program",
    id: "hongik-old",
    label: "Old",
    university: "Hongik",
    universityId: "3",
    active: false,
  },
];
let catalogReads = 0;
const KIND = {
  routes: "route",
  visas: "visa",
  universities: "university",
  programs: "program",
};
const fakeCatalog = {
  catalog: async (ids: Record<keyof typeof KIND, string[]>) => {
    catalogReads++;
    return catalogRows.filter((row) =>
      Object.entries(KIND).some(
        ([list, kind]) =>
          row.kind === kind && ids[list as keyof typeof KIND].includes(row.id),
      ),
    );
  },
};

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
const item = (input: Partial<AddItemInput> = {}): AddItemInput => ({
  version: V,
  stage: "documents",
  kind: "upload",
  required: true,
  title: text("Medical check"),
  ...input,
});
const sub = (
  input: Partial<AddSubItemInput> = {},
): Omit<AddSubItemInput, "itemId"> => ({
  version: V,
  kind: "confirmation",
  required: false,
  title: text("Book a clinic"),
  ...input,
});
const nrc = (input: Partial<PaperFields> = {}): PaperFields => ({
  title: text("Your NRC"),
  group: "identity",
  requirement: "required",
  slots: ["front", "back"],
  minimumFiles: 2,
  requiresFreshIssueDate: false,
  reuseEarlierEvidence: false,
  ...input,
});
const passportStep = {
  taskKey: "passport-copy",
  stepKey: "passport-copy:upload",
};
const passportPaper = { ...passportStep, code: "passport" };
const draftTask = (key: string) =>
  draftTree()?.tasks.find((task) => task.key === key);
const draftStep = (key: string) =>
  draftTree()
    ?.tasks.flatMap((task) => task.steps)
    .find((step) => step.key === key);
/** Changes revision 1 before a draft is started from it. */
const editPublished = (change: (tree: TemplateTree) => void) => {
  const row = rows.find((r) => r.revision === 1);
  assert.ok(row);
  change(row.tree);
  row.tree = templateTreeSchema.parse(row.tree);
};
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
      () => actions.startDraft({ fromRevision: 1 }),
      () => actions.discardDraft({ version: V }),
      () => save(),
      () => actions.addItem(item()),
      () => actions.addSubItem({ ...sub(), itemId: "topik" }),
      () => actions.deleteNode({ version: V, target: { taskKey: "topik" } }),
      () =>
        actions.moveNode({
          version: V,
          target: { taskKey: "topik" },
          direction: "up",
        }),
      () =>
        actions.moveNode({
          version: V,
          target: { taskKey: "topik" },
          toIndex: 0,
        }),
      () =>
        actions.moveToStage({
          version: V,
          target: { taskKey: "topik" },
          stage: "visa",
        }),
      () =>
        actions.addStage({ version: V, title: text("Lang"), icon: "house" }),
      () =>
        actions.updateStage({
          version: V,
          stage: "stage-lang",
          title: text("Lang"),
          icon: "house",
        }),
      () => actions.deleteStage({ version: V, stage: "stage-lang" }),
      () => actions.moveStage({ version: V, stage: "visa", toIndex: 1 }),
      () => actions.addPaper({ version: V, step: passportStep, paper: nrc() }),
      () =>
        actions.updatePaper({
          version: V,
          target: passportPaper,
          paper: nrc(),
        }),
      () => actions.deletePaper({ version: V, target: passportPaper }),
      () =>
        actions.movePaper({
          version: V,
          target: passportPaper,
          direction: "up",
        }),
      () =>
        actions.setApplies({
          version: V,
          target: { taskKey: "topik" },
          applies: [],
        }),
      () =>
        actions.setPaperApplies({
          version: V,
          target: passportPaper,
          applies: [],
        }),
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

test("startDraft from a revision: copies it when no draft exists; DRAFT_EXISTS otherwise; replace overwrites version-checked", async () => {
  const revisionTwo = revisionOne();
  revisionTwo.revision = 2;
  revisionTwo.tasks[0].content.title = text("From revision 2");
  rows.push({ revision: 2, tree: revisionTwo, version: 1, updatedBy: 1 });
  const userId = await signInAs("admin");
  assert.deepEqual(await actions.startDraft({ fromRevision: 1 }), {
    ok: true,
    version: V,
    created: true,
  });
  assert.deepEqual(draftTree(), revisionOne());
  assert.deepEqual(await actions.startDraft({ fromRevision: 2 }), {
    ok: false,
    error: "DRAFT_EXISTS",
  });
  assert.deepEqual(
    await actions.startDraft({ fromRevision: 2, replace: true, version: 999 }),
    { ok: false, error: "STALE_VERSION" },
  );
  assert.deepEqual(
    await actions.startDraft({ fromRevision: 9, replace: true, version: V }),
    { ok: false, error: "NOT_FOUND" },
  );
  assert.deepEqual(
    await actions.startDraft({ fromRevision: 2, replace: true, version: V }),
    { ok: true, version: V + 1, created: false },
  );
  assert.deepEqual(draftTree(), revisionTwo);
  assert.equal(draftRow()?.updatedBy, userId);
  assert.ok(
    logged.includes(
      `task_template.draft_replace actor=${userId} from=2 version=${V + 1}`,
    ),
  );
  // Bad input: replace needs fromRevision and version; unknown keys refused.
  for (const bad of [
    { replace: true, version: V + 1 },
    { fromRevision: 2, replace: true },
    { fromRevision: 0 },
    { fromRevision: 1, extra: 1 },
  ])
    assert.deepEqual(await actions.startDraft(bad as never), {
      ok: false,
      error: "INVALID",
    });
  assert.deepEqual(await actions.startDraft({ fromRevision: 9 }), {
    ok: false,
    error: "NOT_FOUND",
  });
});

test("new keys skip every key an earlier revision published (items, sub-items, papers)", async () => {
  const older = revisionOne();
  older.revision = 2;
  // Revision 2 had a "medical-check" item with a "your-nrc" paper; revision 3 removed them.
  older.tasks[0].key = "medical-check";
  older.tasks[0].steps[0].key = "medical-check:upload";
  older.tasks[0].steps[0].papers[0].code = "your-nrc";
  rows.push({ revision: 2, tree: older, version: 1, updatedBy: 1 });
  const current = revisionOne();
  current.revision = 3;
  rows.push({ revision: 3, tree: current, version: 1, updatedBy: 1 });
  await startedDraft();
  const added = await actions.addItem(item({ title: text("Medical check") }));
  assert.deepEqual(added, { ok: true, version: V + 1, id: "medical-check-2" });
  const paper = await actions.addPaper({
    version: V + 1,
    step: { taskKey: "medical-check-2", stepKey: "medical-check-2:upload" },
    paper: nrc(),
  });
  assert.deepEqual(paper, { ok: true, version: V + 2, code: "your-nrc" });
  const old = await actions.addPaper({
    version: V + 2,
    step: passportStep,
    paper: nrc(),
  });
  // passport-copy:upload/your-nrc was never published; the code is free.
  assert.deepEqual(old, { ok: true, version: V + 3, code: "your-nrc" });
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

// ---- 18.3: add, delete, reorder ----

test("addItem in Documents creates a single item: a task and its first step sharing the title, defaults by kind", async () => {
  const userId = await startedDraft();
  assert.deepEqual(await actions.addItem(item()), {
    ok: true,
    version: V + 1,
    id: "medical-check",
  });
  const task = draftTask("medical-check");
  assert.deepEqual(task, {
    key: "medical-check",
    stage: "documents",
    sortOrder: 4,
    actor: "student",
    completion: "children",
    required: true,
    content: { title: text("Medical check") },
    config: {},
    prerequisites: [],
    steps: [
      {
        key: "medical-check:upload",
        parentKey: null,
        kind: "upload",
        sortOrder: 0,
        actor: "student",
        completion: "review",
        required: true,
        content: { title: text("Medical check") },
        config: {
          formats: ["image", "pdf"],
          maxFileBytes: 10 * 1024 * 1024,
          minimumFiles: 1,
          reviewer: "meetta",
          reviewScope: "attempt",
        },
        prerequisites: [],
        applicability: [],
        papers: [],
      },
    ],
  });
  assert.equal(draftRow()?.updatedBy, userId);
  assert.deepEqual(logged, [
    `task_template.add_item actor=${userId} stage=documents id=medical-check version=${V + 1}`,
  ]);
});

test("addItem elsewhere adds a last top-level step to the stage's task; NOT_FOUND for a stage without a task", async () => {
  await startedDraft();
  const added = await actions.addItem(
    item({
      stage: "application",
      kind: "external_milestone",
      actor: "university",
      required: false,
      title: text("Portfolio review"),
    }),
  );
  assert.deepEqual(added, { ok: true, version: V + 1, id: "portfolio-review" });
  const step = draftStep("portfolio-review");
  assert.equal(draftTask("university-application")?.steps.at(-1), step);
  assert.deepEqual(
    step && [
      step.parentKey,
      step.sortOrder,
      step.kind,
      step.actor,
      step.completion,
      step.required,
      step.config,
    ],
    [
      null,
      3,
      "external_milestone",
      "university",
      "recorded_outcome",
      false,
      {},
    ],
  );
  assert.deepEqual(
    await actions.addItem(item({ version: V + 1, stage: "visa" })),
    { ok: false, error: "NOT_FOUND" },
  );
});

test("add: completion follows the kind; a non-milestone for someone other than the student is INVALID", async () => {
  await startedDraft();
  const kinds = {
    information: "none",
    confirmation: "manual",
    appointment: "recorded_outcome",
  } as const;
  let version = V;
  for (const [kind, completion] of Object.entries(kinds)) {
    const added = await actions.addItem(
      item({
        version,
        stage: "application",
        kind: kind as keyof typeof kinds,
        title: text(kind),
      }),
    );
    assert.ok(added.ok);
    version = added.version;
    assert.equal(draftStep(kind)?.completion, completion);
    assert.deepEqual(draftStep(kind)?.config, {});
  }
  assert.deepEqual(
    await actions.addItem(item({ version, actor: "meetta" })),
    invalid,
  );
  assert.deepEqual(
    await actions.addItem({
      ...item({ version }),
      kind: "goal_check_in",
    } as unknown as AddItemInput),
    invalid,
  );
});

test("add: keys are slugs of the English title, unique across tasks and steps", async () => {
  await startedDraft();
  const first = await actions.addItem(item({ title: text("Passport copy") }));
  assert.deepEqual(first, { ok: true, version: V + 1, id: "passport-copy-2" });
  assert.ok(draftStep("passport-copy-2:upload"));
  const second = await actions.addItem(
    item({
      version: V + 1,
      stage: "application",
      title: text("School Interview!"),
    }),
  );
  assert.deepEqual(second, {
    ok: true,
    version: V + 2,
    id: "school-interview-2",
  });
  const third = await actions.addItem(
    item({ version: V + 2, title: { en: "!!!", mm: "မြန်မာ" } }),
  );
  assert.deepEqual(third, { ok: true, version: V + 3, id: "item" });
  const long = await actions.addItem(
    item({ version: V + 3, title: text("A very long title ".repeat(10)) }),
  );
  assert.ok(long.ok && long.id.length <= 60 && !long.id.endsWith("-"));
});

test("addSubItem: a single item's step becomes its first sub-item; elsewhere a child step of the item's step", async () => {
  await startedDraft();
  await actions.addItem(item());
  const added = await actions.addSubItem({
    ...sub({ version: V + 1 }),
    itemId: "medical-check",
  });
  assert.deepEqual(added, {
    ok: true,
    version: V + 2,
    id: "medical-check:book-a-clinic",
  });
  assert.deepEqual(
    draftTask("medical-check")?.steps.map((s) => [
      s.key,
      s.parentKey,
      s.sortOrder,
      s.kind,
      s.completion,
      s.required,
    ]),
    [
      ["medical-check:upload", null, 0, "upload", "review", true],
      ["medical-check:book-a-clinic", null, 1, "confirmation", "manual", false],
    ],
  );
  await actions.addItem(
    item({ version: V + 2, stage: "application", title: text("Portfolio") }),
  );
  const child = await actions.addSubItem({
    ...sub({ version: V + 3, kind: "information" }),
    itemId: "portfolio",
  });
  assert.deepEqual(child, { ok: true, version: V + 4, id: "book-a-clinic" });
  const step = draftStep("book-a-clinic");
  assert.deepEqual(step && [step.parentKey, step.sortOrder], ["portfolio", 0]);
  const notFound = { ok: false, error: "NOT_FOUND" };
  // Only one level: a sub-item, a Documents step and an unknown key aren't items.
  for (const itemId of ["book-a-clinic", "medical-check:upload", "nope"])
    assert.deepEqual(
      await actions.addSubItem({ ...sub({ version: V + 4 }), itemId }),
      notFound,
    );
});

test("addSubItem: protected items keep their structure (a protected single item stays single)", async () => {
  await startedDraft();
  for (const itemId of ["passport-copy", "topik", "application-submit"])
    assert.deepEqual(
      await actions.addSubItem({ ...sub(), itemId }),
      { ok: false, error: "PROTECTED" },
      itemId,
    );
  assert.equal(draftTask("passport-copy")?.steps.length, 1);
  assert.equal(draftRow()?.version, V);
});

test("deleteNode: protected items and sub-items are refused; nothing changes", async () => {
  await startedDraft();
  const protectedCode = { ok: false, error: "PROTECTED" };
  for (const target of [
    { taskKey: "passport-copy" },
    { taskKey: "passport-copy", stepKey: "passport-copy:upload" },
    { taskKey: "topik" },
    { taskKey: "topik", stepKey: "topik:study" },
    { taskKey: "university-application", stepKey: "application-submit" },
    { taskKey: "university-application", stepKey: "school-interview" },
  ])
    assert.deepEqual(
      await actions.deleteNode({ version: V, target }),
      protectedCode,
      JSON.stringify(target),
    );
  // A stage's task is never an item outside Documents.
  assert.deepEqual(
    await actions.deleteNode({
      version: V,
      target: { taskKey: "university-application" },
    }),
    invalid,
  );
  assert.equal(draftRow()?.version, V);
});

test("deleteNode: a new single item deletes its task; the last sub-item of a Documents item deletes the task", async () => {
  await startedDraft();
  await actions.addItem(item());
  const single = await actions.deleteNode({
    version: V + 1,
    target: { taskKey: "medical-check", stepKey: "medical-check:upload" },
  });
  assert.deepEqual(single, { ok: true, version: V + 2 });
  assert.equal(draftTask("medical-check"), undefined);
  await actions.addItem(item({ version: V + 2 }));
  await actions.addSubItem({
    ...sub({ version: V + 3 }),
    itemId: "medical-check",
  });
  for (const [version, stepKey] of [
    [V + 4, "medical-check:upload"],
    [V + 5, "medical-check:book-a-clinic"],
  ] as const)
    assert.deepEqual(
      await actions.deleteNode({
        version,
        target: { taskKey: "medical-check", stepKey },
      }),
      { ok: true, version: version + 1 },
    );
  assert.equal(draftTask("medical-check"), undefined);
  // An unprotected sub-item of a protected task goes on its own.
  assert.deepEqual(
    await actions.deleteNode({
      version: V + 6,
      target: { taskKey: "topik", stepKey: "topik:take" },
    }),
    { ok: true, version: V + 7 },
  );
  assert.deepEqual(
    draftTask("topik")?.steps.map((s) => s.key),
    ["topik:study"],
  );
});

test("deleteNode elsewhere: an item takes its sub-items and papers; a stage's last item is LAST_ITEM; NOT_FOUND for unknown", async () => {
  editPublished((tree) => {
    tree.tasks.push({
      ...structuredClone(tree.tasks[1]),
      key: "study-x",
      stage: "study",
      prerequisites: [],
      steps: [{ ...structuredClone(tree.tasks[1].steps[0]), key: "only-step" }],
    });
  });
  await startedDraft();
  await actions.addItem(
    item({ stage: "application", title: text("Portfolio") }),
  );
  await actions.addSubItem({ ...sub({ version: V + 1 }), itemId: "portfolio" });
  assert.deepEqual(
    await actions.deleteNode({
      version: V + 2,
      target: { taskKey: "university-application", stepKey: "portfolio" },
    }),
    { ok: true, version: V + 3 },
  );
  assert.equal(draftStep("portfolio"), undefined);
  assert.equal(draftStep("book-a-clinic"), undefined);
  assert.deepEqual(
    await actions.deleteNode({
      version: V + 3,
      target: { taskKey: "study-x", stepKey: "only-step" },
    }),
    { ok: false, error: "LAST_ITEM" },
  );
  assert.deepEqual(
    await actions.deleteNode({
      version: V + 3,
      target: { taskKey: "topik", stepKey: "nope" },
    }),
    { ok: false, error: "NOT_FOUND" },
  );
});

test("deleteNode: a step another node still points at (prerequisite, opensAtStep) is REFERENCED", async () => {
  editPublished((tree) => {
    const topik = tree.tasks[2];
    topik.steps[0].prerequisites = [{ key: "topik:take", state: "completed" }];
  });
  await startedDraft();
  assert.deepEqual(
    await actions.deleteNode({
      version: V,
      target: { taskKey: "topik", stepKey: "topik:take" },
    }),
    { ok: false, error: "REFERENCED" },
  );
});

test("moveNode swaps with the neighbour among its own siblings; edges are INVALID and save nothing", async () => {
  const userId = await startedDraft();
  const documents = () =>
    draftTree()
      ?.tasks.filter((task) => task.stage === "documents")
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((task) => task.key);
  assert.deepEqual(
    await actions.moveNode({
      version: V,
      target: { taskKey: "topik" },
      direction: "up",
    }),
    { ok: true, version: V + 1 },
  );
  assert.deepEqual(documents(), ["topik", "passport-copy", "application-form"]);
  // A single item moves as its task, with or without its step key.
  await actions.moveNode({
    version: V + 1,
    target: { taskKey: "application-form", stepKey: "application-form:upload" },
    direction: "up",
  });
  assert.deepEqual(documents(), ["topik", "application-form", "passport-copy"]);
  assert.deepEqual(
    await actions.moveNode({
      version: V + 2,
      target: { taskKey: "topik" },
      direction: "up",
    }),
    invalid,
  );
  await actions.moveNode({
    version: V + 2,
    target: { taskKey: "topik", stepKey: "topik:take" },
    direction: "up",
  });
  assert.deepEqual(
    draftTask("topik")
      ?.steps.sort((a, b) => a.sortOrder - b.sortOrder)
      .map((s) => s.key),
    ["topik:take", "topik:study"],
  );
  // The only child of its parent has no neighbour; moving never crosses parents or stages.
  assert.deepEqual(
    await actions.moveNode({
      version: V + 3,
      target: {
        taskKey: "university-application",
        stepKey: "school-interview",
      },
      direction: "down",
    }),
    invalid,
  );
  assert.equal(draftRow()?.version, V + 3);
  assert.equal(
    logged.at(-1),
    `task_template.move_node actor=${userId} task=topik step=topik:take direction=up version=${V + 3}`,
  );
});

test("moveNode toIndex drops the item at that place; direction and toIndex together are INVALID", async () => {
  const userId = await startedDraft();
  assert.deepEqual(
    await actions.moveNode({
      version: V,
      target: { taskKey: "application-form" },
      toIndex: 0,
    }),
    { ok: true, version: V + 1 },
  );
  assert.deepEqual(
    draftTree()
      ?.tasks.filter((task) => task.stage === "documents")
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map((task) => task.key),
    ["application-form", "passport-copy", "topik"],
  );
  assert.equal(
    logged.at(-1),
    `task_template.move_node actor=${userId} task=application-form step=- toIndex=0 version=${V + 1}`,
  );
  assert.deepEqual(
    await actions.moveNode({
      version: V + 1,
      target: { taskKey: "topik" },
      toIndex: 0,
      direction: "up",
    } as unknown as Parameters<typeof actions.moveNode>[0]),
    invalid,
  );
});

test("moveToStage: version-checked first, saved and logged; a minted Documents key skips published keys", async () => {
  const userId = await signInAs("admin");
  const portfolio = {
    taskKey: "university-application",
    stepKey: "portfolio",
  };
  assert.deepEqual(
    await actions.moveToStage({
      version: V,
      target: portfolio,
      stage: "documents",
    }),
    { ok: false, error: "NO_DRAFT" },
  );
  // "portfolio-2" was used by an earlier revision.
  editPublished((tree) =>
    tree.tasks.push({
      ...structuredClone(tree.tasks[0]),
      key: "portfolio-2",
      steps: [
        {
          ...structuredClone(tree.tasks[0].steps[0]),
          key: "portfolio-2:upload",
        },
      ],
    }),
  );
  rows.push({
    revision: 2,
    tree: structuredClone(published() as TemplateTree),
    version: 1,
    updatedBy: 1,
  });
  editPublished((tree) => {
    tree.tasks = tree.tasks.filter((task) => task.key !== "portfolio-2");
  });
  await actions.startDraft({ fromRevision: 1 });
  const added = await actions.addItem(
    item({ stage: "application", title: text("Portfolio") }),
  );
  assert.deepEqual(added, { ok: true, version: V + 1, id: "portfolio" });
  // Stale is checked before anything else (even a bad target).
  assert.deepEqual(
    await actions.moveToStage({
      version: V,
      target: { taskKey: "nope" },
      stage: "documents",
    }),
    { ok: false, error: "STALE_VERSION" },
  );
  assert.deepEqual(
    await actions.moveToStage({
      version: V + 1,
      target: portfolio,
      stage: "documents",
    }),
    { ok: true, version: V + 2, id: "portfolio-3" },
  );
  assert.equal(draftTask("portfolio-3")?.stage, "documents");
  assert.equal(
    logged.at(-1),
    `task_template.move_to_stage actor=${userId} task=university-application step=portfolio stage=documents id=portfolio-3 version=${V + 2}`,
  );
  for (const [target, stage, error] of [
    [{ taskKey: "passport-copy" }, "visa", "PROTECTED"],
    [{ taskKey: "portfolio-3" }, "consultation", "CANT_MOVE"],
    [{ taskKey: "portfolio-3" }, "stage-new", "UNKNOWN_STAGE"],
    [{ taskKey: "nope" }, "visa", "NOT_FOUND"],
  ] as const)
    assert.deepEqual(
      await actions.moveToStage({ version: V + 2, target, stage }),
      { ok: false, error },
    );
  assert.deepEqual(
    await actions.moveToStage({
      version: V + 2,
      target: { taskKey: "portfolio-3" },
      stage: "Visa!",
    }),
    invalid,
  );
  assert.equal(draftRow()?.version, V + 2);
});

test("stage actions: add, rename, move, delete a staff stage; version-checked, logged, codes only", async () => {
  const userId = await startedDraft();
  const add = await actions.addStage({
    version: V,
    title: text("Language course"),
    icon: "book-open",
  });
  assert.deepEqual(add, {
    ok: true,
    version: V + 1,
    id: "stage-language-course",
  });
  assert.equal(
    logged.at(-1),
    `task_template.add_stage actor=${userId} stage=stage-language-course version=${V + 1}`,
  );
  // A retried add meets STALE_VERSION, never a second stage.
  assert.deepEqual(
    await actions.addStage({
      version: V,
      title: text("Language course"),
      icon: "book-open",
    }),
    { ok: false, error: "STALE_VERSION" },
  );
  assert.deepEqual(
    await actions.updateStage({
      version: V + 1,
      stage: "stage-language-course",
      title: text("Korean course"),
      icon: "calendar",
    }),
    { ok: true, version: V + 2 },
  );
  assert.equal(
    logged.at(-1),
    `task_template.update_stage actor=${userId} stage=stage-language-course version=${V + 2}`,
  );
  assert.deepEqual(
    await actions.moveStage({
      version: V + 2,
      stage: "stage-language-course",
      toIndex: 2,
    }),
    { ok: true, version: V + 3 },
  );
  assert.equal(
    logged.at(-1),
    `task_template.move_stage actor=${userId} stage=stage-language-course toIndex=2 version=${V + 3}`,
  );
  assert.deepEqual(
    draftTree()?.stages?.map((s) => s.key),
    [
      "consultation",
      "documents",
      "stage-language-course",
      "application",
      "visa",
      "arrival",
      "study",
    ],
  );
  // An item in it blocks the delete; codes only.
  const added = await actions.addItem(
    item({
      version: V + 3,
      stage: "stage-language-course",
      title: text("Class"),
    }),
  );
  assert.deepEqual(added, { ok: true, version: V + 4, id: "class" });
  for (const [run, error] of [
    [
      () =>
        actions.deleteStage({ version: V + 4, stage: "stage-language-course" }),
      "STAGE_NOT_EMPTY",
    ],
    [() => actions.deleteStage({ version: V + 4, stage: "visa" }), "PROTECTED"],
    [
      () => actions.moveStage({ version: V + 4, stage: "visa", toIndex: 0 }),
      "CONSULTATION_FIRST",
    ],
    [
      () =>
        actions.updateStage({
          version: V + 4,
          stage: "stage-x",
          title: text("X"),
          icon: "house",
        }),
      "UNKNOWN_STAGE",
    ],
  ] as const)
    assert.deepEqual(await run(), { ok: false, error }, error);
  assert.deepEqual(
    await actions.addStage({
      version: V + 4,
      title: text("X"),
      icon: "rocket",
    } as unknown as Parameters<typeof actions.addStage>[0]),
    invalid,
  );
  await actions.deleteNode({ version: V + 4, target: { taskKey: "class" } });
  assert.deepEqual(
    await actions.deleteStage({
      version: V + 5,
      stage: "stage-language-course",
    }),
    { ok: true, version: V + 6 },
  );
  assert.equal(
    logged.at(-1),
    `task_template.delete_stage actor=${userId} stage=stage-language-course version=${V + 6}`,
  );
  assert.deepEqual(
    await actions.deleteStage({
      version: V + 6,
      stage: "stage-language-course",
    }),
    { ok: false, error: "UNKNOWN_STAGE" },
  );
});

test("a draft with staff stages round-trips through start-from-revision; an old tree without stages loads as before", async () => {
  editPublished((tree) => {
    tree.stages = [
      ...["consultation", "documents"].map((key) => ({ key, custom: null })),
      {
        key: "stage-lang",
        custom: { title: text("Lang"), icon: "house" as const },
      },
      ...["application", "visa", "arrival", "study"].map((key) => ({
        key,
        custom: null,
      })),
    ];
  });
  await startedDraft();
  assert.deepEqual(draftTree(), published());
  await actions.discardDraft({ version: V });
  editPublished((tree) => {
    delete tree.stages;
  });
  await actions.startDraft({ fromRevision: 1 });
  assert.equal(draftTree()?.stages, undefined);
  assert.ok((await actions.addItem(item({ version: V + 1 }))).ok);
});

test("addPaper: an upload step only; code from the title, unique in the step; order last; flags stored when set", async () => {
  await startedDraft();
  const added = await actions.addPaper({
    version: V,
    step: passportStep,
    paper: nrc({ group: null, requiresFreshIssueDate: true }),
  });
  assert.deepEqual(added, { ok: true, version: V + 1, code: "your-nrc" });
  assert.deepEqual(draftStep("passport-copy:upload")?.papers[1], {
    code: "your-nrc",
    requirement: "required",
    config: {
      title: text("Your NRC"),
      order: 2,
      minimumFiles: 2,
      slots: ["front", "back"],
      requiresFreshIssueDate: true,
    },
    applicability: [],
  });
  const again = await actions.addPaper({
    version: V + 1,
    step: passportStep,
    paper: nrc({ slots: [], minimumFiles: 1 }),
  });
  assert.deepEqual(again, { ok: true, version: V + 2, code: "your-nrc-2" });
  assert.deepEqual(draftStep("passport-copy:upload")?.papers[2].config, {
    title: text("Your NRC"),
    order: 3,
    minimumFiles: 1,
    group: "identity",
  });
  assert.deepEqual(
    await actions.addPaper({
      version: V + 2,
      step: {
        taskKey: "university-application",
        stepKey: "application-submit",
      },
      paper: nrc(),
    }),
    invalid,
  );
  assert.deepEqual(
    await actions.addPaper({
      version: V + 2,
      step: passportStep,
      paper: nrc({ minimumFiles: 1 }),
    }),
    invalid,
  );
  assert.deepEqual(
    await actions.addPaper({
      version: V + 2,
      step: { ...passportStep, stepKey: "nope" },
      paper: nrc(),
    }),
    { ok: false, error: "NOT_FOUND" },
  );
});

test("updatePaper replaces the editable fields and keeps code, order and applicability", async () => {
  editPublished((tree) => {
    tree.tasks[0].steps[0].papers[0].applicability = [{ routeId: "care" }];
    tree.tasks[0].steps[0].papers[0].config.minimumFiles = 2;
  });
  await startedDraft();
  const updated = await actions.updatePaper({
    version: V,
    target: passportPaper,
    paper: nrc({
      title: text("Passport photo page"),
      group: null,
      slots: [],
      minimumFiles: 1,
      requirement: "optional",
      reuseEarlierEvidence: true,
    }),
  });
  assert.deepEqual(updated, { ok: true, version: V + 1 });
  assert.deepEqual(draftStep("passport-copy:upload")?.papers[0], {
    code: "passport",
    requirement: "optional",
    config: {
      title: text("Passport photo page"),
      order: 1,
      minimumFiles: 1,
      reuseEarlierEvidence: true,
    },
    applicability: [{ routeId: "care" }],
  });
  assert.deepEqual(
    await actions.updatePaper({
      version: V + 1,
      target: { ...passportPaper, code: "nope" },
      paper: nrc(),
    }),
    { ok: false, error: "NOT_FOUND" },
  );
});

test("deletePaper and movePaper: protected papers stay; others go; order swaps within the step", async () => {
  editPublished((tree) => {
    const step = tree.tasks[2].steps[1];
    step.key = "visa-papers";
    step.papers = [
      {
        ...structuredClone(tree.tasks[0].steps[0].papers[0]),
        code: "tb",
        config: { title: text("TB"), order: 1, minimumFiles: 1 },
      },
    ];
  });
  await startedDraft();
  const visa = { taskKey: "topik", stepKey: "visa-papers" };
  assert.deepEqual(
    await actions.deletePaper({ version: V, target: { ...visa, code: "tb" } }),
    { ok: false, error: "PROTECTED" },
  );
  await actions.addPaper({ version: V, step: visa, paper: nrc() });
  assert.deepEqual(
    await actions.movePaper({
      version: V + 1,
      target: { ...visa, code: "your-nrc" },
      direction: "up",
    }),
    { ok: true, version: V + 2 },
  );
  const order = () =>
    draftStep("visa-papers")
      ?.papers.sort((a, b) => a.config.order - b.config.order)
      .map((p) => p.code);
  assert.deepEqual(order(), ["your-nrc", "tb"]);
  assert.deepEqual(
    await actions.movePaper({
      version: V + 2,
      target: { ...visa, code: "your-nrc" },
      direction: "up",
    }),
    invalid,
  );
  assert.deepEqual(
    await actions.deletePaper({
      version: V + 2,
      target: { ...visa, code: "your-nrc" },
    }),
    { ok: true, version: V + 3 },
  );
  assert.deepEqual(order(), ["tb"]);
});

test("structure actions: NO_DRAFT, STALE_VERSION, a retried add never adds twice, bad input INVALID", async () => {
  await signInAs("admin");
  assert.deepEqual(await actions.addItem(item()), {
    ok: false,
    error: "NO_DRAFT",
  });
  await actions.startDraft();
  assert.ok((await actions.addItem(item())).ok);
  assert.deepEqual(await actions.addItem(item()), {
    ok: false,
    error: "STALE_VERSION",
  });
  assert.equal(
    draftTree()?.tasks.filter((task) => task.key.startsWith("medical-check"))
      .length,
    1,
  );
  assert.deepEqual(
    await actions.addItem({
      ...item({ version: V + 1 }),
      extra: 1,
    } as AddItemInput),
    invalid,
  );
  assert.deepEqual(
    await actions.moveNode({
      version: V + 1,
      target: { taskKey: "topik" },
      direction: "left",
    } as unknown as Parameters<typeof actions.moveNode>[0]),
    invalid,
  );
  const row = draftRow();
  assert.ok(row);
  Object.assign(row.tree, { extra: true });
  assert.deepEqual(await actions.addItem(item({ version: V + 1 })), invalid);
});

test("size guard: an add that would pass the total caps is TOO_LARGE", async () => {
  editPublished((tree) => {
    const [task] = tree.tasks;
    for (let i = tree.tasks.length; i < TREE_LIMITS.tasks; i++)
      tree.tasks.push({
        ...structuredClone(task),
        key: `filler-${i}`,
        steps: [
          { ...structuredClone(task.steps[0]), key: `filler-${i}:upload` },
        ],
      });
  });
  await startedDraft();
  assert.deepEqual(await actions.addItem(item()), {
    ok: false,
    error: "TOO_LARGE",
  });
  assert.equal(draftRow()?.version, V);
});

// ---- 18.4 Applies to ----

test("setApplies writes an item's conditions (every top-level step of a Documents task), version-checked and logged", async () => {
  const userId = await startedDraft();
  const applies = [
    { routeId: "d2" },
    { universityId: "3", universityProgramId: "hongik-vd" },
  ];
  assert.deepEqual(
    await actions.setApplies({
      version: V,
      target: { taskKey: "topik" },
      applies,
    }),
    { ok: true, version: V + 1 },
  );
  for (const key of ["topik:study", "topik:take"])
    assert.deepEqual(draftStep(key)?.applicability, applies);
  assert.deepEqual(logged, [
    `task_template.set_applies actor=${userId} task=topik step=- conditions=2 version=${V + 1}`,
  ]);
  // A retry of the same call is stale.
  assert.deepEqual(
    await actions.setApplies({
      version: V,
      target: { taskKey: "topik" },
      applies,
    }),
    { ok: false, error: "STALE_VERSION" },
  );
  // Protected nodes can have their applies set; [] is all students again.
  assert.deepEqual(
    await actions.setApplies({
      version: V + 1,
      target: passportStep,
      applies: [],
    }),
    { ok: true, version: V + 2 },
  );
  assert.deepEqual(draftStep("passport-copy:upload")?.applicability, []);
});

test("setApplies: unknown, inactive, retired or mismatched ids are INVALID and save nothing", async () => {
  await startedDraft();
  const target = { taskKey: "topik" };
  for (const applies of [
    [{ routeId: "nope" }],
    [{ routeId: "old" }],
    [{ visaId: "D-9" }],
    [{ visaId: "D-old" }],
    [{ routeId: undefined }],
    [{ universityId: "99" }],
    [{ universityProgramId: "hongik-old" }],
    [{ universityProgramId: "ghost" }],
    [{ universityId: "2", universityProgramId: "hongik-vd" }],
    [{}],
    [{ routeId: "d2", extra: "x" }],
    [{ universityId: "03" }],
  ])
    assert.deepEqual(
      await actions.setApplies({
        version: V,
        target,
        applies,
      } as SetAppliesInput),
      invalid,
      JSON.stringify(applies),
    );
  assert.deepEqual(draftStep("topik:study")?.applicability, []);
  assert.deepEqual(logged, []);
});

test("setApplies: a sub-item is INVALID; NOT_FOUND, NO_DRAFT; no catalog read for []", async () => {
  await startedDraft();
  assert.deepEqual(
    await actions.setApplies({
      version: V,
      target: { taskKey: "topik", stepKey: "topik:study" },
      applies: [{ routeId: "d2" }],
    }),
    invalid,
  );
  assert.deepEqual(
    await actions.setApplies({
      version: V,
      target: {
        taskKey: "university-application",
        stepKey: "school-interview",
      },
      applies: [],
    }),
    invalid,
  );
  assert.deepEqual(
    await actions.setApplies({
      version: V,
      target: { taskKey: "ghost" },
      applies: [],
    }),
    { ok: false, error: "NOT_FOUND" },
  );
  const reads = catalogReads;
  await actions.setApplies({
    version: V,
    target: { taskKey: "topik" },
    applies: [],
  });
  assert.equal(catalogReads, reads);
  rows = rows.filter((row) => row.revision !== null);
  assert.deepEqual(
    await actions.setApplies({
      version: V + 1,
      target: { taskKey: "topik" },
      applies: [],
    }),
    { ok: false, error: "NO_DRAFT" },
  );
});

test("setPaperApplies narrows one paper (protected too); bad ids INVALID", async () => {
  await startedDraft();
  assert.deepEqual(
    await actions.setPaperApplies({
      version: V,
      target: passportPaper,
      applies: [{ visaId: "D-2" }],
    }),
    { ok: true, version: V + 1 },
  );
  assert.deepEqual(draftStep("passport-copy:upload")?.papers[0].applicability, [
    { visaId: "D-2" },
  ]);
  assert.deepEqual(
    await actions.setPaperApplies({
      version: V + 1,
      target: passportPaper,
      applies: [{ routeId: "old" }],
    }),
    invalid,
  );
  assert.deepEqual(
    await actions.setPaperApplies({
      version: V + 1,
      target: { ...passportPaper, code: "nope" },
      applies: [],
    }),
    { ok: false, error: "NOT_FOUND" },
  );
});

test("addItem takes its conditions (checked); addSubItem copies a Documents item's conditions", async () => {
  await startedDraft();
  assert.deepEqual(
    await actions.addItem(item({ applies: [{ routeId: "old" }] })),
    invalid,
  );
  const added = await actions.addItem(item({ applies: [{ routeId: "d2" }] }));
  assert.ok(added.ok);
  assert.deepEqual(draftTask(added.id)?.steps[0].applicability, [
    { routeId: "d2" },
  ]);
  const subAdded = await actions.addSubItem({
    ...sub({ version: added.version }),
    itemId: added.id,
  });
  assert.ok(subAdded.ok);
  assert.deepEqual(draftStep(subAdded.id)?.applicability, [{ routeId: "d2" }]);
});

test("addPaper and updatePaper take conditions in the same checked write; update without them keeps them", async () => {
  await startedDraft();
  assert.deepEqual(
    await actions.addPaper({
      version: V,
      step: passportStep,
      paper: nrc(),
      applies: [{ visaId: "D-old" }],
    }),
    invalid,
  );
  const added = await actions.addPaper({
    version: V,
    step: passportStep,
    paper: nrc(),
    applies: [{ routeId: "d2" }],
  });
  assert.ok(added.ok);
  const stored = () =>
    draftStep("passport-copy:upload")?.papers.find((p) => p.code === added.code)
      ?.applicability;
  assert.deepEqual(stored(), [{ routeId: "d2" }]);
  const target = { ...passportStep, code: added.code };
  const kept = await actions.updatePaper({
    version: added.version,
    target,
    paper: nrc({ minimumFiles: 3 }),
  });
  assert.ok(kept.ok);
  assert.deepEqual(stored(), [{ routeId: "d2" }]);
  assert.deepEqual(
    await actions.updatePaper({
      version: kept.version,
      target,
      paper: nrc(),
      applies: [{ routeId: "old" }],
    }),
    invalid,
  );
  const cleared = await actions.updatePaper({
    version: kept.version,
    target,
    paper: nrc(),
    applies: [],
  });
  assert.ok(cleared.ok);
  assert.deepEqual(stored(), []);
  // Without applies an add is for everyone.
  const plain = await actions.addPaper({
    version: cleared.version,
    step: passportStep,
    paper: nrc({ title: text("Plain") }),
  });
  assert.ok(plain.ok);
  assert.deepEqual(
    draftStep("passport-copy:upload")?.papers.find((p) => p.code === plain.code)
      ?.applicability,
    [],
  );
});

test("39.1 saveText and updatePaper: guide saves through the draft; a foreign image key or Side_3 is INVALID; STALE still holds", async () => {
  await startedDraft();
  const key = "template-samples/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.jpg";
  const target = { taskKey: "passport-copy" };
  const passportText = { title: text("Passport copy"), description: null, guidance: [text("PV or PE")] };
  const sample = (k: string) => ({ samples: [{ id: "sample-1", label: text("Photo page"), image: { key: k } }] });
  assert.deepEqual(await actions.saveText({ version: V, target, text: passportText, guide: sample("students/1/x.jpg") }), {
    ok: false,
    error: "INVALID",
  });
  assert.deepEqual(await actions.saveText({ version: V, target, text: passportText, guide: sample(key) }), { ok: true, version: V + 1 });
  assert.deepEqual(draftTree()?.tasks[0].steps[0].config.guide, sample(key));
  assert.deepEqual(await actions.saveText({ version: V, target, text: passportText, guide: null }), {
    ok: false,
    error: "STALE_VERSION",
  });
  const paper = {
    title: text("Passport"), group: null, requirement: "required" as const, minimumFiles: 2,
    requiresFreshIssueDate: false, reuseEarlierEvidence: false,
  };
  const paperTarget = { taskKey: "passport-copy", stepKey: "passport-copy:upload", code: "passport" };
  assert.deepEqual(
    await actions.updatePaper({ version: V + 1, target: paperTarget, paper: { ...paper, slots: ["front", "Side_3"] } }),
    { ok: false, error: "INVALID" },
  );
  // Samples that don't match the slots: the re-validated tree refuses the save.
  assert.deepEqual(
    await actions.updatePaper({
      version: V + 1, target: paperTarget,
      paper: { ...paper, slots: ["front", "back"], guide: { samples: [{ id: "front", label: text("Front") }] } },
    }),
    { ok: false, error: "INVALID" },
  );
  assert.deepEqual(
    await actions.updatePaper({
      version: V + 1, target: paperTarget,
      paper: { ...paper, slots: ["front", "back"], guide: { samples: [{ id: "front", label: text("Front") }, { id: "back", label: text("Back"), image: { key } }] } },
    }),
    { ok: true, version: V + 2 },
  );
});
