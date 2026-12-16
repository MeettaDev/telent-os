import assert from "node:assert/strict";
import { test } from "node:test";
import {
  changeSummary,
  publishProblems,
  treeKeys,
  type CatalogFind,
} from "./publish";
import { templateTreeSchema, type TemplateTree } from "./tree-schema";
import { text } from "./tree-test-utils";

// 18.5 publish validation and change summary: pure, shared by the dialog's GET and the action.

const step = (
  key: string,
  extra: Partial<TemplateTree["tasks"][number]["steps"][number]> = {},
) => ({
  key,
  parentKey: null,
  kind: "confirmation" as const,
  sortOrder: 1,
  actor: "student" as const,
  completion: "manual" as const,
  required: true,
  content: { title: text(key) },
  config: {},
  prerequisites: [],
  applicability: [],
  papers: [],
  ...extra,
});

/** Two protected Documents tasks (passport, photo) and a new item "medical" with a sub-item. */
function tree(): TemplateTree {
  return templateTreeSchema.parse({
    revision: 1,
    tasks: [
      {
        key: "passport-copy",
        stage: "documents",
        sortOrder: 1,
        actor: "student",
        completion: "children",
        required: true,
        content: { title: text("Passport copy") },
        config: {},
        prerequisites: [],
        steps: [
          step("passport-copy:upload", {
            kind: "upload",
            completion: "review",
            papers: [
              {
                code: "passport",
                requirement: "required",
                config: {
                  title: text("Passport"),
                  order: 1,
                  minimumFiles: 2,
                  slots: ["front", "back"],
                },
                applicability: [],
              },
            ],
          }),
        ],
      },
      {
        key: "medical",
        stage: "documents",
        sortOrder: 2,
        actor: "student",
        completion: "children",
        required: true,
        content: { title: text("Medical") },
        config: {},
        prerequisites: [{ key: "passport-copy", state: "completed" }],
        steps: [
          step("medical:check", { applicability: [{ routeId: "d2" }] }),
          step("medical:note", {
            sortOrder: 2,
            required: false,
            applicability: [{ routeId: "d2" }],
          }),
        ],
      },
    ],
  });
}

const catalogRows: Record<
  string,
  { active: boolean; universityId: string | null }
> = {
  "route:d2": { active: true, universityId: null },
  "route:old": { active: false, universityId: null },
  "program:p1": { active: true, universityId: "3" },
  "program:gone": { active: false, universityId: "3" },
  "university:3": { active: true, universityId: null },
};
const catalog: CatalogFind = (kind, id) => catalogRows[`${kind}:${id}`];

const check = (draft: TemplateTree, base: TemplateTree | null = tree()) =>
  publishProblems(draft, {
    base,
    publishedKeys: new Set(base ? treeKeys(base) : []),
    catalog,
    protectedKeys: [
      "passport-copy",
      "passport-copy:upload",
      "passport-copy:upload/passport",
    ],
  });

test("a valid tree has no problems", () => {
  assert.deepEqual(check(tree()), []);
});

test("treeKeys: tasks, steps and <step>/<code> papers", () => {
  assert.deepEqual(treeKeys(tree()), [
    "passport-copy",
    "passport-copy:upload",
    "passport-copy:upload/passport",
    "medical",
    "medical:check",
    "medical:note",
  ]);
});

test("NO_STEPS and NO_REQUIRED_CHILDREN (task and step)", () => {
  const t = tree();
  t.tasks[1].steps.forEach((s) => (s.required = false));
  t.tasks.push({ ...structuredClone(t.tasks[1]), key: "empty", steps: [] });
  assert.deepEqual(check(t), [
    { code: "NO_STEPS", nodeKey: "empty" },
    { code: "NO_REQUIRED_CHILDREN", nodeKey: "medical" },
  ]);
  const s = tree();
  s.tasks[1].steps[0].completion = "children";
  s.tasks[1].steps[1].parentKey = "medical:check";
  assert.deepEqual(check(s), [
    { code: "NO_REQUIRED_CHILDREN", nodeKey: "medical:check" },
  ]);
});

test("CYCLE through prerequisites and children edges; MISSING_REFERENCE", () => {
  const t = tree();
  // medical (children) waits on medical:check, which waits on medical.
  t.tasks[1].steps[0].prerequisites = [{ key: "medical", state: "completed" }];
  t.tasks[1].steps[1].config = { opensAtStep: "gone-step" };
  t.tasks[1].steps[1].prerequisites = [{ key: "nope", state: "completed" }];
  const problems = check(t);
  assert.deepEqual(
    problems.filter((p) => p.code === "MISSING_REFERENCE"),
    [
      { code: "MISSING_REFERENCE", nodeKey: "medical:note", detail: "nope" },
      {
        code: "MISSING_REFERENCE",
        nodeKey: "medical:note",
        detail: "gone-step",
      },
    ],
  );
  assert.equal(problems.filter((p) => p.code === "CYCLE").length, 1);
});

test("TOO_FEW_FILES; an empty Myanmar text is not a problem (English is shown)", () => {
  const t = tree();
  const paper = t.tasks[0].steps[0].papers[0];
  paper.config.minimumFiles = 1;
  paper.config.title.mm = " ";
  t.tasks[1].content = {
    title: { en: "Medical", mm: "" },
    description: { en: "D", mm: "" },
    guidance: [{ en: "G", mm: "" }],
  };
  assert.deepEqual(check(t), [
    {
      code: "TOO_FEW_FILES",
      nodeKey: "passport-copy:upload",
      paperCode: "passport",
    },
  ]);
});

test("REQUIRED_INFORMATION and NO_PAPERS (35.4): staff-added steps only; protected steps keep their shape", () => {
  const t = tree();
  t.tasks[1].steps[0] = step("medical:check", { kind: "information", completion: "none", required: true });
  t.tasks[1].steps[1] = step("medical:note", { sortOrder: 2, kind: "upload", completion: "review", required: false });
  // A protected upload without papers and a protected required information step are left alone.
  t.tasks[0].steps.push(step("passport-copy:info", { sortOrder: 2, kind: "information", completion: "none" }));
  t.tasks[0].steps[0].papers = [];
  const protectedKeys = ["passport-copy", "passport-copy:upload", "passport-copy:info"];
  const problems = publishProblems(t, { base: t, publishedKeys: new Set(treeKeys(t)), catalog, protectedKeys });
  assert.deepEqual(problems, [
    { code: "REQUIRED_INFORMATION", nodeKey: "medical:check" },
    { code: "NO_PAPERS", nodeKey: "medical:note" },
  ]);
  // Optional information and an upload with a paper pass.
  t.tasks[1].steps[0].required = false;
  t.tasks[1].steps[1].papers = [structuredClone(tree().tasks[0].steps[0].papers[0])];
  t.tasks[1].steps[1].required = true;
  assert.deepEqual(publishProblems(t, { base: t, publishedKeys: new Set(treeKeys(t)), catalog, protectedKeys }), []);
});

test("UPLOAD_SCOPE (35.4 security N1): a staff-added upload reviewed per paper is refused; a protected one isn't", () => {
  const t = tree();
  const paper = structuredClone(t.tasks[0].steps[0].papers[0]);
  t.tasks[1].steps[0] = step("medical:check", { kind: "upload", completion: "review", config: { reviewScope: "paper" }, papers: [paper] });
  t.tasks[0].steps[0].config = { reviewScope: "paper" };
  const problems = publishProblems(t, { base: t, publishedKeys: new Set(treeKeys(t)), catalog, protectedKeys: ["passport-copy", "passport-copy:upload"] });
  assert.deepEqual(problems, [{ code: "UPLOAD_SCOPE", nodeKey: "medical:check" }]);
  // Attempt scope, or none (the review reads a missing scope as attempt), passes.
  t.tasks[1].steps[0].config = { reviewScope: "attempt" };
  assert.deepEqual(publishProblems(t, { base: t, publishedKeys: new Set(treeKeys(t)), catalog, protectedKeys: ["passport-copy", "passport-copy:upload"] }), []);
  t.tasks[1].steps[0].config = {};
  assert.deepEqual(publishProblems(t, { base: t, publishedKeys: new Set(treeKeys(t)), catalog, protectedKeys: ["passport-copy", "passport-copy:upload"] }), []);
});

test("PROTECTED_MISSING and PROTECTED_CHANGED against the base", () => {
  const t = tree();
  t.tasks[0].steps[0].papers = [];
  t.tasks[0].steps[0].kind = "information";
  t.tasks[0].completion = "manual";
  assert.deepEqual(check(t), [
    {
      code: "PROTECTED_CHANGED",
      nodeKey: "passport-copy",
      detail: "completion",
    },
    {
      code: "PROTECTED_CHANGED",
      nodeKey: "passport-copy:upload",
      detail: "kind",
    },
    {
      code: "PROTECTED_MISSING",
      nodeKey: "passport-copy:upload",
      paperCode: "passport",
    },
  ]);
  const gone = tree();
  gone.tasks.shift();
  gone.tasks[0].prerequisites = [];
  assert.deepEqual(
    check(gone).filter((p) => p.code === "PROTECTED_MISSING"),
    [
      { code: "PROTECTED_MISSING", nodeKey: "passport-copy" },
      { code: "PROTECTED_MISSING", nodeKey: "passport-copy:upload" },
      {
        code: "PROTECTED_MISSING",
        nodeKey: "passport-copy:upload",
        paperCode: "passport",
      },
    ],
  );
});

test("NOT_ALL_STUDENTS: protected node or paper, and a referenced task or step", () => {
  const t = tree();
  t.tasks[0].steps[0].applicability = [{ routeId: "d2" }];
  t.tasks[0].steps[0].papers[0].applicability = [{ routeId: "d2" }];
  assert.deepEqual(check(t), [
    { code: "NOT_ALL_STUDENTS", nodeKey: "passport-copy", detail: "protected" },
    {
      code: "NOT_ALL_STUDENTS",
      nodeKey: "passport-copy:upload",
      detail: "protected",
    },
    {
      code: "NOT_ALL_STUDENTS",
      nodeKey: "passport-copy:upload",
      paperCode: "passport",
      detail: "protected",
    },
  ]);
  const r = tree();
  r.tasks[1].steps[1].prerequisites = [
    { key: "medical:check", state: "completed" },
  ];
  assert.deepEqual(check(r), [
    {
      code: "NOT_ALL_STUDENTS",
      nodeKey: "medical:check",
      detail: "referenced",
    },
  ]);
  // A sub-step for everyone under a narrowed parent isn't for everyone.
  const sub = tree();
  sub.tasks[1].steps[1].parentKey = "medical:check";
  sub.tasks[1].steps[1].applicability = [];
  sub.tasks[0].prerequisites = [{ key: "medical:note", state: "completed" }];
  assert.deepEqual(check(sub), [
    { code: "NOT_ALL_STUDENTS", nodeKey: "medical:note", detail: "referenced" },
  ]);
});

test("BAD_APPLIES: missing, inactive, retired, program of another university", () => {
  const t = tree();
  t.tasks[1].steps[0].applicability = [
    { routeId: "old" },
    { visaId: "X" },
    { universityId: "4", universityProgramId: "p1" },
  ];
  t.tasks[0].steps[0].papers[0].applicability = [];
  t.tasks[1].steps[1].applicability = [{ universityProgramId: "gone" }];
  assert.deepEqual(check(t), [
    {
      code: "BAD_APPLIES",
      nodeKey: "medical:check",
      detail: "route:old:inactive",
    },
    { code: "BAD_APPLIES", nodeKey: "medical:check", detail: "visa:X:missing" },
    {
      code: "BAD_APPLIES",
      nodeKey: "medical:check",
      detail: "university:4:missing",
    },
    {
      code: "BAD_APPLIES",
      nodeKey: "medical:check",
      detail: "program:p1:mismatch",
    },
    {
      code: "BAD_APPLIES",
      nodeKey: "medical:note",
      detail: "program:gone:retired",
    },
  ]);
});

test("KEY_REUSED: a key outside the base that an earlier revision published", () => {
  const t = tree();
  t.tasks[1].steps[1].key = "old-step";
  const problems = publishProblems(t, {
    base: tree(),
    publishedKeys: new Set([
      ...treeKeys(tree()),
      "old-step",
      "medical:check/x",
    ]),
    catalog,
    protectedKeys: [],
  });
  assert.deepEqual(problems, [{ code: "KEY_REUSED", nodeKey: "old-step" }]);
});

test("changeSummary: added, removed, changed by key; single items fold their step", () => {
  const from = tree();
  const to = tree();
  to.tasks[0].steps[0].content.title.en = "Passport scan"; // single item: the item changes
  to.tasks[0].steps[0].papers[0].requirement = "optional";
  to.tasks[1].steps.pop();
  to.tasks[1].steps.push(step("medical:x", { sortOrder: 3 }));
  assert.deepEqual(changeSummary(from, to), [
    {
      kind: "changed",
      level: "item",
      key: "passport-copy",
      title: text("Passport copy"),
    },
    {
      kind: "changed",
      level: "paper",
      key: "passport-copy:upload/passport",
      title: text("Passport"),
    },
    {
      kind: "added",
      level: "subItem",
      key: "medical:x",
      title: text("medical:x"),
    },
    {
      kind: "removed",
      level: "subItem",
      key: "medical:note",
      title: text("medical:note"),
    },
  ]);
  assert.deepEqual(changeSummary(from, tree()), []);
});

test("changeSummary: outside Documents top-level steps are items, child steps sub-items", () => {
  const from = templateTreeSchema.parse({
    revision: 1,
    tasks: [
      {
        key: "visa-application",
        stage: "visa",
        sortOrder: 1,
        actor: "student",
        completion: "children",
        required: true,
        content: { title: text("Visa") },
        config: {},
        prerequisites: [],
        steps: [step("visa-number"), step("tb", { parentKey: "visa-number" })],
      },
    ],
  });
  assert.deepEqual(
    changeSummary(from, { revision: 1, tasks: [] }).map((c) => [
      c.level,
      c.key,
    ]),
    [
      ["item", "visa-number"],
      ["subItem", "tb"],
    ],
  );
});

test("changeSummary: a single item gaining its first sub-item shows only that sub-item added", () => {
  const from = tree();
  const to = tree();
  to.tasks[0].steps.push(step("passport-copy:extra", { sortOrder: 2 }));
  assert.deepEqual(changeSummary(from, to), [
    {
      kind: "added",
      level: "subItem",
      key: "passport-copy:extra",
      title: text("passport-copy:extra"),
    },
  ]);
});

test("changeSummary: a multi item going single shows only the removed sub-item", () => {
  const from = tree();
  const to = tree();
  to.tasks[1].steps.pop();
  assert.deepEqual(changeSummary(from, to), [
    {
      kind: "removed",
      level: "subItem",
      key: "medical:note",
      title: text("medical:note"),
    },
  ]);
  // Back again: only the re-added sub-item, and a change to the single step shows on its item.
  const single = structuredClone(to);
  single.tasks[1].steps[0].required = false;
  assert.deepEqual(
    changeSummary(to, single).map((c) => `${c.kind} ${c.level} ${c.key}`),
    ["changed item medical"],
  );
});

test("changeSummary: a move (order swap) is one changed line, not every renumbered sibling", () => {
  const from = tree();
  from.tasks[1].steps.push(
    step("medical:x", { sortOrder: 3 }),
    step("medical:y", { sortOrder: 4 }),
  );
  const to = structuredClone(from);
  // medical:y moves up past medical:x.
  to.tasks[1].steps[2].sortOrder = 4;
  to.tasks[1].steps[3].sortOrder = 3;
  assert.equal(changeSummary(from, to).length, 1);
  assert.equal(changeSummary(from, to)[0].kind, "changed");
  // Renumbering without a move is no change.
  const renumbered = structuredClone(from);
  renumbered.tasks[1].steps.forEach((s, i) => (s.sortOrder = 10 + i));
  assert.deepEqual(changeSummary(from, renumbered), []);
});

test("changeSummary: an item moved to another stage is one moved line with its new stage, both ways across Documents", () => {
  const app = (steps: ReturnType<typeof step>[]) => ({
    key: "university-application",
    stage: "application" as const,
    sortOrder: 1,
    actor: "student" as const,
    completion: "children" as const,
    required: true,
    content: { title: text("Application") },
    config: {},
    prerequisites: [],
    steps,
  });
  const visa = (steps: ReturnType<typeof step>[]) => ({
    ...app(steps),
    key: "visa-application",
    stage: "visa" as const,
  });
  const from = templateTreeSchema.parse({
    revision: 1,
    tasks: [
      ...tree().tasks,
      app([
        step("submit"),
        step("portfolio", { sortOrder: 2 }),
        step("draft", { parentKey: "portfolio" }),
      ]),
      visa([step("visa-number")]),
    ],
  });
  // Between step stages, with its sub-item.
  const between = structuredClone(from);
  const [, , application, visaTask] = between.tasks;
  const moving = application.steps.filter((s) => s.key !== "submit");
  application.steps = application.steps.filter((s) => s.key === "submit");
  moving[0].sortOrder = 2;
  visaTask.steps.push(...moving);
  assert.deepEqual(changeSummary(from, between), [
    {
      kind: "moved",
      level: "item",
      key: "portfolio",
      title: text("portfolio"),
      stage: "visa",
    },
  ]);
  // Into Documents: a new task key from the step key; the old line is not "removed".
  const intoDocuments = structuredClone(from);
  const [, , app2] = intoDocuments.tasks;
  const [portfolio, draft] = app2.steps.filter((s) => s.key !== "submit");
  app2.steps = app2.steps.filter((s) => s.key === "submit");
  intoDocuments.tasks.push({
    ...structuredClone(from.tasks[1]),
    key: "portfolio-2",
    sortOrder: 3,
    prerequisites: [],
    content: { title: text("portfolio") },
    steps: [
      { ...portfolio, sortOrder: 0 },
      { ...draft, parentKey: null, sortOrder: 1 },
    ],
  });
  assert.deepEqual(changeSummary(from, intoDocuments), [
    {
      kind: "moved",
      level: "item",
      key: "portfolio-2",
      title: text("portfolio"),
      stage: "documents",
    },
  ]);
  // Out of Documents: a single item's task goes, its step is an item of the target stage.
  const single = structuredClone(from);
  single.tasks[1].steps.pop();
  const out = structuredClone(single);
  const [medicalStep] = out.tasks[1].steps;
  out.tasks.splice(1, 1);
  out.tasks[2].steps.push({ ...medicalStep, sortOrder: 9 });
  assert.deepEqual(changeSummary(single, out), [
    {
      kind: "moved",
      level: "item",
      key: "medical:check",
      title: text("medical:check"),
      stage: "visa",
    },
  ]);
  // A stage's other items keep their lines: an edit elsewhere still shows.
  out.tasks[2].steps[0].required = false;
  assert.deepEqual(
    changeSummary(single, out).map((c) => `${c.kind} ${c.key}`),
    ["changed visa-number", "moved medical:check"],
  );
});

test("changeSummary (35.2 security): an item moved and retitled shows moved and changed; a deleted sub-item still shows", () => {
  const from = templateTreeSchema.parse({
    revision: 1,
    tasks: [
      ...tree().tasks,
      {
        key: "university-application",
        stage: "application",
        sortOrder: 1,
        actor: "student",
        completion: "children",
        required: true,
        content: { title: text("Application") },
        config: {},
        prerequisites: [],
        steps: [
          step("submit"),
          step("portfolio", { sortOrder: 2 }),
          step("draft", { parentKey: "portfolio" }),
          step("final", { parentKey: "portfolio", sortOrder: 2 }),
        ],
      },
    ],
  });
  // Into Documents, as moveToStage does it: the item's applies copied, children top-level.
  const to = structuredClone(from);
  const [, , app] = to.tasks;
  const [portfolio, draft] = app.steps.filter((s) =>
    ["portfolio", "draft"].includes(s.key),
  );
  app.steps = app.steps.filter((s) => s.key === "submit");
  portfolio.content.title.en = "Portfolio (new)";
  to.tasks.push({
    ...structuredClone(from.tasks[1]),
    key: "portfolio-2",
    sortOrder: 3,
    prerequisites: [],
    content: structuredClone(portfolio.content),
    steps: [
      { ...portfolio, sortOrder: 0 },
      { ...draft, parentKey: null, sortOrder: 1 },
    ],
  });
  assert.deepEqual(
    changeSummary(from, to).map((c) => `${c.kind} ${c.level} ${c.key}`),
    [
      "moved item portfolio-2",
      "changed item portfolio-2",
      "removed subItem final",
    ],
  );
});

// ---- 35.3 staff stages ----

const BUILT_INS = [
  "consultation",
  "documents",
  "application",
  "visa",
  "arrival",
  "study",
];
const stageList = (...keys: string[]) =>
  keys.map((key) =>
    key.startsWith("stage-")
      ? { key, custom: { title: text(key), icon: "house" as const } }
      : { key, custom: null },
  );

test("publish guard: a staff stage holding items is NEW_STAGE; built-ins out of enum order is one STAGE_ORDER; an empty staff stage publishes", () => {
  const empty = tree();
  empty.stages = stageList(...BUILT_INS, "stage-lang");
  assert.deepEqual(check(empty), []);
  const holding = templateTreeSchema.parse({ ...empty, tasks: empty.tasks });
  holding.tasks[1].stage = "stage-lang";
  assert.deepEqual(check(holding), [
    { code: "NEW_STAGE", nodeKey: "stage-lang" },
  ]);
  const reordered = tree();
  reordered.stages = stageList(
    "consultation",
    "stage-lang",
    "visa",
    "documents",
    "application",
    "arrival",
    "study",
  );
  assert.deepEqual(check(reordered), [{ code: "STAGE_ORDER" }]);
  // A staff stage between built-ins in order is fine.
  reordered.stages = stageList(
    "consultation",
    "documents",
    "stage-lang",
    "application",
    "visa",
    "arrival",
    "study",
  );
  assert.deepEqual(check(reordered), []);
});

test("changeSummary: stage lines (added, removed, changed, moved); staff stage items are items; the default list equals no list", () => {
  const from = tree();
  from.stages = stageList(
    ...BUILT_INS,
    "stage-old",
    "stage-keep",
    "stage-rename",
  );
  const to = structuredClone(from);
  to.stages = stageList(
    "consultation",
    "documents",
    "stage-keep",
    "application",
    "visa",
    "arrival",
    "study",
    "stage-rename",
    "stage-new",
  );
  to.stages[7] = {
    key: "stage-rename",
    custom: { title: text("Renamed"), icon: "plane" },
  };
  assert.deepEqual(changeSummary(from, to), [
    {
      kind: "moved",
      level: "stage",
      key: "stage-keep",
      title: text("stage-keep"),
    },
    {
      kind: "changed",
      level: "stage",
      key: "stage-rename",
      title: text("Renamed"),
    },
    {
      kind: "added",
      level: "stage",
      key: "stage-new",
      title: text("stage-new"),
    },
    {
      kind: "removed",
      level: "stage",
      key: "stage-old",
      title: text("stage-old"),
    },
  ]);
  // A built-in swap is one line (either of the two; the LCS keeps visa): its key as the title.
  const swapped = tree();
  swapped.stages = stageList(
    "consultation",
    "documents",
    "visa",
    "application",
    "arrival",
    "study",
  );
  assert.deepEqual(
    changeSummary(tree(), swapped).map(
      (c) => `${c.kind} ${c.level} ${c.key} ${c.title.en}`,
    ),
    ["moved stage application application"],
  );
  const explicit = tree();
  explicit.stages = stageList(...BUILT_INS);
  assert.deepEqual(changeSummary(tree(), explicit), []);
  // A Documents item moved to a staff stage: one moved line; its sub-items are its steps.
  const moved = structuredClone(explicit);
  moved.stages = stageList(...BUILT_INS, "stage-lang");
  moved.tasks[1].stage = "stage-lang";
  assert.deepEqual(
    changeSummary(explicit, moved).map(
      (c) => `${c.kind} ${c.level} ${c.key} ${c.stage ?? ""}`,
    ),
    ["moved item medical stage-lang", "added stage stage-lang "],
  );
  const grown = structuredClone(moved);
  grown.tasks[1].steps.push(step("medical:more", { sortOrder: 3 }));
  assert.deepEqual(
    changeSummary(moved, grown).map((c) => `${c.kind} ${c.level} ${c.key}`),
    ["added subItem medical:more"],
  );
});
