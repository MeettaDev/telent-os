import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import {
  PROTECTED_KEYS,
  SLOT_ID_PATTERN,
  TEMPLATE_SAMPLE_KEY,
  slotIdSchema,
  TEXT_LIMITS,
  TREE_LIMITS,
  addItemInputSchema,
  addSubItemInputSchema,
  isProtected,
  paperFieldsSchema,
  stagesOf,
  taskPerItem,
  templateTreeSchema,
  textInputSchema,
  type TemplateTree,
} from "./tree-schema";
import { sampleTree, text } from "./tree-test-utils";

const rejects = (mutate: (tree: TemplateTree) => void) => {
  const tree = sampleTree();
  mutate(tree);
  assert.equal(templateTreeSchema.safeParse(tree).success, false);
};

test("tree schema: parses a master in revision 1's shape without losing anything", () => {
  const tree = sampleTree();
  assert.deepEqual(templateTreeSchema.parse(tree), tree);
});

test("tree schema: rejects unknown keys at every level", () => {
  rejects((t) => Object.assign(t, { extra: 1 }));
  rejects((t) => Object.assign(t.tasks[0], { extra: 1 }));
  rejects((t) => Object.assign(t.tasks[0].content, { extra: 1 }));
  rejects((t) => Object.assign(t.tasks[0].content.title, { fr: "x" }));
  rejects((t) => Object.assign(t.tasks[0].config, { extra: 1 }));
  rejects((t) => Object.assign(t.tasks[0].steps[0], { extra: 1 }));
  rejects((t) => Object.assign(t.tasks[0].steps[0].config, { script: "x" }));
  rejects((t) => Object.assign(t.tasks[0].steps[0].papers[0], { extra: 1 }));
  rejects((t) =>
    Object.assign(t.tasks[0].steps[0].papers[0].config, { extra: 1 }),
  );
  rejects((t) =>
    Object.assign(t.tasks[1].steps[0].applicability[0], { extra: 1 }),
  );
  rejects((t) => Object.assign(t.tasks[1].prerequisites[0], { extra: 1 }));
});

test("tree schema: caps text and requires English titles", () => {
  rejects((t) =>
    Object.assign(t.tasks[0].content.title, { en: "x".repeat(201) }),
  );
  rejects((t) => Object.assign(t.tasks[0].content.title, { en: "   " }));
  rejects((t) =>
    Object.assign(t.tasks[0].content, { guidance: Array(21).fill(text("x")) }),
  );
  rejects((t) =>
    Object.assign(t.tasks[1].steps[0].content, {
      description: text("x".repeat(2001)),
    }),
  );
  // Myanmar may be empty in a draft.
  const tree = sampleTree();
  tree.tasks[0].content.title.mm = "";
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
});

test("tree schema: only https URLs", () => {
  rejects((t) =>
    Object.assign(t.tasks[1].steps[0].config, {
      portalUrl: "http://www.visa.go.kr/",
    }),
  );
  rejects((t) =>
    Object.assign(t.tasks[1].steps[0].config, {
      portalUrl: "javascript:alert(1)",
    }),
  );
});

test("tree schema: enums come from the shared enum schemas", () => {
  rejects((t) => Object.assign(t.tasks[0], { stage: "graduation" }));
  rejects((t) => Object.assign(t.tasks[0].steps[0], { kind: "video" }));
  rejects((t) => Object.assign(t.tasks[0], { actor: "parent" }));
  rejects((t) => Object.assign(t.tasks[0].steps[0], { completion: "auto" }));
  rejects((t) =>
    Object.assign(t.tasks[0].steps[0].papers[0], { requirement: "maybe" }),
  );
});

test("tree schema: keys are unique and sub-steps hang off a top-level step of their task", () => {
  rejects((t) => Object.assign(t.tasks[1], { key: "passport-copy" }));
  rejects((t) =>
    Object.assign(t.tasks[1].steps[1], { key: "passport-copy:upload" }),
  );
  rejects((t) =>
    t.tasks[0].steps[0].papers.push({ ...t.tasks[0].steps[0].papers[0] }),
  );
  rejects((t) =>
    Object.assign(t.tasks[1].steps[1], { parentKey: "passport-copy:upload" }),
  );
  rejects((t) =>
    Object.assign(t.tasks[1].steps[0], { parentKey: "school-interview" }),
  );
  rejects((t) => Object.assign(t.tasks[0], { key: "Passport Copy" }));
});

test("text input: description null and guidance [] mean none; strict", () => {
  const input = { title: text("T"), description: null, guidance: [] };
  assert.deepEqual(textInputSchema.parse(input), input);
  assert.equal(
    textInputSchema.safeParse({ ...input, extra: 1 }).success,
    false,
  );
  assert.equal(
    textInputSchema.safeParse({ ...input, guidance: [{ en: "", mm: "x" }] })
      .success,
    false,
  );
});

test("tree schema: total caps and the byte cap keep a save below the 1 MiB CHECK", () => {
  rejects((t) => {
    const [task] = t.tasks;
    t.tasks = Array.from({ length: TREE_LIMITS.tasks + 1 }, (_, i) => ({
      ...task,
      key: `task-${i}`,
      steps: task.steps.map((s) => ({ ...s, key: `task-${i}:step` })),
    }));
  });
  rejects((t) => {
    const [step] = t.tasks[0].steps;
    t.tasks[0].steps = Array.from({ length: 200 }, (_, i) => ({
      ...step,
      key: `passport-copy:s${i}`,
      papers: [],
    }));
    t.tasks[1].steps = Array.from({ length: 201 }, (_, i) => ({
      ...t.tasks[1].steps[0],
      key: `a-${i}`,
    }));
  });
  rejects((t) => {
    const step = t.tasks[0].steps[0];
    step.papers = Array.from({ length: 100 }, (_, i) => ({
      ...step.papers[0],
      code: `p-${i}`,
    }));
    t.tasks[0].steps = Array.from({ length: 11 }, (_, i) => ({
      ...step,
      key: `passport-copy:s${i}`,
    }));
  });
  // Under every count cap, but long text pushes it over the byte cap.
  rejects((t) => {
    const long = text("x".repeat(1990));
    const line = text("y".repeat(490));
    t.tasks[1].steps = Array.from({ length: 200 }, (_, i) => ({
      ...t.tasks[1].steps[0],
      key: `a-${i}`,
      content: { title: text("T"), description: long, guidance: [line, line] },
    }));
  });
});

test("protected keys: tasks and steps by key, papers by step key and code", () => {
  assert.equal(isProtected("passport-copy"), true);
  assert.equal(isProtected("passport-copy:upload"), true);
  assert.equal(isProtected("visa-papers", "tb"), true);
  assert.equal(isProtected("passport-copy:upload", "passport"), false);
  assert.equal(isProtected("legalized-papers:stage-notary", "your-nrc"), false);
  assert.equal(isProtected("toString"), false);
  // 11 tasks + 46 steps + 5 visa papers.
  assert.equal(Object.keys(PROTECTED_KEYS).length, 62);
});

test("add inputs: actor defaults to student; only a milestone may be for meetta, a university or the embassy", () => {
  const base = { version: 1, stage: "visa", required: true, title: text("T") };
  assert.equal(
    addItemInputSchema.parse({ ...base, kind: "upload" }).actor,
    "student",
  );
  assert.equal(
    addItemInputSchema.safeParse({ ...base, kind: "upload", actor: "embassy" })
      .success,
    false,
  );
  assert.equal(
    addItemInputSchema.safeParse({
      ...base,
      kind: "external_milestone",
      actor: "embassy",
    }).success,
    true,
  );
  assert.equal(
    addItemInputSchema.safeParse({ ...base, kind: "goal_check_in" }).success,
    false,
  );
  assert.equal(
    addItemInputSchema.safeParse({ ...base, kind: "upload", actor: "system" })
      .success,
    false,
  );
});

test("add inputs (35.4): an information item is never required; other kinds keep Required", () => {
  const base = { version: 1, stage: "visa", required: true, title: text("T") };
  assert.equal(addItemInputSchema.parse({ ...base, kind: "information" }).required, false);
  assert.equal(addItemInputSchema.parse({ ...base, kind: "confirmation" }).required, true);
  const sub = { version: 1, itemId: "uat-item", required: true, title: text("T") };
  assert.equal(addSubItemInputSchema.parse({ ...sub, kind: "information" }).required, false);
  assert.equal(addSubItemInputSchema.parse({ ...sub, kind: "upload" }).required, true);
});

test("paper fields: minimumFiles at least max(1, slots); unique slots; strict", () => {
  const paper = {
    title: text("NRC"),
    group: null,
    requirement: "required",
    slots: ["front", "back"],
    minimumFiles: 2,
    requiresFreshIssueDate: false,
    reuseEarlierEvidence: false,
  };
  assert.equal(paperFieldsSchema.safeParse(paper).success, true);
  for (const bad of [
    { ...paper, minimumFiles: 1 },
    { ...paper, slots: [], minimumFiles: 0 },
    { ...paper, slots: ["front", "front"] },
    { ...paper, extra: 1 },
  ])
    assert.equal(paperFieldsSchema.safeParse(bad).success, false);
});

// ---- 35.3 staff stages ----

const BUILT_IN = [
  "consultation",
  "documents",
  "application",
  "visa",
  "arrival",
  "study",
].map((key) => ({ key, custom: null }));
const language = {
  key: "stage-language-course",
  custom: { title: text("Language course"), icon: "book-open" as const },
};
const withStages = (stages: unknown[]) => ({ ...sampleTree(), stages });

test("stages: absent = the six built-ins in enum order; a list with staff stages parses", () => {
  assert.deepEqual(stagesOf(sampleTree()), BUILT_IN);
  const tree = templateTreeSchema.parse(
    withStages([...BUILT_IN.slice(0, 2), language, ...BUILT_IN.slice(2)]),
  );
  assert.deepEqual(
    stagesOf(tree).map((s) => s.key),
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
  // A task may sit in a staff stage; the built-ins may be reordered (Publish guards that).
  tree.tasks[0].stage = "stage-language-course";
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
  const reordered = withStages([
    BUILT_IN[0],
    BUILT_IN[2],
    BUILT_IN[1],
    ...BUILT_IN.slice(3),
  ]);
  assert.equal(templateTreeSchema.safeParse(reordered).success, true);
  assert.equal(taskPerItem("documents"), true);
  assert.equal(taskPerItem("stage-language-course"), true);
  assert.equal(taskPerItem("visa"), false);
});

test("stages refinements: built-ins present with custom null, staff keys have custom, unique, consultation first, tasks in the list, at most 12", () => {
  const bad = (stages: unknown[], change?: (tree: TemplateTree) => void) => {
    const tree = withStages(stages) as TemplateTree;
    change?.(tree);
    assert.equal(
      templateTreeSchema.safeParse(tree).success,
      false,
      JSON.stringify(stages).slice(0, 80),
    );
  };
  bad(BUILT_IN.slice(0, 5)); // a built-in missing
  bad([...BUILT_IN.slice(0, 5), { key: "study", custom: language.custom }]);
  bad([...BUILT_IN, { key: "stage-x", custom: null }]);
  bad([...BUILT_IN, { key: "other", custom: language.custom }]);
  bad([...BUILT_IN, language, language]);
  bad([BUILT_IN[1], BUILT_IN[0], ...BUILT_IN.slice(2)]);
  bad([...BUILT_IN, language], (tree) => {
    tree.tasks[0].stage = "stage-gone";
  });
  bad([...BUILT_IN], (tree) => {
    tree.tasks[0].stage = "stage-language-course";
  });
  // Without a list only the built-ins exist.
  rejects((t) => (t.tasks[0].stage = "stage-language-course"));
  const many = Array.from({ length: 6 }, (_, i) => ({
    ...language,
    key: `stage-s${i}`,
  }));
  assert.equal(
    templateTreeSchema.safeParse(withStages([...BUILT_IN, ...many])).success,
    true,
  );
  bad([...BUILT_IN, ...many, { ...language, key: "stage-s6" }]);
  bad([
    ...BUILT_IN,
    { ...language, custom: { ...language.custom, icon: "rocket" } },
  ]);
});

// ---- 39.1 upload guidance: slot ids, guide, per-paper checks, sample keys ----

test("39.1 slotId: the same rule as the SQL CHECK submission_file_paper_side_slot", () => {
  const sql = readFileSync(
    new URL("../../../../meetta-v3/docs/sql/39.1-paper-sides.sql", import.meta.url),
    "utf8",
  );
  assert.match(sql, /char_length\(side\) BETWEEN 1 AND 40 AND side ~ '\^\[a-z0-9\]\+\(-\[a-z0-9\]\+\)\*\$'/);
  assert.equal(SLOT_ID_PATTERN.source, "^[a-z0-9]+(-[a-z0-9]+)*$");
  for (const ok of ["front", "back", "side-3", "a".repeat(40)])
    assert.equal(slotIdSchema.safeParse(ok).success, true, ok);
  for (const bad of ["Side_3", "side_3", "Side 3", "", "a".repeat(41), "side--3", "-side", "side-"])
    assert.equal(slotIdSchema.safeParse(bad).success, false, bad);
});

const KEY = "template-samples/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.jpg";
const paperOf = (t: TemplateTree) => t.tasks[0].steps[0].papers[0];

test("39.1 tree: slot ids, guide on steps and papers, per-paper checks", () => {
  const tree = sampleTree();
  const paper = paperOf(tree);
  paper.config.slots = ["front", "back", "side-3"];
  paper.config.guide = {
    preparation: text("Flatten it"),
    samples: [
      { id: "front", label: text("Front"), image: { key: KEY } },
      { id: "back", label: text("Back") },
      { id: "side-3", label: text("Stamp page"), image: { key: KEY.replace(".jpg", ".png") } },
    ],
    waitTips: [text("We check within 2 days")],
  };
  paper.config.preparationChecks = [{ id: "check-1", label: text("Stamp visible") }];
  const step = tree.tasks[0].steps[0];
  step.config.guide = { samples: [{ id: "sample-1", label: text("Example"), image: { key: KEY } }] };
  step.config.preparationChecks = [
    { id: "check-1-1", label: "Names match" },
    { id: "check-2", label: text("Clear") },
  ];
  assert.deepEqual(templateTreeSchema.parse(tree), tree);

  rejects((t) => (paperOf(t).config.slots = ["front", "Side_3"]));
  rejects((t) => (paperOf(t).config.guide = { samples: [{ id: "x", label: text("x"), image: { key: "students/1/a.jpg" } }] }));
  rejects((t) => (paperOf(t).config.guide = { samples: [{ id: "x", label: text("x"), image: { key: KEY.replace(".jpg", ".jpeg") } }] }));
  rejects((t) => (t.tasks[0].steps[0].config.guide = { waitTips: Array(7).fill(text("x")) }));
  rejects((t) => (t.tasks[0].steps[0].config.guide = { preparation: text("x".repeat(2001)) }));
  rejects((t) => (t.tasks[0].steps[0].config.guide = { extra: 1 } as never));
  // A slot paper's samples are exactly its slots, in order.
  rejects((t) => (paperOf(t).config.guide = { samples: [{ id: "front", label: text("Front") }] }));
  rejects((t) => (paperOf(t).config.guide = { samples: [{ id: "back", label: text("B") }, { id: "front", label: text("F") }] }));
  // A free gallery: at most 8, unique ids.
  rejects((t) => {
    delete paperOf(t).config.slots;
    paperOf(t).config.guide = { samples: Array.from({ length: 9 }, (_, i) => ({ id: `sample-${i + 1}`, label: text("x") })) };
  });
  rejects((t) => (t.tasks[0].steps[0].config.guide = { samples: [{ id: "sample-1", label: text("a") }, { id: "sample-1", label: text("b") }] }));
  // Per-paper checks: check-<n>, unique, at most 20.
  rejects((t) => (paperOf(t).config.preparationChecks = [{ id: "guidance-1", label: text("x") }]));
  rejects((t) => (paperOf(t).config.preparationChecks = [{ id: "check-1", label: text("a") }, { id: "check-1", label: text("b") }]));
  rejects((t) => (paperOf(t).config.preparationChecks = Array.from({ length: 21 }, (_, i) => ({ id: `check-${i + 1}`, label: text("x") }))));
  // Stage check ids: at most 40 characters, unique.
  rejects((t) => (t.tasks[0].steps[0].config.preparationChecks = [{ id: `check-${"1".repeat(40)}`, label: "x" }]));
  rejects((t) => (t.tasks[0].steps[0].config.preparationChecks = [{ id: "check-1", label: "a" }, { id: "check-1", label: "b" }]));
  // Stage check ids are lowercase slot-style ids (the Fix reason pattern), never Check_A.
  for (const id of ["Check_A", "check_1", "CHECK-1", "check--1"])
    rejects((t) => (t.tasks[0].steps[0].config.preparationChecks = [{ id, label: "x" }]));
});

test("39 titles: guide.checkTitle and guide.waitTitle on steps and papers (user's ask 2026-12-18)", () => {
  const tree = sampleTree();
  // Absent titles: the app's defaults.
  tree.tasks[0].steps[0].config.guide = { waitTips: [text("Two days")] };
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
  tree.tasks[0].steps[0].config.guide = { checkTitle: text("Before you send"), waitTitle: { en: "Meanwhile", mm: "" } };
  paperOf(tree).config.guide = { checkTitle: text("Look for"), waitTitle: text("Next") };
  assert.deepEqual(templateTreeSchema.parse(tree), tree);
  // At the title limit: kept; over it: refused.
  tree.tasks[0].steps[0].config.guide = { checkTitle: { en: "x".repeat(200), mm: "x".repeat(200) } };
  assert.equal(templateTreeSchema.safeParse(tree).success, true);
  rejects((t) => (t.tasks[0].steps[0].config.guide = { checkTitle: { en: "x".repeat(201), mm: "" } }));
  rejects((t) => (paperOf(t).config.guide = { waitTitle: { en: "x", mm: "x".repeat(201) } }));
  // English required when the object is present; shape strict.
  rejects((t) => (paperOf(t).config.guide = { checkTitle: { en: " ", mm: "x" } }));
  rejects((t) => (paperOf(t).config.guide = { waitTitle: "While you wait" } as never));
  rejects((t) => (paperOf(t).config.guide = { checkTitle: { en: "x", mm: "", extra: 1 } } as never));
  assert.equal(
    paperFieldsSchema.safeParse({
      title: text("NRC"), group: null, requirement: "required", slots: [], minimumFiles: 1,
      requiresFreshIssueDate: false, reuseEarlierEvidence: false,
      guide: { checkTitle: { en: "x".repeat(201), mm: "" } },
    }).success,
    false,
  );
});

test("39 titles: the same 200-character cap as the meetta-v3 guide reader", () => {
  const reader = readFileSync(
    new URL("../../../../meetta-v3/server/evidence/guide.ts", import.meta.url),
    "utf8",
  );
  const line = reader.match(/const titleSchema = (.*);/)?.[1] ?? "";
  assert.match(line, /en: z\.string\(\)\.trim\(\)\.min\(1\)\.max\((\d+)\)/);
  assert.match(line, /mm: z\.string\(\)\.max\((\d+)\)\.nullish\(\)/);
  for (const [, max] of line.matchAll(/max\((\d+)\)/g)) assert.equal(Number(max), TEXT_LIMITS.title);
  assert.equal(TEXT_LIMITS.title, 200);
  assert.match(reader, /checkTitle: titleSchema/);
  assert.match(reader, /waitTitle: titleSchema/);
});

test("39.1 paperFieldsSchema: slot ids and the guide fields", () => {
  const fields = {
    title: text("NRC"),
    group: null,
    requirement: "required" as const,
    slots: ["front", "back", "side-3"],
    minimumFiles: 3,
    requiresFreshIssueDate: false,
    reuseEarlierEvidence: false,
  };
  assert.equal(paperFieldsSchema.safeParse(fields).success, true);
  assert.equal(paperFieldsSchema.safeParse({ ...fields, slots: ["Side_3"], minimumFiles: 1 }).success, false);
  assert.equal(
    paperFieldsSchema.safeParse({ ...fields, guide: null, preparationChecks: [{ id: "check-1", label: text("x") }] }).success,
    true,
  );
  assert.equal(TEMPLATE_SAMPLE_KEY.test(KEY), true);
  assert.equal(TEMPLATE_SAMPLE_KEY.test(`x${KEY}`), false);
});
