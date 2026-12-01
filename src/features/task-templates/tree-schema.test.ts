import assert from "node:assert/strict";
import { test } from "node:test";
import {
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
