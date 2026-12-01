import assert from "node:assert/strict";
import { before, test } from "node:test";
import { templateSummarySchema } from "@/features/task-templates/schemas";
import { testEnv } from "./auth-test-utils";
import type { TaskTemplateReader } from "./task-templates";

let templates: typeof import("./task-templates");

before(async () => {
  Object.assign(process.env, testEnv);
  templates = await import("./task-templates");
});

function fakeReader(): TaskTemplateReader & { reads: number } {
  const reader = {
    reads: 0,
    async master() {
      reader.reads++;
      return [
        {
          revision: 3,
          publishedAt: new Date("2026-11-27T04:51:45.387Z"),
          tasks: 5,
          steps: 13,
          papers: 3,
          draftVersion: null,
        },
      ];
    },
    catalog: async () => [],
  };
  return reader;
}

test("summary: revision, ISO published date and counts", async () => {
  const summary = await templates.getTemplateSummary(fakeReader());
  assert.deepEqual(templateSummarySchema.parse(summary), summary);
  assert.deepEqual(summary, {
    revision: 3,
    publishedAt: "2026-11-27T04:51:45.387Z",
    counts: { tasks: 5, steps: 13, papers: 3 },
    draft: null,
  });
});

test("summary: the shared draft's version when one exists", async () => {
  const reader = fakeReader();
  const [row] = await fakeReader().master();
  reader.master = async () => [Object.assign({}, row, { draftVersion: 5 })];
  const summary = await templates.getTemplateSummary(reader);
  assert.deepEqual(summary?.draft, { version: 5 });
  templateSummarySchema.parse(summary);
});

test("summary is null when the master row is missing", async () => {
  const reader = fakeReader();
  reader.master = async () => [];
  assert.equal(await templates.getTemplateSummary(reader), null);
});

// GET /api/task-templates is staffJson over getTemplateSummary.
test("summary route: 401 before any read when signed out; 200 for staff", async () => {
  const { createTestAuth, insertUser, signIn } =
    await import("./auth-test-utils");
  const { createStaffGuards } = await import("./staff");
  const { staffJson } = await import("./staff-json");
  const t = await createTestAuth();
  let headers = new Headers();
  const { getStaff } = createStaffGuards(() =>
    t.auth.api.getSession({ headers }),
  );
  const reader = fakeReader();

  const signedOut = await staffJson(getStaff, () =>
    templates.getTemplateSummary(reader),
  );
  assert.equal(signedOut.status, 401);
  assert.equal(signedOut.headers.get("cache-control"), "no-store");
  assert.equal(reader.reads, 0);

  await insertUser(t.auth, {
    email: "admin@meetta.test",
    role: "admin",
    password: "correct-horse",
  });
  headers = await signIn(t.auth, "admin@meetta.test", "correct-horse");
  const found = await staffJson(getStaff, () =>
    templates.getTemplateSummary(reader),
  );
  assert.equal(found.status, 200);
  assert.equal(templateSummarySchema.parse(await found.json()).revision, 3);
});
