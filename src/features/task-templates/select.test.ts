import assert from "node:assert/strict";
import { test } from "node:test";
import {
  canAllMatch,
  itemApplicability,
  matches,
  selectForPlan,
  stageApplicability,
  type Plan,
} from "./select";
import type { AppliesFilter } from "./schemas";
import {
  templateTreeSchema,
  type Filter,
  type TemplateTree,
  type TreePaper,
  type TreeStep,
  type TreeTask,
} from "./tree-schema";
import { text } from "./tree-test-utils";

// The 18.4 Applies-to rule (grill decision #4) on the user's worked example.

const aung: Plan = {
  routeId: "gks",
  visaId: "D-2",
  universityId: "1",
  universityProgramId: "yonsei-nursing",
};
const su: Plan = {
  routeId: "d4",
  visaId: "D-4",
  universityId: "2",
  universityProgramId: "sogang-language",
};
const min: Plan = {
  routeId: "d2",
  visaId: "D-2",
  universityId: "3",
  universityProgramId: "hongik-visual-design",
};

const paper = (code: string, applicability: Filter[] = []): TreePaper => ({
  code,
  requirement: "required",
  config: { title: text(code), order: 1, minimumFiles: 1 },
  applicability,
});

const step = (
  key: string,
  applicability: Filter[] = [],
  papers: TreePaper[] = [],
  parentKey: string | null = null,
): TreeStep => ({
  key,
  parentKey,
  kind: papers.length ? "upload" : "confirmation",
  sortOrder: 1,
  actor: "student",
  completion: papers.length ? "review" : "manual",
  required: true,
  content: { title: text(key) },
  config: {},
  prerequisites: [],
  applicability,
  papers,
});

const task = (
  key: string,
  stage: TreeTask["stage"],
  steps: TreeStep[],
): TreeTask => ({
  key,
  stage,
  sortOrder: 1,
  actor: "student",
  completion: "children",
  required: true,
  content: { title: text(key) },
  config: {},
  prerequisites: [],
  steps,
});

const noTopik = [{ routeId: "gks" }, { routeId: "d2" }];
const bankRoutes = [{ routeId: "d2" }, { routeId: "d4" }];

/** Documents items carry their conditions on every top-level step; elsewhere on the item's step. */
function example(): TemplateTree {
  return templateTreeSchema.parse({
    revision: 1,
    tasks: [
      task("consultation", "consultation", [step("consultation-call")]),
      task("passport-copy", "documents", [
        step("passport-copy:upload", [], [paper("passport")]),
      ]),
      task("topik", "documents", [
        step("topik:study", noTopik),
        step("topik:upload", noTopik, [paper("certificate")]),
      ]),
      task("bank-balance", "documents", [
        step("bank-balance:plan", bankRoutes),
        step("bank-balance:upload", bankRoutes, [paper("statement")]),
      ]),
      task("legalized-papers", "documents", [
        step(
          "legalized-papers:stage-originals",
          [],
          [paper("school"), paper("transcript-apostille", noTopik)],
        ),
      ]),
      task("university-application", "application", [
        step("application-submit"),
        step("nursing-health-check", [
          { routeId: "gks", universityProgramId: "yonsei-nursing" },
        ]),
        step("design-portfolio", [{ universityId: "3" }]),
        step(
          "portfolio-upload",
          [],
          [
            paper("portfolio"),
            paper("studio-sample", [
              { universityProgramId: "hongik-visual-design" },
            ]),
          ],
          "design-portfolio",
        ),
      ]),
      task("visa-application", "visa", [
        step(
          "visa-papers",
          [],
          [
            paper("passport"),
            paper("bank-statement", bankRoutes),
            paper("language-enrollment", [{ visaId: "D-4" }]),
          ],
        ),
      ]),
    ],
  });
}

/** What a plan gets, as task → step → papers keys. */
function shape(plan: Plan) {
  return Object.fromEntries(
    selectForPlan(example(), plan).tasks.map((t) => [
      t.key,
      Object.fromEntries(
        t.steps.map((s) => [s.key, s.papers.map((p) => p.code)]),
      ),
    ]),
  );
}

test("worked example: Aung (GKS, Yonsei Nursing)", () => {
  assert.deepEqual(shape(aung), {
    consultation: { "consultation-call": [] },
    "passport-copy": { "passport-copy:upload": ["passport"] },
    topik: { "topik:study": [], "topik:upload": ["certificate"] },
    "legalized-papers": {
      "legalized-papers:stage-originals": ["school", "transcript-apostille"],
    },
    "university-application": {
      "application-submit": [],
      "nursing-health-check": [],
    },
    "visa-application": { "visa-papers": ["passport"] },
  });
});

test("worked example: Su (D-4, Sogang language)", () => {
  assert.deepEqual(shape(su), {
    consultation: { "consultation-call": [] },
    "passport-copy": { "passport-copy:upload": ["passport"] },
    "bank-balance": {
      "bank-balance:plan": [],
      "bank-balance:upload": ["statement"],
    },
    "legalized-papers": { "legalized-papers:stage-originals": ["school"] },
    "university-application": { "application-submit": [] },
    "visa-application": {
      "visa-papers": ["passport", "bank-statement", "language-enrollment"],
    },
  });
});

test("worked example: Min (D-2, Hongik Visual Design)", () => {
  assert.deepEqual(shape(min), {
    consultation: { "consultation-call": [] },
    "passport-copy": { "passport-copy:upload": ["passport"] },
    topik: { "topik:study": [], "topik:upload": ["certificate"] },
    "bank-balance": {
      "bank-balance:plan": [],
      "bank-balance:upload": ["statement"],
    },
    "legalized-papers": {
      "legalized-papers:stage-originals": ["school", "transcript-apostille"],
    },
    "university-application": {
      "application-submit": [],
      "design-portfolio": [],
      "portfolio-upload": ["portfolio", "studio-sample"],
    },
    "visa-application": { "visa-papers": ["passport", "bank-statement"] },
  });
});

test("a university covers its future programs; a filtered-out parent removes its children and papers", () => {
  const later = { ...min, universityProgramId: "hongik-new-program" };
  assert.deepEqual(shape(later)["university-application"], {
    "application-submit": [],
    "design-portfolio": [],
    "portfolio-upload": ["portfolio"],
  });
  // Su's plan drops design-portfolio, so its child portfolio-upload goes too.
  assert.equal(
    "portfolio-upload" in (shape(su)["university-application"] ?? {}),
    false,
  );
});

test("selectForPlan leaves the input tree unchanged and keeps order", () => {
  const tree = example();
  const before = structuredClone(tree);
  selectForPlan(tree, su);
  assert.deepEqual(tree, before);
});

test("matches: empty list or an empty condition = everyone; all parts of one condition; any condition", () => {
  assert.equal(matches([], su), true);
  assert.equal(matches([{ routeId: "x" }, {}], su), true);
  assert.equal(matches([{ routeId: "d4", visaId: "D-2" }], su), false);
  assert.equal(matches([{ routeId: "x" }, { visaId: "D-4" }], su), true);
  assert.equal(
    matches(
      [{ universityId: "2", universityProgramId: "sogang-language" }],
      su,
    ),
    true,
  );
});

test("canAllMatch: conflicting parts, university vs program, empty lists", () => {
  const universityOf = (id: string) =>
    ({ "hongik-visual-design": "3", "sogang-language": "2" })[id];
  assert.equal(canAllMatch([], universityOf), true);
  assert.equal(canAllMatch([noTopik, []], universityOf), true);
  assert.equal(
    canAllMatch([noTopik, [{ routeId: "d4" }]], universityOf),
    false,
  );
  assert.equal(
    canAllMatch(
      [noTopik, [{ routeId: "d4" }, { routeId: "d2" }]],
      universityOf,
    ),
    true,
  );
  assert.equal(
    canAllMatch(
      [[{ universityId: "3" }], [{ universityProgramId: "sogang-language" }]],
      universityOf,
    ),
    false,
  );
  assert.equal(
    canAllMatch(
      [
        [{ universityId: "3" }],
        [{ universityProgramId: "hongik-visual-design" }],
      ],
      universityOf,
    ),
    true,
  );
  // An unknown program can't be placed: no conflict is claimed.
  assert.equal(
    canAllMatch(
      [[{ universityId: "3" }], [{ universityProgramId: "gone" }]],
      universityOf,
    ),
    true,
  );
});

test("itemApplicability: everyone if any step is for everyone, else the union without duplicates", () => {
  assert.deepEqual(
    itemApplicability([{ applicability: noTopik }, { applicability: [] }]),
    [],
  );
  assert.deepEqual(
    itemApplicability([
      { applicability: noTopik },
      { applicability: [{ routeId: "d2" }, { routeId: "d4" }] },
    ]),
    [{ routeId: "gks" }, { routeId: "d2" }, { routeId: "d4" }],
  );
  assert.deepEqual(itemApplicability([{ applicability: [{}] }]), []);
});

test("a plan without a program gets nothing that needs a university or program", () => {
  const noProgram = { routeId: "d2", visaId: "D-2" };
  assert.deepEqual(shape(noProgram)["university-application"], {
    "application-submit": [],
  });
  assert.equal(matches([{ universityId: "3" }], noProgram), false);
  assert.equal(matches([{ routeId: "d2" }], noProgram), true);
});

test("canAllMatch: a {} in a raw list meets anything", () => {
  assert.equal(
    canAllMatch([[{}], [{ routeId: "d2" }]], () => undefined),
    true,
  );
});

// 35.1: a stage's "used in" line, from its items' resolved applies.
const cond = (parts: Partial<AppliesFilter>): AppliesFilter => ({
  route: null,
  visa: null,
  university: null,
  program: null,
  ...parts,
});
const gks = cond({ route: { id: "gks", found: true } });
const d4 = cond({ route: { id: "d4", found: true } });
const d4Visa = cond({ visa: { id: "D-4", code: "D-4", found: true } });

test("stageApplicability: null when the stage has no items", () => {
  assert.equal(stageApplicability([]), null);
});

test("stageApplicability: everyone ([]) when any item is for everyone", () => {
  assert.deepEqual(stageApplicability([{ applies: [gks] }, { applies: [] }]), []);
  assert.deepEqual(stageApplicability([{ applies: [gks] }, { applies: [cond({})] }]), []);
});

test("stageApplicability: else the union of the items' conditions without duplicates", () => {
  assert.deepEqual(
    stageApplicability([
      { applies: [gks, d4Visa] },
      { applies: [{ ...gks, route: { id: "gks", found: false } }, d4] },
    ]),
    [gks, d4Visa, d4],
  );
});
