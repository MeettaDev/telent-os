import assert from "node:assert/strict";
import { before, test } from "node:test";
import {
  masterTemplateSchema,
  stepDetailSchema,
  taskDetailSchema,
  templateSummarySchema,
} from "@/features/task-templates/schemas";
import { testEnv } from "./auth-test-utils";
import type { TaskTemplateReader } from "./task-templates";

let templates: typeof import("./task-templates");

before(async () => {
  Object.assign(process.env, testEnv);
  templates = await import("./task-templates");
});

const title = (en: string, mm: string | null = `${en} (mm)`) => ({
  title: mm === null ? { en } : { en, mm },
});

// Rows shaped the way the reader's SQL returns them, deliberately out of order.
const tasks = [
  {
    key: "visa",
    stage: "visa",
    order: 1,
    actor: "student",
    completion: "children",
    required: true,
    content: title("Visa"),
  },
  {
    key: "photo",
    stage: "documents",
    order: 2,
    actor: "student",
    completion: "children",
    required: true,
    content: title("Photo", ""),
  },
  {
    key: "passport",
    stage: "documents",
    order: 1,
    actor: "student",
    completion: "children",
    required: true,
    content: {
      ...title("Passport"),
      description: { en: "Bring it" },
      guidance: [{ en: "Clear", mm: "ရှင်း" }, { en: "Flat" }],
    },
  },
  {
    key: "consultation",
    stage: "consultation",
    order: 1,
    actor: "student",
    completion: "none",
    required: false,
    content: title("Consultation"),
  },
  {
    key: "arrival",
    stage: "arrival",
    order: 1,
    actor: "student",
    completion: "children",
    required: true,
    content: title("Arrival", "   "),
  },
];

const step = (
  key: string,
  taskKey: string,
  order: number,
  parentKey: string | null = null,
  applicability: unknown[] = [],
  paperCount = 0,
) => ({
  key,
  taskKey,
  parentKey,
  kind: "upload",
  order,
  actor: "student",
  completion: "review",
  required: true,
  content: title(key),
  applicability,
  paperCount,
});

const steps = [
  step("submit-docs", "passport", 1, "submit"),
  step("result", "passport", 3),
  step("submit", "passport", 2, null, [], 0),
  step("upload", "passport", 1, null, [], 2),
  step("submit-preview", "passport", 0, "submit"),
  step("submit-docs-deep", "passport", 1, "submit-docs"),
  step("photo-main", "photo", 1, null, [{ routeId: "care" }]),
  step("photo-extra", "photo", 2, null, [
    { routeId: "care" },
    { visaId: "D-2-1" },
  ]),
  step("visa-main", "visa", 1, null, [{ visaId: "D-4-1" }]),
  step("visa-all", "visa", 2),
  // A filter with no parts (or only unknown keys) matches everyone, as on mobile.
  step("arrival-main", "arrival", 1, null, [{ routeId: "care" }, {}]),
  step("arrival-sub", "arrival", 1, "arrival-main", [{ cityId: "seoul" }]),
  step("arrival-late", "arrival", 2, null, [{ visaId: "D-4-1" }]),
];

const paper = (
  code: string,
  order: number,
  extra: Record<string, unknown> = {},
  applicability: unknown[] = [],
) => ({
  code,
  requirement: "required",
  config: { ...title(code), order, minimumFiles: 1, ...extra },
  applicability,
});

const papers = [
  paper("birth", 5),
  paper("nrc", 1, {
    group: "group-family",
    slots: ["front", "back"],
    minimumFiles: 2,
  }),
  paper("marks", 3, { group: "group-school" }, [
    { routeId: "care", visaId: "D-2-1", universityProgramId: "hanyang-ba" },
    { universityProgramId: "old-program" },
    { routeId: "gone" },
    { universityProgramId: "ghost" },
  ]),
];

const catalogRows = [
  {
    kind: "route",
    id: "care",
    label: null,
    university: null,
    retired: false,
  },
  {
    kind: "visa",
    id: "D-2-1",
    label: "D-2-1",
    university: null,
    retired: false,
  },
  {
    kind: "visa",
    id: "D-4-1",
    label: "D-4-1",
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

function fakeReader() {
  const lookups: { routes: string[]; visas: string[]; programs: string[] }[] =
    [];
  const reader: TaskTemplateReader = {
    async master() {
      return [
        {
          revision: 3,
          publishedAt: new Date("2026-11-27T04:51:45.387Z"),
          tasks: 5,
          steps: 13,
          papers: 3,
        },
      ];
    },
    async tasks(taskKey) {
      return tasks.filter((task) => taskKey === null || task.key === taskKey);
    },
    async steps(taskKey) {
      return steps.filter((row) => taskKey === null || row.taskKey === taskKey);
    },
    async papers(stepKey) {
      return stepKey === "upload" ? papers : [];
    },
    async catalog(ids) {
      lookups.push(ids);
      return catalogRows.filter(
        (row) =>
          (row.kind === "route" && ids.routes.includes(row.id)) ||
          (row.kind === "visa" && ids.visas.includes(row.id)) ||
          (row.kind === "program" && ids.programs.includes(row.id)),
      );
    },
  };
  return { reader, lookups };
}

test("summary: revision, ISO published date and counts", async () => {
  const summary = await templates.getTemplateSummary(fakeReader().reader);
  assert.deepEqual(templateSummarySchema.parse(summary), summary);
  assert.deepEqual(summary, {
    revision: 3,
    publishedAt: "2026-11-27T04:51:45.387Z",
    counts: { tasks: 5, steps: 13, papers: 3 },
  });
});

test("summary and master are null when the master row is missing", async () => {
  const { reader } = fakeReader();
  reader.master = async () => [];
  assert.equal(await templates.getTemplateSummary(reader), null);
  assert.equal(await templates.getMaster(reader), null);
});

test("master: tasks in stage order then order, step counts, task applies from top-level steps", async () => {
  const { reader, lookups } = fakeReader();
  const master = await templates.getMaster(reader);
  assert.ok(master);
  assert.deepEqual(masterTemplateSchema.parse(master), master);
  assert.deepEqual(
    master.tasks.map((task) => [task.key, task.stepCount]),
    [
      ["consultation", 0],
      ["passport", 6],
      ["photo", 2],
      ["visa", 2],
      ["arrival", 3],
    ],
  );
  const byKey = new Map(master.tasks.map((task) => [task.key, task]));
  // A top-level step for all students makes the whole task apply to all.
  assert.deepEqual(byKey.get("visa")?.applies, []);
  // So does a top-level filter with no parts.
  assert.deepEqual(byKey.get("arrival")?.applies, []);
  // A task with no steps keeps [].
  assert.deepEqual(byKey.get("consultation")?.applies, []);
  // Union of top-level filters, duplicates dropped.
  assert.deepEqual(byKey.get("photo")?.applies, [
    {
      route: { id: "care", found: true },
      visa: null,
      program: null,
    },
    {
      route: null,
      visa: { id: "D-2-1", code: "D-2-1", found: true },
      program: null,
    },
  ]);
  assert.equal(lookups.length, 1, "one catalog read per call");
});

test("task: steps depth-first with parents and depth; content with mm fallback", async () => {
  const task = await templates.getTask("passport", fakeReader().reader);
  assert.ok(task);
  assert.deepEqual(taskDetailSchema.parse(task), task);
  assert.deepEqual(
    task.steps.map((row) => [row.key, row.parentKey, row.depth]),
    [
      ["upload", null, 0],
      ["submit", null, 0],
      ["submit-preview", "submit", 1],
      ["submit-docs", "submit", 1],
      ["submit-docs-deep", "submit-docs", 2],
      ["result", null, 0],
    ],
  );
  assert.equal(task.steps[0]?.paperCount, 2);
  assert.deepEqual(task.description, { en: "Bring it", mm: null });
  assert.deepEqual(task.guidance, [
    { en: "Clear", mm: "ရှင်း" },
    { en: "Flat", mm: null },
  ]);
  assert.deepEqual(task.applies, []);
});

test("task: empty Myanmar text is null; no catalog read when nothing is filtered", async () => {
  const { reader, lookups } = fakeReader();
  const photo = await templates.getTask("photo", reader);
  assert.deepEqual(photo?.title, { en: "Photo", mm: null });
  await templates.getTask("passport", reader);
  assert.equal(lookups.length, 1);
});

test("step: papers by config.order with group, slots and resolved applicability", async () => {
  const { reader, lookups } = fakeReader();
  const detail = await templates.getStep("passport", "upload", reader);
  assert.ok(detail);
  assert.deepEqual(stepDetailSchema.parse(detail), detail);
  assert.deepEqual(detail.taskTitle, { en: "Passport", mm: "Passport (mm)" });
  assert.deepEqual(
    detail.papers.map((row) => [
      row.code,
      row.order,
      row.group,
      row.slots,
      row.minimumFiles,
    ]),
    [
      ["nrc", 1, "group-family", ["front", "back"], 2],
      ["marks", 3, "group-school", [], 1],
      ["birth", 5, null, [], 1],
    ],
  );
  assert.deepEqual(detail.papers[0]?.applies, []);
  assert.deepEqual(detail.papers[1]?.applies, [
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
    {
      route: { id: "gone", found: false },
      visa: null,
      program: null,
    },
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
  assert.equal(lookups.length, 1, "one catalog read per call");
});

test("unknown keys are null, including a step from another task", async () => {
  const { reader } = fakeReader();
  assert.equal(await templates.getTask("nope", reader), null);
  assert.equal(await templates.getStep("nope", "upload", reader), null);
  assert.equal(await templates.getStep("passport", "nope", reader), null);
  assert.equal(await templates.getStep("photo", "upload", reader), null);
});

test("a filter with no parts (or only unknown keys) collapses to all students", async () => {
  const { reader, lookups } = fakeReader();
  const arrival = await templates.getTask("arrival", reader);
  assert.ok(arrival);
  assert.deepEqual(taskDetailSchema.parse(arrival), arrival);
  assert.deepEqual(
    arrival.steps.map((row) => [row.key, row.applies]),
    [
      ["arrival-main", []],
      ["arrival-sub", []],
      [
        "arrival-late",
        [
          {
            route: null,
            visa: { id: "D-4-1", code: "D-4-1", found: true },
            program: null,
          },
        ],
      ],
    ],
  );
  assert.deepEqual(arrival.applies, []);
  assert.deepEqual(lookups, [{ routes: [], visas: ["D-4-1"], programs: [] }]);
});

test("whitespace-only Myanmar text is null", async () => {
  const arrival = await templates.getTask("arrival", fakeReader().reader);
  assert.deepEqual(arrival?.title, { en: "Arrival", mm: null });
});

// The task template API routes are staffJson over these readers (src/app/api/task-templates/**).
test("route: 401 before any read when signed out; 200 for staff; 404 for an unknown key", async () => {
  const { createTestAuth, insertUser, signIn } =
    await import("./auth-test-utils");
  const { createStaffGuards } = await import("./staff");
  const { staffJson } = await import("./staff-json");
  const t = await createTestAuth();
  let headers = new Headers();
  const { getStaff } = createStaffGuards(() =>
    t.auth.api.getSession({ headers }),
  );
  const { reader, lookups } = fakeReader();
  let reads = 0;
  const counted: TaskTemplateReader = {
    ...reader,
    tasks: (key) => (reads++, reader.tasks(key)),
  };

  const signedOut = await staffJson(getStaff, () =>
    templates.getTask("photo", counted),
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
  const found = await staffJson(getStaff, () =>
    templates.getStep("passport", "upload", counted),
  );
  assert.equal(found.status, 200);
  assert.deepEqual(stepDetailSchema.parse(await found.json()).key, "upload");
  const missing = await staffJson(getStaff, () =>
    templates.getStep("photo", "upload", counted),
  );
  assert.equal(missing.status, 404);
  assert.deepEqual(await missing.json(), { error: "not_found" });
  assert.equal(lookups.length, 1);
});
