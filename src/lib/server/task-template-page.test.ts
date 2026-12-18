import assert from "node:assert/strict";
import { before, test } from "node:test";
import {
  catalogOptionsSchema,
  planPreviewSchema,
  templatePageSchema,
} from "@/features/task-templates/schemas";
import { sampleTree, text } from "@/features/task-templates/tree-test-utils";
import { testEnv } from "./auth-test-utils";
import type { PageReader } from "./task-templates";

let templates: typeof import("./task-templates");
let applies: typeof import("./task-template-applies");

before(async () => {
  Object.assign(process.env, testEnv);
  templates = await import("./task-templates");
  applies = await import("./task-template-applies");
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
      guide: null,
      preparationChecks: [],
      applies: [],
      warnings: [],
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
          label: "routes.care",
          university: null,
          universityId: null,
          active: true,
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
    {
      route: { id: "care", found: true },
      visa: null,
      university: null,
      program: null,
    },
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
  {
    kind: "route",
    id: "care",
    label: "routes.care",
    university: null,
    universityId: null,
    active: true,
  },
  {
    kind: "route",
    id: "old-route",
    label: "routes.old",
    university: null,
    universityId: null,
    active: false,
  },
  {
    kind: "visa",
    id: "D-2-1",
    label: "D-2-1",
    university: null,
    universityId: null,
    active: true,
  },
  {
    kind: "university",
    id: "7",
    label: "Hanyang University",
    university: null,
    universityId: null,
    active: true,
  },
  {
    kind: "program",
    id: "hanyang-ba",
    label: "Business",
    university: "Hanyang University",
    universityId: "7",
    routeId: "care",
    visaId: "D-4",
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
    kind: "program",
    id: "old-program",
    label: "Old",
    university: "Ajou University",
    universityId: "8",
    active: false,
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
      university: null,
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
      university: null,
      program: {
        id: "old-program",
        universityName: "Ajou University",
        programName: "Old",
        retired: true,
        found: true,
      },
    },
    {
      route: { id: "gone", found: false },
      visa: null,
      university: null,
      program: null,
    },
    {
      route: null,
      visa: null,
      university: null,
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

// ---- 18.4: universities, warnings, preview, catalog options ----

test("page: a universityId resolves to its university; unknown ones are not found", async () => {
  const t = tree();
  t.tasks[1].steps[0].applicability = [
    { universityId: "7" },
    { universityId: "99" },
  ];
  const page = await templates.getTemplatePage(
    reader([{ ...live, tree: t }], catalogRows),
  );
  assert.deepEqual(
    page!.stages[2].items[0].applies.map((f) => f.university),
    [
      { id: "7", name: "Hanyang University", found: true },
      { id: "99", name: null, found: false },
    ],
  );
});

test("page warnings: inactive route, retired program and missing ids on items and papers", async () => {
  const t = tree();
  t.tasks[1].steps[0].applicability = [
    { routeId: "care" },
    { routeId: "old-route", universityProgramId: "old-program" },
    { universityId: "99", visaId: "D-9" },
  ];
  t.tasks[0].steps[0].papers[0].applicability = [
    { universityProgramId: "ghost" },
  ];
  const page = await templates.getTemplatePage(
    reader([{ ...live, tree: t }], catalogRows),
  );
  templatePageSchema.parse(page);
  assert.deepEqual(page!.stages[2].items[0].warnings, [
    {
      code: "INACTIVE_REFERENCE",
      filter: 1,
      ref: "route",
      id: "old-route",
      reason: "inactive",
    },
    {
      code: "INACTIVE_REFERENCE",
      filter: 1,
      ref: "program",
      id: "old-program",
      reason: "retired",
    },
    {
      code: "INACTIVE_REFERENCE",
      filter: 2,
      ref: "visa",
      id: "D-9",
      reason: "missing",
    },
    {
      code: "INACTIVE_REFERENCE",
      filter: 2,
      ref: "university",
      id: "99",
      reason: "missing",
    },
  ]);
  const passport = page!.stages[1].items.find((i) => i.id === "passport-copy");
  assert.deepEqual(passport?.papers[0].warnings, [
    {
      code: "INACTIVE_REFERENCE",
      filter: 0,
      ref: "program",
      id: "ghost",
      reason: "missing",
    },
  ]);
  // The sub-item and untouched nodes carry none.
  assert.deepEqual(page!.stages[2].items[0].subItems[0].warnings, []);
});

test("page warnings: PAPER_NEVER_SHOWS when a paper can't match within its item (route, or program of another university)", async () => {
  const t = tree();
  const step = t.tasks[0].steps[0];
  step.applicability = [{ routeId: "care" }, { universityId: "7" }];
  step.papers = [
    {
      ...step.papers[0],
      code: "fine",
      applicability: [{ routeId: "care", visaId: "D-2-1" }],
    },
    {
      ...step.papers[0],
      code: "never",
      applicability: [{ routeId: "d4", universityProgramId: "old-program" }],
    },
    {
      ...step.papers[0],
      code: "same-university",
      applicability: [{ routeId: "d4", universityProgramId: "hanyang-ba" }],
    },
  ];
  const page = await templates.getTemplatePage(
    reader([{ ...live, tree: t }], catalogRows),
  );
  const passport = page!.stages[1].items.find((i) => i.id === "passport-copy");
  const codes = (code: string) =>
    passport?.papers.find((p) => p.code === code)?.warnings.map((w) => w.code);
  assert.deepEqual(codes("fine"), []);
  // d4 isn't in the catalog fixture (missing) and old-program is retired: both also warn.
  assert.deepEqual(codes("never"), [
    "PAPER_NEVER_SHOWS",
    "INACTIVE_REFERENCE",
    "INACTIVE_REFERENCE",
  ]);
  assert.deepEqual(codes("same-university"), ["INACTIVE_REFERENCE"]);
});

test("preview: the draft (or live) tree for one plan; universityId comes from the program; unknown ids are null", async () => {
  const t = tree();
  t.tasks[1].steps[0].applicability = [{ universityId: "7" }];
  t.tasks[0].steps[0].papers[0].applicability = [{ visaId: "D-4" }];
  const draft = {
    ...live,
    revision: null,
    tree: t,
    publishedAt: null,
    version: 5,
  };
  const r = reader([live, draft], catalogRows);
  const preview = await templates.getPlanPreview(
    { routeId: "care", visaId: "D-2-1", universityProgramId: "hanyang-ba" },
    r,
  );
  assert.ok(preview);
  planPreviewSchema.parse(preview);
  assert.equal(preview.source, "draft");
  assert.deepEqual(preview.plan, {
    routeId: "care",
    visaId: "D-2-1",
    universityId: "7",
    universityProgramId: "hanyang-ba",
  });
  const documents = preview.stages[1].items;
  assert.deepEqual(documents.find((i) => i.id === "passport-copy")?.papers, []);
  assert.deepEqual(
    preview.stages[2].items.map((i) => i.id),
    ["application-submit"],
  );

  const elsewhere = await templates.getPlanPreview(
    { routeId: "care", visaId: "D-2-1", universityProgramId: "old-program" },
    r,
  );
  assert.deepEqual(elsewhere?.stages[2].items, []);
  assert.equal(
    await templates.getPlanPreview(
      { routeId: "care", visaId: "D-2-1", universityProgramId: "ghost" },
      r,
    ),
    null,
  );
  assert.equal(await templates.getPlanPreview({ routeId: "care" }, r), null);
  assert.equal(
    await templates.getPlanPreview(
      { routeId: "care", visaId: "D-2-1", extra: "x" },
      r,
    ),
    null,
  );
  assert.equal(
    await templates.getPlanPreview(
      { routeId: "care", visaId: "D-2-1", universityProgramId: "hanyang-ba" },
      reader([], catalogRows),
    ),
    null,
  );
});

test("catalog options: routes, visas and universities with programs, shaped and parsed", async () => {
  const options = await applies.getCatalogOptions({
    routes: async () => [{ id: "d2", labelKey: "routes.d2", active: true }],
    visas: async () => [{ id: "D-2", code: "D-2", active: false }],
    universities: async () => [
      {
        id: "3",
        name: "Hongik University",
        programs: [
          { id: "hongik-visual-design", name: "Visual Design", retired: false },
        ],
      },
    ],
  });
  assert.deepEqual(catalogOptionsSchema.parse(options), options);
  assert.equal(options.universities[0].programs[0].id, "hongik-visual-design");
});

test("preview and catalog-options routes: 401 before any read when signed out; 404 for an unknown plan", async () => {
  const { createTestAuth, insertUser, signIn } =
    await import("./auth-test-utils");
  const { createStaffGuards } = await import("./staff");
  const { staffJson } = await import("./staff-json");
  const t = await createTestAuth();
  let headers = new Headers();
  const { getStaff } = createStaffGuards(() =>
    t.auth.api.getSession({ headers }),
  );
  const r = reader([live], catalogRows);
  let optionReads = 0;
  const options = {
    routes: async () => (optionReads++, []),
    visas: async () => [],
    universities: async () => [],
  };
  const plan = {
    routeId: "care",
    visaId: "D-2-1",
    universityProgramId: "hanyang-ba",
  };

  for (const res of [
    await staffJson(getStaff, () => templates.getPlanPreview(plan, r)),
    await staffJson(getStaff, () => applies.getCatalogOptions(options)),
  ])
    assert.equal(res.status, 401);
  assert.equal(r.catalogCalls + optionReads, 0);

  await insertUser(t.auth, {
    email: "admin@meetta.test",
    role: "admin",
    password: "correct-horse",
  });
  headers = await signIn(t.auth, "admin@meetta.test", "correct-horse");
  const ok = await staffJson(getStaff, () => templates.getPlanPreview(plan, r));
  assert.equal(ok.status, 200);
  assert.equal(planPreviewSchema.parse(await ok.json()).source, "live");
  const unknown = await staffJson(getStaff, () =>
    templates.getPlanPreview({ ...plan, universityProgramId: "ghost" }, r),
  );
  assert.equal(unknown.status, 404);
  const opts = await staffJson(getStaff, () =>
    applies.getCatalogOptions(options),
  );
  assert.equal(opts.status, 200);
  assert.equal(opts.headers.get("cache-control"), "no-store");
});

test("preview: the program is optional; PLAN_MISMATCH when the program is offered on another route or visa", async () => {
  const t = tree();
  t.tasks[1].steps[0].applicability = [{ universityId: "7" }];
  const r = reader([{ ...live, tree: t }], catalogRows);
  const noProgram = await templates.getPlanPreview(
    { routeId: "care", visaId: "D-2-1" },
    r,
  );
  assert.ok(noProgram);
  planPreviewSchema.parse(noProgram);
  assert.deepEqual(noProgram.plan, {
    routeId: "care",
    visaId: "D-2-1",
    universityId: null,
    universityProgramId: null,
  });
  assert.deepEqual(noProgram.warnings, []);
  assert.deepEqual(noProgram.stages[2].items, []);
  // hanyang-ba is offered on route care with visa D-4: the visa differs.
  const mismatch = await templates.getPlanPreview(
    { routeId: "care", visaId: "D-2-1", universityProgramId: "hanyang-ba" },
    r,
  );
  assert.deepEqual(mismatch?.warnings, [
    { code: "PLAN_MISMATCH", ref: "visa", expected: "D-4" },
  ]);
  const matching = await templates.getPlanPreview(
    { routeId: "care", visaId: "D-4", universityProgramId: "hanyang-ba" },
    reader(
      [{ ...live, tree: t }],
      [...catalogRows, { ...catalogRows[2], id: "D-4", label: "D-4" }],
    ),
  );
  assert.deepEqual(matching?.warnings, []);
});

test("page warnings: an inactive visa warns as inactive", async () => {
  const t = tree();
  t.tasks[1].steps[0].applicability = [{ visaId: "D-old" }];
  const page = await templates.getTemplatePage(
    reader([{ ...live, tree: t }], catalogRows),
  );
  assert.deepEqual(page!.stages[2].items[0].warnings, [
    {
      code: "INACTIVE_REFERENCE",
      filter: 0,
      ref: "visa",
      id: "D-old",
      reason: "inactive",
    },
  ]);
});

test("page (35.3): stages follow the tree's list; a staff stage carries its title and icon, its tasks are items like Documents", async () => {
  const t = tree();
  t.stages = [
    { key: "consultation", custom: null },
    { key: "stage-lang", custom: { title: text("Lang"), icon: "house" } },
    ...["documents", "application", "visa", "arrival", "study"].map((key) => ({
      key,
      custom: null,
    })),
  ];
  t.tasks.find((task) => task.key === "topik")!.stage = "stage-lang";
  const draft = {
    ...live,
    revision: null,
    tree: t,
    publishedAt: null,
    version: 5,
  };
  const page = await templates.getTemplatePage(reader([live, draft]));
  assert.ok(page);
  templatePageSchema.parse(page);
  assert.deepEqual(
    page.stages.map((s) => [
      s.stage,
      s.custom?.icon ?? null,
      s.items.map((i) => i.id),
    ]),
    [
      ["consultation", null, []],
      ["stage-lang", "house", ["topik"]],
      ["documents", null, ["passport-copy"]],
      ["application", null, ["application-submit"]],
      ["visa", null, []],
      ["arrival", null, []],
      ["study", null, []],
    ],
  );
  assert.deepEqual(page.stages[1].custom?.title, text("Lang"));
  assert.deepEqual(
    page.stages[1].items[0].subItems.map((s) => s.id),
    ["topik:register", "topik:take"],
  );
  // The sample-plan preview keeps the tree's stages too.
  const preview = await templates.getPlanPreview(
    { routeId: "care", visaId: "D-2-1", universityProgramId: "hanyang-ba" },
    reader([live, draft], catalogRows),
  );
  assert.deepEqual(preview?.stages.map((s) => s.stage).slice(0, 3), [
    "consultation",
    "stage-lang",
    "documents",
  ]);
  // An old tree (no stages) still gives the six built-ins with custom null.
  const old = await templates.getTemplatePage(reader([live]));
  assert.deepEqual(
    old?.stages.map((s) => s.custom),
    Array(6).fill(null),
  );
});

test("39.1 page: guide and What we check on steps and papers; string stage labels come back as { en, mm: '' }", async () => {
  const t = tree();
  const key = "template-samples/0b6f5a4e-1c2d-4e5f-8a9b-0c1d2e3f4a5b.png";
  const step = t.tasks[0].steps[0];
  step.config.reviewScope = "paper";
  step.config.preparationChecks = [{ id: "check-1-1", label: "Names match" }, { id: "check-2", label: text("Clear") }];
  step.config.guide = { waitTips: [text("Two days")] };
  const paper = step.papers[0];
  paper.config.guide = { samples: [{ id: "front", label: text("Front"), image: { key } }, { id: "back", label: text("Back") }] };
  paper.config.preparationChecks = [{ id: "check-1", label: text("Stamp") }];
  const page = await templates.getTemplatePage(reader([{ ...live, tree: t }]));
  templatePageSchema.parse(page);
  const [topik, passport] = page!.stages[1].items;
  assert.deepEqual(passport.guide, { waitTips: [text("Two days")] });
  assert.deepEqual(passport.preparationChecks, [
    { id: "check-1-1", label: { en: "Names match", mm: "" } },
    { id: "check-2", label: text("Clear") },
  ]);
  assert.deepEqual(passport.papers[0].guide, paper.config.guide);
  assert.deepEqual(passport.papers[0].preparationChecks, paper.config.preparationChecks);
  // A task with several steps: no guide of its own; an attempt-scope step: no stage list.
  assert.equal(topik.guide, null);
  assert.equal(topik.preparationChecks, null);
  assert.equal(topik.subItems[0].preparationChecks, null);
});
