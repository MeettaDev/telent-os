import assert from "node:assert/strict";
import { before, test } from "node:test";
import { testEnv } from "./auth-test-utils";

// Ask for a file (13.4): the SQL store's statements over a fake runner; the SQL itself is checked
// against Neon in a rolled-back probe.
let mod: typeof import("./inbox-file-request-sql");

before(async () => {
  Object.assign(process.env, testEnv);
  mod = await import("./inbox-file-request-sql");
});

test("16.1 sqlFileRequestStore.restoreDue with refuseDeactivated: journey lock, then the users row FOR SHARE, no UPDATE", async () => {
  const seen: string[] = [];
  const run = async (query: { sql: string }) => {
    seen.push(query.sql);
    if (/FROM users WHERE id/.test(query.sql)) return [{ deactivated: true }];
    return [];
  };
  const store = mod.sqlFileRequestStore(run, (fn) => fn(run));
  const { StudentDeactivatedError } = await import("./student-deactivated");
  await assert.rejects(store.restoreDue(7, "s", "2026-12-10T17:29:59.000Z", null, { refuseDeactivated: true }), StudentDeactivatedError);
  assert.match(seen[0], /FOR UPDATE OF j/);
  assert.match(seen[1], /FROM users WHERE id/);
  assert.ok(!seen.some((q) => /UPDATE task_steps/.test(q)));
});

test("the rule's read loads every open step's attempts in one query (not one per step under the journey lock)", async () => {
  const S1 = "00000000-0000-4000-8000-000000000001";
  const S2 = "00000000-0000-4000-8000-000000000002";
  const S3 = "00000000-0000-4000-8000-000000000003";
  const review = { status: "changes_requested", paperCode: "nrc" };
  const attempt = (n: number) => ({ id: `a${n}`, attempt: n, status: "submitted", submittedAt: "2026-12-01T00:00:00.000Z", papers: ["nrc"], reviews: [review] });
  const seen: { sql: string; values: unknown[] }[] = [];
  const run = async (query: { sql: string; values: unknown[] }) => {
    seen.push(query);
    const q = query.sql;
    if (/FOR UPDATE OF j/.test(q)) return [{ id: "j1" }];
    if (/FROM users u/.test(q))
      return [{ studentActive: true, journeyId: "j1", currentStage: "documents", checklistId: "c1", school: null, course: null, level: null, program_min_topik: null, route_min_topik: null, stages: null }];
    if (/FROM student_checklist_tasks ct JOIN tasks/.test(q))
      return [{ id: "t1", taskKey: "legalized", stage: "documents", status: "current", title: null, prerequisites: [] }];
    if (/FROM task_steps s/.test(q))
      return [S1, S2, S3].map((id, i) => ({
        id, taskId: "t1", stepKey: `k${i}`, kind: i === 1 ? "task" : "upload", status: i === 2 ? "locked" : "current",
        dueAt: null, title: null, opensAt: null, prerequisites: [],
      }));
    if (/FROM task_papers p/.test(q)) return [{ id: "p1", stepId: S2, taskId: "t1", code: "nrc", requirement: "required", config: {} }];
    if (/FROM submission a/.test(q)) return [{ stepId: S1, attempt: attempt(2) }, { stepId: S1, attempt: attempt(1) }, { stepId: S2, attempt: attempt(1) }];
    return [];
  };
  const store = mod.sqlFileRequestStore(run, (fn) => fn(run), () => Date.parse("2026-12-07T05:00:00.000Z"));
  const rows = await store.locked(7, async (r) => r);
  const attemptQueries = seen.filter((q) => /FROM submission a/.test(q.sql));
  assert.equal(attemptQueries.length, 1);
  // The locked step is not read.
  assert.deepEqual(attemptQueries[0].values, [S1, S2]);
  assert.deepEqual(Object.keys(rows?.checklist?.attempts ?? {}), [S1, S2]);
  assert.deepEqual(rows?.checklist?.attempts[S1].map((a) => a.attempt), [2, 1]);
  assert.deepEqual(rows?.checklist?.attempts[S2][0].reviews, [review]);
});

test("35.5 (edge-cases N4): tasks follow the checklist's order; a stage outside it sorts last", async () => {
  const run = async (query: { sql: string; values: unknown[] }) => {
    const q = query.sql;
    if (/FOR UPDATE OF j/.test(q)) return [{ id: "j1" }];
    if (/FROM users u/.test(q))
      return [{ studentActive: true, journeyId: "j1", currentStage: "documents", checklistId: "c1", school: null, course: null, level: null, program_min_topik: null, route_min_topik: null, stages: null }];
    if (/FROM student_checklist_tasks ct JOIN tasks/.test(q))
      return [
        { id: "t1", taskKey: "lost", stage: "stage-lost", status: "current", title: null, prerequisites: [] },
        { id: "t2", taskKey: "visa", stage: "visa", status: "current", title: null, prerequisites: [] },
        { id: "t3", taskKey: "docs", stage: "documents", status: "current", title: null, prerequisites: [] },
      ];
    return [];
  };
  const store = mod.sqlFileRequestStore(run, (fn) => fn(run), () => Date.parse("2026-12-07T05:00:00.000Z"));
  const rows = await store.locked(7, async (r) => r);
  assert.deepEqual(rows?.checklist?.tasks.map((t) => t.taskKey), ["docs", "visa", "lost"]);
});
