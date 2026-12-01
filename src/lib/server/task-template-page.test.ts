import assert from "node:assert/strict";
import { before, test } from "node:test";
import { templatePageSchema } from "@/features/task-templates/schemas";
import { sampleTree, text } from "@/features/task-templates/tree-test-utils";
import { testEnv } from "./auth-test-utils";
import type { PageReader } from "./task-templates";

let templates: typeof import("./task-templates");

before(async () => {
  Object.assign(process.env, testEnv);
  templates = await import("./task-templates");
});

/** The sample plus a Documents task with several steps (TOPIK-like). */
function tree() {
  const t = sampleTree();
  const topik = structuredClone(t.tasks[0]);
  topik.key = "topik";
  topik.sortOrder = 0;
  topik.content = { title: text("TOPIK") };
  topik.steps = [
    { ...topik.steps[0], key: "topik:take", sortOrder: 2, papers: [] },
    { ...topik.steps[0], key: "topik:register", sortOrder: 1, papers: [] },
  ];
  t.tasks.push(topik);
  return t;
}

const published = new Date("2026-11-27T04:51:45.387Z");
const live = {
  revision: 1,
  tree: tree(),
  version: 1,
  updatedAt: new Date("2026-12-01T05:03:40.821Z"),
  updatedByName: "Seeder",
  publishedAt: published,
};

function reader(
  rows: unknown[],
  catalog: unknown[] = [],
): PageReader & {
  catalogCalls: number;
} {
  const r = {
    catalogCalls: 0,
    revisions: async () => rows,
    catalog: async () => {
      r.catalogCalls++;
      return catalog;
    },
  };
  return r;
}

test("page: from the live revision when there is no draft; six stages in journey order", async () => {
  const page = await templates.getTemplatePage(reader([live]));
  assert.ok(page);
  templatePageSchema.parse(page);
  assert.equal(page.liveRevision, 1);
  assert.equal(page.publishedAt, published.toISOString());
  assert.equal(page.draft, null);
  assert.deepEqual(
    page.stages.map((s) => [s.stage, s.items.length]),
    [
      ["consultation", 0],
      ["documents", 2],
      ["application", 1],
      ["visa", 0],
      ["arrival", 0],
      ["study", 0],
    ],
  );
});

test("page: a Documents task with several steps is an item whose sub-items are its steps by order", async () => {
  const page = await templates.getTemplatePage(reader([live]));
  const [topik] = page!.stages[1].items;
  assert.equal(topik.id, "topik");
  assert.equal(topik.taskKey, "topik");
  assert.equal(topik.stepKey, null);
  assert.equal(topik.kind, null);
  assert.equal(topik.completion, "children");
  assert.deepEqual(topik.text, {
    title: text("TOPIK"),
    description: null,
    guidance: [],
  });
  assert.deepEqual(topik.papers, []);
  assert.deepEqual(
    topik.subItems.map((s) => [s.id, s.taskKey, s.stepKey]),
    [
      ["topik:register", "topik", "topik:register"],
      ["topik:take", "topik", "topik:take"],
    ],
  );
});

test("page: a single-step Documents task has no sub-items and carries its step's fields and papers", async () => {
  const page = await templates.getTemplatePage(reader([live]));
  const passport = page!.stages[1].items[1];
  assert.equal(passport.id, "passport-copy");
  assert.equal(passport.taskKey, "passport-copy");
  assert.equal(passport.stepKey, "passport-copy:upload");
  assert.equal(passport.kind, "upload");
  assert.equal(passport.completion, "review");
  assert.deepEqual(passport.subItems, []);
  assert.deepEqual(passport.text.guidance, [text("PV or PE")]);
  assert.deepEqual(passport.papers, [
    {
      code: "passport",
      title: text("Passport"),
      group: null,
      order: 1,
      requirement: "required",
      slots: ["front", "back"],
      minimumFiles: 1,
      requiresFreshIssueDate: false,
      reuseEarlierEvidence: false,
      applies: [],
      protected: false,
    },
  ]);
});

test("page: in other stages items are the task's top-level steps and sub-items their child steps; applies resolved", async () => {
  const page = await templates.getTemplatePage(
    reader(
      [live],
      [
        {
          kind: "route",
          id: "care",
          label: null,
          university: null,
          retired: false,
        },
      ],
    ),
  );
  const [submit] = page!.stages[2].items;
  assert.equal(submit.id, "application-submit");
  assert.equal(submit.taskKey, "university-application");
  assert.equal(submit.stepKey, "application-submit");
  assert.deepEqual(submit.text.description, text("Send it"));
  assert.deepEqual(submit.applies, [
    { route: { id: "care", found: true }, visa: null, program: null },
  ]);
  assert.deepEqual(
    submit.subItems.map((s) => [s.id, s.kind, s.actor]),
    [["school-interview", "appointment", "university"]],
  );
});

test("page: the draft wins over the live revision and carries its version and editor", async () => {
  const draftTree = tree();
  draftTree.tasks[0].content.title = text("Passport (edited)");
  const draft = {
    ...live,
    revision: null,
    tree: draftTree,
    version: 4,
    updatedByName: "Hsu Wai",
    publishedAt: null,
  };
  const page = await templates.getTemplatePage(reader([draft, live]));
  assert.equal(page!.liveRevision, 1);
  assert.deepEqual(page!.draft, {
    version: 4,
    updatedAt: live.updatedAt.toISOString(),
    updatedByName: "Hsu Wai",
  });
  assert.equal(page!.stages[1].items[1].text.title.en, "Passport (edited)");
});

test("page: null when nothing is published; a stored tree that breaks the schema throws", async () => {
  assert.equal(await templates.getTemplatePage(reader([])), null);
  const broken = { ...live, tree: { ...tree(), extra: true } };
  await assert.rejects(templates.getTemplatePage(reader([broken])));
});

// GET /api/task-templates/master/page is staffJson over getTemplatePage.
test("page route: 401 before any read when signed out; 200 for staff; 404 when nothing is published", async () => {
  const { createTestAuth, insertUser, signIn } =
    await import("./auth-test-utils");
  const { createStaffGuards } = await import("./staff");
  const { staffJson } = await import("./staff-json");
  const t = await createTestAuth();
  let headers = new Headers();
  const { getStaff } = createStaffGuards(() =>
    t.auth.api.getSession({ headers }),
  );
  let reads = 0;
  const counted = (rows: unknown[]): PageReader => ({
    ...reader(rows),
    revisions: async () => (reads++, rows),
  });

  const signedOut = await staffJson(getStaff, () =>
    templates.getTemplatePage(counted([live])),
  );
  assert.equal(signedOut.status, 401);
  assert.equal(signedOut.headers.get("cache-control"), "no-store");
  assert.equal(reads, 0);

  await insertUser(t.auth, {
    email: "admin@meetta.test",
    role: "admin",
    password: "correct-horse",
  });
  headers = await signIn(t.auth, "admin@meetta.test", "correct-horse");
  const ok = await staffJson(getStaff, () =>
    templates.getTemplatePage(counted([live])),
  );
  assert.equal(ok.status, 200);
  assert.equal(templatePageSchema.parse(await ok.json()).liveRevision, 1);
  const none = await staffJson(getStaff, () =>
    templates.getTemplatePage(counted([])),
  );
  assert.equal(none.status, 404);
});

// Applies to, resolved from the live catalog in one read (moved from the 18.1 detail tests).
const catalogRows = [
  { kind: "route", id: "care", label: null, university: null, retired: false },
  {
    kind: "visa",
    id: "D-2-1",
    label: "D-2-1",
    university: null,
    retired: false,
  },
  {
    kind: "program",
    id: "hanyang-ba",
    label: "Business",
    university: "Hanyang University",
    retired: false,
  },
  {
    kind: "program",
    id: "old-program",
    label: "Old",
    university: "Ajou University",
    retired: true,
  },
];

test("page: paper applies resolve found, retired and missing ids with one catalog read", async () => {
  const t = tree();
  t.tasks[0].steps[0].papers[0].applicability = [
    { routeId: "care", visaId: "D-2-1", universityProgramId: "hanyang-ba" },
    { universityProgramId: "old-program" },
    { routeId: "gone" },
    { universityProgramId: "ghost" },
  ];
  const r = reader([{ ...live, tree: t }], catalogRows);
  const page = await templates.getTemplatePage(r);
  assert.deepEqual(page!.stages[1].items[1].papers[0].applies, [
    {
      route: { id: "care", found: true },
      visa: { id: "D-2-1", code: "D-2-1", found: true },
      program: {
        id: "hanyang-ba",
        universityName: "Hanyang University",
        programName: "Business",
        retired: false,
        found: true,
      },
    },
    {
      route: null,
      visa: null,
      program: {
        id: "old-program",
        universityName: "Ajou University",
        programName: "Old",
        retired: true,
        found: true,
      },
    },
    { route: { id: "gone", found: false }, visa: null, program: null },
    {
      route: null,
      visa: null,
      program: {
        id: "ghost",
        universityName: null,
        programName: null,
        retired: false,
        found: false,
      },
    },
  ]);
  assert.equal(r.catalogCalls, 1);
});

test("page: no catalog read when nothing is filtered; a filter with no parts means all students", async () => {
  const unfiltered = tree();
  unfiltered.tasks[1].steps[0].applicability = [];
  const plain = reader([{ ...live, tree: unfiltered }]);
  const t = tree();
  t.tasks[1].steps[0].applicability = [{ routeId: "care" }, {}];
  const empty = reader([{ ...live, tree: t }]);
  await templates.getTemplatePage(plain);
  const page = await templates.getTemplatePage(empty);
  assert.equal(plain.catalogCalls, 0);
  assert.equal(empty.catalogCalls, 0);
  assert.deepEqual(page!.stages[2].items[0].applies, []);
});

test("page: a Documents task applies where its top-level steps do (all students if any step is for all)", async () => {
  const t = tree();
  const [register, take] = t.tasks[2].steps;
  register.applicability = [{ routeId: "care" }];
  take.applicability = [{ routeId: "care" }, { visaId: "D-2-1" }];
  const filtered = await templates.getTemplatePage(
    reader([{ ...live, tree: t }], catalogRows),
  );
  assert.deepEqual(
    filtered!.stages[1].items[0].applies.map((f) => [f.route?.id, f.visa?.id]),
    [
      ["care", undefined],
      [undefined, "D-2-1"],
    ],
  );
  take.applicability = [];
  const all = await templates.getTemplatePage(
    reader([{ ...live, tree: t }], catalogRows),
  );
  assert.deepEqual(all!.stages[1].items[0].applies, []);
});

test("page: protected marks nodes and papers in PROTECTED_KEYS; paper flags default to false", async () => {
  const t = tree();
  t.tasks.push({
    ...structuredClone(t.tasks[0]),
    key: "new-item",
    steps: [
      { ...structuredClone(t.tasks[0].steps[0]), key: "new-item:upload" },
    ],
  });
  const visa = t.tasks[1].steps[0];
  visa.key = "visa-papers";
  t.tasks[1].steps[1].parentKey = "visa-papers";
  visa.kind = "upload";
  visa.papers = [
    {
      ...structuredClone(t.tasks[0].steps[0].papers[0]),
      code: "tb",
      config: {
        title: text("TB"),
        order: 1,
        minimumFiles: 1,
        requiresFreshIssueDate: true,
        reuseEarlierEvidence: true,
      },
    },
    {
      ...structuredClone(t.tasks[0].steps[0].papers[0]),
      code: "extra",
      config: { title: text("Extra"), order: 2, minimumFiles: 1 },
    },
  ];
  const page = await templates.getTemplatePage(reader([{ ...live, tree: t }]));
  assert.ok(page);
  templatePageSchema.parse(page);
  const documents = page.stages[1].items;
  const byId = (id: string) => documents.find((item) => item.id === id);
  assert.equal(byId("passport-copy")?.protected, true);
  assert.equal(byId("new-item")?.protected, false);
  // topik is protected; topik:take isn't, topik:register is.
  assert.deepEqual(
    byId("topik")?.subItems.map((s) => [s.id, s.protected]),
    [
      ["topik:register", true],
      ["topik:take", false],
    ],
  );
  const [visaItem] = page.stages[2].items;
  assert.equal(visaItem.protected, true);
  assert.equal(visaItem.subItems[0].protected, true);
  assert.deepEqual(
    visaItem.papers.map((p) => [
      p.code,
      p.protected,
      p.requiresFreshIssueDate,
      p.reuseEarlierEvidence,
    ]),
    [
      ["tb", true, true, true],
      ["extra", false, false, false],
    ],
  );
});
