import assert from "node:assert/strict";
import { before, beforeEach, test } from "node:test";
import { studentChecklistPageSchema, type ChecklistView } from "@/features/students/types/checklist";
import { testEnv } from "./auth-test-utils";
import type { ChecklistStore, HeaderRow, TreeRows } from "./student-checklist";

let mod: typeof import("./student-checklist");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./student-checklist");
});

let staff: { userId: number } | null;
let header: HeaderRow | null;
let tree: TreeRows;
let calls: { header: [number, ChecklistView][]; tree: [string, string][] };

const store: ChecklistStore = {
  async header(studentId, view) {
    calls.header.push([studentId, view]);
    return header;
  },
  async tree(checklistId, journeyId) {
    calls.tree.push([checklistId, journeyId]);
    return tree;
  },
};

// The store selects content->'title' only; an extra key in it must not leave.
const title = (en: string, mm: string | null = "") => ({ en, mm, extra: "dropped" });

const activeHeader: HeaderRow = {
  journey_id: "j-1",
  has_previous: false,
  checklist_id: "c-2",
  is_previous: false,
  plan_version: 2,
  template_revision: 1,
  assigned_at: new Date("2026-12-02T05:30:00Z"),
  school: "Yonsei",
  course: "Korean Language",
  level: "",
};

const step = (over: Partial<TreeRows["steps"][number]>): TreeRows["steps"][number] => ({
  id: "s",
  task_id: "t-docs",
  step_key: "k",
  parent_step_id: null,
  kind: "upload",
  actor: "student",
  status: "locked",
  due_at: null,
  completed_at: null,
  content: title("Step"),
  ...over,
});

const sampleTree: TreeRows = {
  tasks: [
    {
      id: "t-cons",
      task_key: "consultation",
      stage: "consultation",
      status: "completed",
      due_at: null,
      completed_at: new Date("2026-12-02T05:30:00Z"),
      content: title("Consultation"),
    },
    {
      id: "t-docs",
      task_key: "passport",
      stage: "documents",
      status: "current",
      due_at: new Date("2027-01-10T00:00:00Z"),
      completed_at: null,
      content: { en: "Passport for {{school}}, {{course}} at level {{level}}", mm: null },
    },
  ],
  steps: [
    step({ id: "s-up", step_key: "upload", status: "current", content: title("{{course}}", "{{course}}") }),
    step({ id: "s-child", step_key: "check", parent_step_id: "s-up", kind: "confirmation" }),
    step({ id: "s-two", step_key: "second", completed_at: new Date("2026-12-03T00:00:00Z") }),
  ],
  papers: [
    { task_step_id: "s-up", paper_code: "passport-bio", requirement: "required" },
    { task_step_id: "s-up", paper_code: "passport-old", requirement: "pending_decision" },
  ],
  attempts: [
    {
      task_id: "t-docs",
      step_key: "passport-copy:upload",
      attempt: 2,
      submitted_at: new Date("2026-12-02T03:10:00Z"),
      status: "approved",
      decided_by: "Hsu Wai",
      decided_at: new Date("2026-12-02T04:00:00Z"),
    },
  ],
};

const empty: TreeRows = { tasks: [], steps: [], papers: [], attempts: [] };

const get = (id = "21", url = `http://x/api/students/${id}/checklist`) =>
  mod.checklistPageResponse(id, new URL(url).searchParams, { getStaff: async () => staff, store });

const body = async (response: Response) => studentChecklistPageSchema.parse(await response.json());

beforeEach(() => {
  staff = { userId: 3 };
  header = activeHeader;
  tree = sampleTree;
  calls = { header: [], tree: [] };
});

test("checklist: 401 without staff, before any read", async () => {
  staff = null;
  const response = await get();
  assert.equal(response.status, 401);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(calls.header, []);
});

test("checklist: 404 NOT_FOUND for a bad id, a staff id or an unknown id", async () => {
  for (const id of ["abc", "0", "-1", "2147483648"]) assert.equal((await get(id)).status, 404);
  assert.deepEqual(calls.header, []);
  header = null; // the store returns null when the user is missing or not role 'student'
  const response = await get("99");
  assert.equal(response.status, 404);
  assert.deepEqual(await response.json(), { error: "not_found" });
});

test("checklist: 400 for a view other than active or previous", async () => {
  for (const view of ["archived", "", "ACTIVE"]) {
    const response = await get("21", `http://x/api/students/21/checklist?view=${view}`);
    assert.equal(response.status, 400);
    assert.deepEqual(await response.json(), { error: "invalid_view" });
  }
  assert.deepEqual(calls.header, []);
});

test("checklist: view defaults to active and is passed to the store", async () => {
  await get();
  await get("21", "http://x/api/students/21/checklist?view=previous");
  assert.deepEqual(calls.header, [
    [21, "active"],
    [21, "previous"],
  ]);
});

test("checklist: no active journey → hasJourney false, no tree read", async () => {
  header = { ...activeHeader, journey_id: null, checklist_id: null, plan_version: null, template_revision: null, assigned_at: null };
  assert.deepEqual(await body(await get()), { hasJourney: false, hasPrevious: false, checklist: null });
  assert.deepEqual(calls.tree, []);
});

test("checklist: null before a confirm", async () => {
  header = { ...activeHeader, checklist_id: null, plan_version: null, template_revision: null, assigned_at: null };
  assert.deepEqual(await body(await get()), { hasJourney: true, hasPrevious: false, checklist: null });
  assert.deepEqual(calls.tree, []);
});

test("checklist: previous asked with none set returns the active checklist, hasPrevious false", async () => {
  const page = await body(await get("21", "http://x/api/students/21/checklist?view=previous"));
  assert.equal(page.hasPrevious, false);
  assert.equal(page.checklist?.view, "active");
  assert.equal(page.checklist?.readOnly, false);
  assert.deepEqual(calls.tree, [["c-2", "j-1"]]);
});

test("checklist: the previous checklist is read-only, hasPrevious true", async () => {
  header = { ...activeHeader, has_previous: true, checklist_id: "c-1", is_previous: true, plan_version: 1 };
  const page = await body(await get("21", "http://x/api/students/21/checklist?view=previous"));
  assert.equal(page.hasPrevious, true);
  assert.equal(page.checklist?.view, "previous");
  assert.equal(page.checklist?.readOnly, true);
  assert.equal(page.checklist?.planVersion, 1);
  assert.deepEqual(calls.tree, [["c-1", "j-1"]]);
});

test("checklist: header fields and an empty tree", async () => {
  tree = empty;
  const page = await body(await get());
  assert.deepEqual(page.checklist, {
    id: "c-2",
    view: "active",
    readOnly: false,
    planVersion: 2,
    templateRevision: 1,
    assignedAt: "2026-12-02T05:30:00.000Z",
    school: "Yonsei",
    program: "Korean Language",
    stages: ["consultation", "documents", "application", "visa", "arrival", "study"].map((key) => ({
      key,
      title: null,
      icon: null,
    })),
    tasks: [],
  });
});

test("checklist: tree order and nesting, dates, papers on their step", async () => {
  const page = await body(await get());
  const tasks = page.checklist?.tasks ?? [];
  assert.deepEqual(tasks.map((t) => t.taskKey), ["consultation", "passport"]);
  assert.equal(tasks[0]?.completedAt, "2026-12-02T05:30:00.000Z");
  const docs = tasks[1];
  assert.equal(docs?.dueAt, "2027-01-10T00:00:00.000Z");
  assert.deepEqual(docs?.steps.map((s) => s.stepKey), ["upload", "second"]);
  const upload = docs?.steps[0];
  assert.deepEqual(upload?.steps.map((s) => [s.stepKey, s.kind, s.steps.length]), [["check", "confirmation", 0]]);
  assert.deepEqual(upload?.papers, [
    { paperCode: "passport-bio", requirement: "required" },
    { paperCode: "passport-old", requirement: "pending_decision" },
  ]);
  assert.equal(docs?.steps[1]?.completedAt, "2026-12-03T00:00:00.000Z");
  assert.deepEqual(docs?.steps[1]?.papers, []);
});

test("checklist: content is mapped by name; the snapshot and extra keys never leave", async () => {
  const raw = await (await get()).json();
  const consultation = raw.checklist.tasks[0];
  assert.deepEqual(consultation.content, { title: { en: "Consultation", mm: "" } });
  assert.deepEqual(Object.keys(consultation).sort(), [
    "completedAt", "content", "dueAt", "id", "latestAttempt", "skip", "stage", "status", "steps", "taskKey",
  ]);
  assert.deepEqual(Object.keys(raw.checklist.tasks[1].steps[0]).sort(), [
    "actor", "completedAt", "confirmable", "content", "dueAt", "id", "item", "kind", "opensOn", "papers", "status", "stepKey", "steps",
    "uploadable",
  ]);
  assert.deepEqual(Object.keys(raw.checklist).sort(), [
    "assignedAt", "id", "planVersion", "program", "readOnly", "school", "stages", "tasks", "templateRevision", "view",
  ]);
  assert.equal(JSON.stringify(raw).includes("dropped"), false);
});

test("checklist: placeholders filled by literal replace, empty values use language fallbacks", async () => {
  const docs = (await body(await get())).checklist?.tasks[1];
  assert.deepEqual(docs?.content.title, { en: "Passport for Yonsei, Korean Language at level —", mm: "" });
  assert.deepEqual(docs?.steps[0]?.content.title, { en: "Korean Language", mm: "Korean Language" });

  header = { ...activeHeader, school: null, course: "  ", level: "4" };
  const fallback = (await body(await get())).checklist?.tasks[1];
  assert.deepEqual(fallback?.content.title.en, "Passport for your school, your program at level 4");
  assert.deepEqual(fallback?.steps[0]?.content.title, { en: "your program", mm: "သင့်ဘာသာရပ်" });
});

test("checklist: a plan value holding a token stays literal", async () => {
  header = { ...activeHeader, school: "{{course}}" };
  const docs = (await body(await get())).checklist?.tasks[1];
  assert.equal(docs?.content.title.en, "Passport for {{course}}, Korean Language at level —");
});

test("checklist: a bad stored row → 500, logged by template key only", async () => {
  tree = { ...sampleTree, steps: [step({ id: "s-up", step_key: "upload", status: "weird" })] };
  const logged: string[] = [];
  const response = await mod.checklistPageResponse("21", new URLSearchParams(), {
    getStaff: async () => staff,
    store,
    logError: (line) => logged.push(line),
  });
  assert.equal(response.status, 500);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { error: "failed" });
  assert.deepEqual(logged, ["checklist.read_failed student=21 row=step:upload"]);
});

test("checklist: a store failure → 500", async () => {
  const failing: ChecklistStore = { ...store, header: async () => Promise.reject(new Error("db down")) };
  const response = await mod.checklistPageResponse("21", new URLSearchParams(), {
    getStaff: async () => staff,
    store: failing,
    logError: () => {},
  });
  assert.equal(response.status, 500);
});

test("checklist: each task carries its latest review attempt, null when none", async () => {
  const tasks = (await body(await get())).checklist?.tasks ?? [];
  assert.equal(tasks[0]?.latestAttempt, null);
  assert.deepEqual(tasks[1]?.latestAttempt, {
    stepKey: "passport-copy:upload",
    documentId: "passport",
    attempt: 2,
    submittedAt: "2026-12-02T03:10:00.000Z",
    status: "approved",
    decidedBy: "Hsu Wai",
    decidedAt: "2026-12-02T04:00:00.000Z",
  });
});

test("checklist: an attempt still waiting has no decision", async () => {
  tree = {
    ...sampleTree,
    attempts: [
      { task_id: "t-docs", step_key: "passport-copy:upload", attempt: 1, submitted_at: new Date("2026-12-02T03:10:00Z"), status: "submitted", decided_by: null, decided_at: null },
    ],
  };
  const docs = (await body(await get())).checklist?.tasks[1];
  assert.deepEqual(docs?.latestAttempt, {
    stepKey: "passport-copy:upload",
    documentId: "passport",
    attempt: 1,
    submittedAt: "2026-12-02T03:10:00.000Z",
    status: "submitted",
    decidedBy: null,
    decidedAt: null,
  });
});

test("checklist: a bad attempt status is a 500 logged as row=attempt", async () => {
  tree = { ...sampleTree, attempts: [{ ...sampleTree.attempts[0], status: "weird" }] };
  const logged: string[] = [];
  const response = await mod.checklistPageResponse("21", new URLSearchParams(), {
    getStaff: async () => staff,
    store,
    logError: (line) => logged.push(line),
  });
  assert.equal(response.status, 500);
  assert.deepEqual(logged, ["checklist.read_failed student=21 row=attempt"]);
});

test("09.0: {{level}} fills with the TOPIK target number; program then route when the plan has none", async () => {
  header = { ...activeHeader, level: "Level 2" };
  assert.equal((await body(await get())).checklist?.tasks[1]?.content.title.en, "Passport for Yonsei, Korean Language at level 2");
  header = { ...activeHeader, level: "", program_min_topik: 2.5, route_min_topik: 4 };
  assert.equal((await body(await get())).checklist?.tasks[1]?.content.title.en, "Passport for Yonsei, Korean Language at level 3");
  header = { ...activeHeader, level: null, program_min_topik: 0, route_min_topik: 4 };
  assert.equal((await body(await get())).checklist?.tasks[1]?.content.title.en, "Passport for Yonsei, Korean Language at level 4");
});

test("09.0: opensOn on a gated step only while today is before the session date", async () => {
  const gated = (opens_at: string) => step({ id: "s-test", step_key: "topik:test", status: "current", opens_at });
  const session = { test_date: "2027-04-12", score_release_on: "2027-05-21" };
  tree = { ...sampleTree, steps: [gated("testDate")], session, today: "2027-04-11" };
  assert.equal((await body(await get())).checklist?.tasks[1]?.steps[0]?.opensOn, "2027-04-12");
  tree = { ...sampleTree, steps: [gated("testDate")], session, today: "2027-04-12" };
  assert.equal((await body(await get())).checklist?.tasks[1]?.steps[0]?.opensOn, null);
  tree = { ...sampleTree, steps: [gated("scoreReleaseAt")], session, today: "2027-04-12" };
  assert.equal((await body(await get())).checklist?.tasks[1]?.steps[0]?.opensOn, "2027-05-21");
  tree = { ...sampleTree, steps: [gated("testDate")], session: null, today: "2027-04-11" };
  assert.equal((await body(await get())).checklist?.tasks[1]?.steps[0]?.opensOn, null);
});

// --- 09.3: the TOPIK session follows the retake rule (currentRegistrations) -------------------------

/**
 * A fake client for sqlChecklistStore.tree. The journey's newest topik_registration names `latest`;
 * `current` is what the current cycle holds (the retake rule): what a "latest registration" read and a
 * current_registration read each see.
 */
async function treeSession(latest: string, current: string | null) {
  const { Prisma } = await import("./generated/prisma/client");
  const dates = (id: string) => ({ test_date: `${id}-04-12`, score_release_on: `${id}-05-21` });
  const client = {
    $queryRaw: async (first: TemplateStringsArray, ...values: unknown[]) => {
      const query = Prisma.sql(first, ...(values as Parameters<typeof Prisma.sql>[1][]));
      if (query.sql.includes("AS today")) return [{ today: "2027-01-01" }];
      if (!query.sql.includes("topik_sessions")) return [];
      if (!query.sql.includes("current_registration")) return [dates(latest)];
      assert.ok(query.values.includes("j-13"), "scoped to the journey");
      return current ? [dates(current)] : [];
    },
  } as unknown as Parameters<typeof mod.sqlChecklistStore>[0];
  return (await mod.sqlChecklistStore(client).tree("c-1", "j-13")).session;
}

test("09.3: a retake with no new registration shows no session", async () => {
  assert.equal(await treeSession("2026", null), null);
});

test("09.3: a retake followed by a new registration shows the new session", async () => {
  assert.deepEqual(await treeSession("2026", "2027"), { test_date: "2027-04-12", score_release_on: "2027-05-21" });
});

test("28.1: long-term tasks carry skip (newest event, who and when while skipped); other tasks null", async () => {
  const lt = (id: string, task_key: string) => ({
    id, task_key, stage: "documents", status: "current", due_at: null, completed_at: null, content: title(task_key),
  });
  tree = {
    ...sampleTree,
    tasks: [...sampleTree.tasks, lt("t-topik", "topik"), lt("t-bank", "bank-balance")],
    skipEvents: [
      { task_key: "topik", last_event_id: "e-2", action: "skip", acted_at: new Date("2026-12-15T08:41:12Z"), by_name: "May Zin" },
      { task_key: "bank-balance", last_event_id: "e-9", action: "undo", acted_at: new Date("2026-12-15T09:00:00Z"), by_name: "Hsu Wai" },
    ],
  };
  const { checklist } = await body(await get());
  const skipOf = (key: string) => checklist?.tasks.find((t) => t.taskKey === key)?.skip;
  assert.deepEqual(skipOf("topik"), { lastEventId: "e-2", skipped: { at: "2026-12-15T08:41:12.000Z", byName: "May Zin" } });
  assert.deepEqual(skipOf("bank-balance"), { lastEventId: "e-9", skipped: null });
  assert.equal(skipOf("passport"), null);
});

test("28.1: a long-term task never acted on has an empty skip", async () => {
  tree = {
    ...sampleTree,
    tasks: [{ id: "t-topik", task_key: "topik", stage: "documents", status: "current", due_at: null, completed_at: null, content: title("TOPIK") }],
  };
  const { checklist } = await body(await get());
  assert.deepEqual(checklist?.tasks[0].skip, { lastEventId: null, skipped: null });
});

test("35.4: a staff-added step carries its item (newest record id over every kind, appointment, Done date, upload attempt); protected steps null", async () => {
  const rec = (id: string, step_key: string, kind: string, outcome: string | null, details: Record<string, unknown>) =>
    ({ id, step_key, kind, outcome, details });
  tree = {
    ...sampleTree,
    tasks: [{ ...sampleTree.tasks[1], id: "t-items", task_key: "uat35-docs" }],
    steps: [
      step({ id: "s-appt", task_id: "t-items", step_key: "uat35-appt", kind: "appointment", status: "current" }),
      step({ id: "s-ms", task_id: "t-items", step_key: "uat35-ms", kind: "external_milestone", status: "completed" }),
      step({ id: "s-conf", task_id: "t-items", step_key: "uat35-confirm", kind: "confirmation", status: "completed" }),
      step({ id: "s-up", task_id: "t-items", step_key: "uat35-upload", kind: "upload", status: "submitted" }),
      step({ id: "s-pass", task_id: "t-items", step_key: "passport-copy:upload", kind: "upload", status: "current" }),
    ],
    papers: [],
    attempts: [],
    // Newest first, as the store reads them.
    itemRecords: [
      rec("r-5", "uat35-appt", "item_appointment", null, { date: "2026-12-21", time: "09:00", place: "Office" }),
      rec("r-4", "uat35-appt", "item_done", "undone", {}),
      rec("r-3", "uat35-appt", "item_appointment", null, { date: "2026-12-20", time: "14:30", place: "Old" }),
      rec("r-2", "uat35-ms", "item_done", "done", { doneOn: "2026-12-10" }),
      rec("r-1", "uat35-confirm", "step_confirmed", null, {}),
    ],
    itemAttempts: [
      {
        task_step_id: "s-up", step_key: "uat35-upload", attempt: 1, submitted_at: new Date("2026-12-15T03:00:00Z"),
        status: "submitted", decided_by: null, decided_at: null,
      },
    ],
  };
  const steps = (await body(await get())).checklist?.tasks[0]?.steps ?? [];
  const item = (key: string) => steps.find((s) => s.stepKey === key)?.item;
  assert.deepEqual(item("uat35-appt"), {
    latestRecordId: "r-5", appointment: { date: "2026-12-21", time: "09:00", place: "Office" }, doneOn: null, latestAttempt: null,
  });
  assert.deepEqual(item("uat35-ms"), { latestRecordId: "r-2", appointment: null, doneOn: "2026-12-10", latestAttempt: null });
  // A student's Mark done: completed, no staff date.
  assert.deepEqual(item("uat35-confirm"), { latestRecordId: "r-1", appointment: null, doneOn: null, latestAttempt: null });
  assert.deepEqual(item("uat35-upload"), {
    latestRecordId: null, appointment: null, doneOn: null,
    latestAttempt: {
      stepKey: "uat35-upload", documentId: "item-uat35-upload", attempt: 1, submittedAt: "2026-12-15T03:00:00.000Z",
      status: "submitted", decidedBy: null, decidedAt: null,
    },
  });
  assert.equal(item("passport-copy:upload"), null);
});

test("35.5 (review N8): Done falls back to the Yangon day the step completed, as the app shows it", async () => {
  const at = new Date("2026-12-14T20:00:00Z"); // 2026-12-15 02:30 in Yangon
  tree = {
    ...sampleTree,
    tasks: [{ ...sampleTree.tasks[1], id: "t-items", task_key: "uat35-docs" }],
    steps: [
      step({ id: "s-conf", task_id: "t-items", step_key: "uat35-confirm", kind: "confirmation", status: "completed", completed_at: at }),
      step({ id: "s-undone", task_id: "t-items", step_key: "uat35-undone", kind: "external_milestone", status: "completed", completed_at: at }),
      step({ id: "s-open", task_id: "t-items", step_key: "uat35-open", kind: "external_milestone", status: "current", completed_at: at }),
    ],
    papers: [],
    attempts: [],
    itemRecords: [{ id: "r-1", step_key: "uat35-undone", kind: "item_done", outcome: "undone", details: {} }],
  };
  const steps = (await body(await get())).checklist?.tasks[0]?.steps ?? [];
  assert.deepEqual(steps.map((s) => [s.stepKey, s.item?.doneOn]), [
    ["uat35-confirm", "2026-12-15"], ["uat35-undone", "2026-12-15"], ["uat35-open", null],
  ]);
});

test("35.4 (security N2): an item record that doesn't fit its kind reads as null and is logged by kind only; the page still loads", async () => {
  tree = {
    ...sampleTree,
    tasks: [{ ...sampleTree.tasks[1], id: "t-items", task_key: "uat35-docs" }],
    steps: [
      step({ id: "s-appt", task_id: "t-items", step_key: "uat35-appt", kind: "appointment", status: "current" }),
      step({ id: "s-ms", task_id: "t-items", step_key: "uat35-ms", kind: "external_milestone", status: "completed" }),
    ],
    papers: [],
    attempts: [],
    itemRecords: [
      { id: "r-2", step_key: "uat35-appt", kind: "item_appointment", outcome: null, details: { date: "2026-12-20", where: "Secret St" } },
      { id: "r-1", step_key: "uat35-ms", kind: "item_done", outcome: "done", details: { on: "2026-12-10" } },
    ],
  };
  const logged: string[] = [];
  const response = await mod.checklistPageResponse("21", new URLSearchParams(), {
    getStaff: async () => staff,
    store,
    logError: (line) => logged.push(line),
  });
  assert.equal(response.status, 200);
  const steps = studentChecklistPageSchema.parse(await response.json()).checklist?.tasks[0]?.steps ?? [];
  assert.deepEqual(steps.map((s) => s.item), [
    { latestRecordId: "r-2", appointment: null, doneOn: null, latestAttempt: null },
    { latestRecordId: "r-1", appointment: null, doneOn: null, latestAttempt: null },
  ]);
  assert.deepEqual(logged, [
    "checklist.item_record_invalid kind=item_appointment",
    "checklist.item_record_invalid kind=item_done",
  ]);
});

test("35.4 (edge-cases N5): the previous checklist shows no item data (records are journey-wide and read-only there)", async () => {
  header = { ...activeHeader, has_previous: true, checklist_id: "c-1", is_previous: true, plan_version: 1 };
  tree = {
    ...sampleTree,
    tasks: [{ ...sampleTree.tasks[1], id: "t-items", task_key: "uat35-docs" }],
    steps: [step({ id: "s-ms", task_id: "t-items", step_key: "uat35-ms", kind: "external_milestone", status: "completed" })],
    papers: [],
    attempts: [],
    itemRecords: [{ id: "r-1", step_key: "uat35-ms", kind: "item_done", outcome: "done", details: { doneOn: "2026-12-10" } }],
  };
  const page = await body(await get("21", "http://x/api/students/21/checklist?view=previous"));
  assert.equal(page.checklist?.readOnly, true);
  assert.equal(page.checklist?.tasks[0]?.steps[0]?.item, null);
});

test("35.5: the checklist's stage order with staff titles and icons; tasks sorted by it, effective keys", async () => {
  const lang = { key: "stage-lang", title: { en: "Language course", mm: "" }, icon: "book-open" };
  const builtIn = (key: string) => ({ key, title: null, icon: null });
  header = {
    ...activeHeader,
    stages: [builtIn("consultation"), builtIn("visa"), lang, builtIn("documents"), builtIn("application"), builtIn("arrival"), builtIn("study")],
  };
  const row = (id: string, stage: string) => ({
    id, task_key: id, stage, status: "current", due_at: null, completed_at: null, content: title(id),
  });
  // SQL order (sort_order, task_key) is re-sorted by the checklist's order, stable within a stage.
  tree = { ...empty, tasks: [row("a-docs", "documents"), row("b-lang", "stage-lang"), row("c-visa", "visa"), row("d-cons", "consultation"), row("e-lang", "stage-lang")] };
  const page = await body(await get());
  assert.deepEqual(page.checklist?.stages.map((s) => s.key), ["consultation", "visa", "stage-lang", "documents", "application", "arrival", "study"]);
  assert.deepEqual(page.checklist?.stages[2], lang);
  assert.deepEqual(page.checklist?.tasks.map((t) => [t.taskKey, t.stage]), [
    ["d-cons", "consultation"], ["c-visa", "visa"], ["b-lang", "stage-lang"], ["e-lang", "stage-lang"], ["a-docs", "documents"],
  ]);
});

test("35.5 (security N3): a bad snapshot reads as the six; a staff task stage outside it keeps its key, sorts last, no throw", async () => {
  const logged: string[] = [];
  header = { ...activeHeader, stages: [{ key: "documents" }] };
  const row = (id: string, stage: string) => ({ id, task_key: id, stage, status: "current", due_at: null, completed_at: null, content: title("x") });
  tree = { ...empty, tasks: [row("lang", "stage-lang"), row("docs", "documents")] };
  const response = await mod.checklistPageResponse("21", new URLSearchParams(), {
    getStaff: async () => staff, store, logError: (line) => void logged.push(line),
  });
  assert.equal(response.status, 200);
  assert.deepEqual(logged, ["checklist.stages_invalid"]);
  const page = await body(response);
  assert.equal(page.checklist?.stages.length, 6);
  assert.deepEqual(page.checklist?.tasks.map((t) => [t.taskKey, t.stage]), [["docs", "documents"], ["lang", "stage-lang"]]);
  tree = empty;
});

test("36.1 (edge-cases N-a): uploadable is staffUploadStep: a review upload yes, complete-on-send, paper scope and non-upload no", async () => {
  tree = {
    ...sampleTree,
    tasks: [{ ...sampleTree.tasks[1], id: "t-items", task_key: "passport-copy" }],
    steps: [
      step({ id: "s-rev", task_id: "t-items", step_key: "uat36-review", kind: "upload", completion: "review", status: "current" }),
      step({ id: "s-send", task_id: "t-items", step_key: "uat36-send", kind: "upload", completion: "submission", status: "current" }),
      step({ id: "s-paper", task_id: "t-items", step_key: "uat36-paper", kind: "upload", completion: "review", review_scope: "paper", status: "current" }),
      step({ id: "s-conf", task_id: "t-items", step_key: "uat36-confirm", kind: "confirmation", completion: "manual", status: "current" }),
      step({ id: "s-pass", task_id: "t-items", step_key: "passport-copy:upload", kind: "upload", completion: "review", status: "current" }),
      step({ id: "s-old", task_id: "t-items", step_key: "uat36-old", kind: "upload", status: "current" }),
    ],
    papers: [],
    attempts: [],
  };
  const steps = (await body(await get())).checklist?.tasks[0]?.steps ?? [];
  assert.deepEqual(steps.map((s) => [s.stepKey, s.uploadable]), [
    ["uat36-review", true],
    ["uat36-send", false],
    ["uat36-paper", false],
    ["uat36-confirm", false],
    ["passport-copy:upload", true],
    ["uat36-old", false],
  ]);
});

test("36.4: confirmable only on a staff-added student confirmation step completed by hand, never on the previous checklist", async () => {
  tree = {
    ...sampleTree,
    tasks: [{ ...sampleTree.tasks[1], id: "t-items", task_key: "uat36-t" }],
    steps: [
      step({ id: "s-conf", task_id: "t-items", step_key: "uat36-confirm", kind: "confirmation", completion: "manual", status: "current" }),
      step({ id: "s-staff", task_id: "t-items", step_key: "uat36-staff", kind: "confirmation", actor: "meetta", completion: "manual", status: "current" }),
      step({ id: "s-auto", task_id: "t-items", step_key: "uat36-auto", kind: "confirmation", completion: "review", status: "current" }),
      step({ id: "s-appt", task_id: "t-items", step_key: "uat36-appt", kind: "appointment", completion: "manual", status: "current" }),
      step({ id: "s-before", task_id: "t-items", step_key: "before-flight", kind: "confirmation", completion: "manual", status: "current" }),
    ],
    papers: [],
    attempts: [],
  };
  const steps = (await body(await get())).checklist?.tasks[0]?.steps ?? [];
  assert.deepEqual(steps.map((s) => [s.stepKey, s.confirmable]), [
    ["uat36-confirm", true],
    ["uat36-staff", false],
    ["uat36-auto", false],
    ["uat36-appt", false],
    ["before-flight", false],
  ]);
  header = { ...activeHeader, has_previous: true, checklist_id: "c-1", is_previous: true, plan_version: 1 };
  const previous = (await body(await get("21", "http://x/api/students/21/checklist?view=previous"))).checklist?.tasks[0]?.steps ?? [];
  assert.equal(previous[0]?.confirmable, false);
});
