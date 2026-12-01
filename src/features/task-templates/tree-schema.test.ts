import assert from "node:assert/strict";
import { test } from "node:test";
import {
  PROTECTED_KEYS,
  TREE_LIMITS,
  addItemInputSchema,
  isProtected,
  paperFieldsSchema,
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
